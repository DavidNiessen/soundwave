/**
 * Accounts on a server: making one (as the server's mode allows), signing in, staying signed in,
 * invites, and what owners and moderators can do (docs/specs/online-play.md, 3.2).
 *
 * A player signs in with their identity (identity.ts): no password. A player who lost their identity
 * gets a recovery link from an admin (or from the server's command line, cli.ts) that binds their
 * new one.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import {
  PARTY_MAX,
  REMOVE_FREELY_S,
  REMOVE_WORD,
  type Account,
  type Invite,
  type Played,
  type Recovery,
  type Role,
  type Session,
  type SignUp,
  type UserEntry,
} from '@soundwave/core/net/protocol';
import { ACCESS_TTL_MS, cleanName, randomToken, REFRESH_TTL_MS, sha256, Signer, type AccessClaims } from './auth.ts';
import type { Config } from './config.ts';
import { FOREVER, type Store, type UserRow } from './db.ts';
import { Identities } from './identity.ts';

/** How long a recovery link works. */
const RECOVERY_MS = 7 * 24 * 60 * 60_000;
/** How long the invite in a party's link works: an evening of playing, and the friend who is late. */
const PARTY_INVITE_MS = 24 * 60 * 60_000;
const NAME_RULE = 'A name has 2 to 24 letters, digits, spaces, dots, dashes or underscores.';

/** A request that cannot be done, with the status to answer and a sentence for the player. */
export class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const account = (u: UserRow): Account => ({ id: u.id, name: u.name, role: u.role });
const canModerate = (r: Role) => r === 'owner' || r === 'moderator';

/** The link an invite travels as: the server's own join page, which opens the game. */
export const inviteLink = (server: string, code: string) => `${server}/join?invite=${encodeURIComponent(code)}`;
/** The link a recovery travels as: the server's join page, which opens the game. */
export const recoveryLink = (server: string, code: string) => `${server}/join?recover=${encodeURIComponent(code)}`;

export class Accounts {
  readonly signer: Signer;
  readonly identities: Identities;
  /** The code the owner signs up with, while the server has no owner (printed when it starts). */
  readonly ownerCode: string | undefined;
  private readonly store: Store;
  private readonly config: Config;
  private readonly now: () => number;

  constructor(store: Store, config: Config, now: () => number = Date.now) {
    this.store = store;
    this.config = config;
    this.now = now;
    let secret = store.getMeta('secret');
    if (!secret) {
      secret = randomBytes(32).toString('base64url');
      store.setMeta('secret', secret);
    }
    this.signer = new Signer(Buffer.from(secret, 'base64url'));
    this.identities = new Identities(store, Buffer.from(secret, 'base64url'), now);
    if (!store.hasOwner()) {
      let code = store.getMeta('owner-code');
      if (!code || !store.invite(code)) {
        code = randomToken(12);
        store.addInvite({ code, by: null, uses: 1, expires: null, role: 'owner', created: now() });
        store.setMeta('owner-code', code);
      }
      this.ownerCode = code;
    }
  }

  /** Makes an account for an identity, if the server's mode lets this request make one, and signs it in. */
  async signUp(req: Partial<SignUp>): Promise<Session> {
    // The body is the client's: anything but text where text belongs is refused, not looked up.
    if (
      (req.invite !== undefined && typeof req.invite !== 'string') ||
      (req.serverPassword !== undefined && typeof req.serverPassword !== 'string')
    )
      throw new Refusal(400, 'That request is broken. Update the game.');
    const name = cleanName(req.name);
    if (!name) throw new Refusal(400, NAME_RULE);
    if (this.store.userByName(name)) throw new Refusal(409, 'That name is taken on this server. Pick another one.');
    const pubkey = this.identities.check(req);
    if (this.store.userByKey(pubkey)) throw new Refusal(409, 'You have an account here already. Sign in instead.');
    const now = this.now();
    let role: Role = 'player';
    const mode = this.config.mode;
    // An invite lets its holder in whatever the mode (the owner's set-up code is one, for the owner).
    // Without one, a password server asks for its password and an invite-only server says no.
    if (!req.invite && mode === 'password' && req.serverPassword !== this.config.password)
      throw new Refusal(403, 'Making an account here needs the server’s password, or an invite. Ask its owner.');
    if (!req.invite && mode === 'invite')
      throw new Refusal(403, 'Making an account here needs an invite. Ask someone on the server for an invite link.');
    if (req.invite) {
      const invite = this.store.useInvite(req.invite, now);
      if (!invite) throw new Refusal(403, 'That invite has run out or was used up. Ask for a new link.');
      role = invite.role === 'owner' ? 'owner' : 'player';
    }
    const user = { id: randomUUID(), name, pubkey, role, created: now };
    this.store.addUser(user);
    if (role === 'owner')
      this.store.log({ at: now, actor: user.id, action: 'owner', target: user.id, reason: 'Signed up with the set-up code' });
    return this.issue(this.store.userById(user.id)!);
  }

  /** Signs in with an identity. An unknown key is a 404: the game offers to make an account then. */
  keySignIn(proof: unknown): Session {
    const user = this.store.userByKey(this.identities.check(proof));
    if (!user) throw new Refusal(404, 'You have no account on this server yet.');
    this.checkBan(user);
    return this.issue(user);
  }

  /** A player changes their own name on this server. */
  rename(user: UserRow, wanted: unknown): Account {
    const name = cleanName(wanted);
    if (!name) throw new Refusal(400, NAME_RULE);
    const taken = this.store.userByName(name);
    if (taken && taken.id !== user.id) throw new Refusal(409, 'That name is taken on this server. Pick another one.');
    this.store.rename(user.id, name);
    if (name !== user.name)
      this.store.log({ at: this.now(), actor: user.id, action: 'rename', target: user.id, reason: `was ${user.name}` });
    return account(this.store.userById(user.id)!);
  }

  /**
   * A one-time link that binds a player's new identity to their account, for one who lost theirs:
   * an admin makes it (`actor`), or the server's command line (no actor: whoever runs it runs the server).
   */
  makeRecovery(actor: UserRow | null, name: unknown): Recovery {
    if (actor && actor.role !== 'owner') throw new Refusal(403, 'Only an admin makes recovery links.');
    const user = typeof name === 'string' ? this.store.userByName(name.trim()) : undefined;
    if (!user) throw new Refusal(404, 'There is no player with that name on this server.');
    if (actor && user.id !== actor.id && user.role === 'owner' && this.store.owners() > 1)
      throw new Refusal(403, 'Another admin’s recovery link comes from the server itself (its command line), not from an admin.');
    const code = randomToken(18);
    const expires = this.now() + RECOVERY_MS;
    this.store.addRecovery(code, user.id, expires);
    this.store.log({
      at: this.now(),
      actor: actor?.id ?? user.id,
      action: 'recovery link',
      target: user.id,
      reason: actor ? '' : 'from the command line',
    });
    return { code, link: recoveryLink(this.config.publicUrl, code), expires };
  }

  /** A recovery link used: the account takes the new identity, and its old sign-ins end. */
  recover(code: unknown, proof: unknown): Session {
    const pubkey = this.identities.check(proof);
    const id = typeof code === 'string' ? this.store.takeRecovery(code, this.now()) : undefined;
    const user = id ? this.store.userById(id) : undefined;
    if (!user) throw new Refusal(403, 'That recovery link has run out or was used. Ask an admin for a new one.');
    const other = this.store.userByKey(pubkey);
    if (other && other.id !== user.id) throw new Refusal(409, `Your identity has another account here already: ${other.name}.`);
    // A banned account takes no new identity: the ban is checked before anything changes.
    this.checkBan(user);
    this.store.setKey(user.id, pubkey);
    this.store.dropRefreshes(user.id);
    return this.issue(this.store.userById(user.id)!);
  }

  /** Trades a refresh token (single-use) for a new pair. */
  refresh(token: unknown): Session {
    const id = typeof token === 'string' ? this.store.takeRefresh(sha256(token), this.now()) : undefined;
    const user = id ? this.store.userById(id) : undefined;
    if (!user) throw new Refusal(401, 'You were signed out. Sign in again.');
    this.checkBan(user);
    return this.issue(user);
  }

  /** The account an access token belongs to, if it is valid and not banned. */
  authenticate(token: string | undefined): UserRow {
    const claims = token ? this.signer.verify<AccessClaims>(token) : undefined;
    const found = claims?.kind === 'access' && claims.exp > this.now() ? this.store.userById(claims.sub) : undefined;
    // A token from before the account's sign-ins were ended (a recovery, a ban) is refused.
    const user = found && (claims!.ep ?? 0) === found.epoch ? found : undefined;
    if (!user) throw new Refusal(401, 'You were signed out. Sign in again.');
    this.checkBan(user);
    return user;
  }

  private checkBan(user: UserRow) {
    if (user.banned_until !== null && user.banned_until > this.now()) {
      const until = user.banned_until >= FOREVER ? '' : ` until ${new Date(user.banned_until).toUTCString()}`;
      throw new Refusal(403, `You are banned from this server${until}.${user.ban_reason ? ` Reason: ${user.ban_reason}` : ''}`);
    }
  }

  private issue(user: UserRow): Session {
    const now = this.now();
    const access = this.signer.sign({ sub: user.id, exp: now + ACCESS_TTL_MS, kind: 'access', ep: user.epoch } satisfies AccessClaims);
    const refresh = randomToken(32);
    this.store.addRefresh(sha256(refresh), user.id, now + REFRESH_TTL_MS);
    return { user: account(user), access, refresh };
  }

  deleteAccount(user: UserRow) {
    if (user.role === 'owner' && this.store.owners() <= 1)
      throw new Refusal(409, 'The last admin’s account cannot be deleted: it runs the server. Make someone else an admin first.');
    this.store.deleteUser(user.id);
  }

  /**
   * An invite link: the server's address and a code that makes accounts. On an invite-only server
   * any player can make one (one use, a week); the owner and moderators can make them in any mode,
   * for as many uses and as long as they like (null: no limit).
   */
  makeInvite(by: UserRow, uses: unknown, hours: unknown): Invite {
    const mod = canModerate(by.role);
    if (this.config.mode !== 'invite' && !mod) throw new Refusal(403, 'Only admins and moderators can make invites here.');
    const code = randomToken(12);
    const n = !mod ? 1 : uses === null ? null : typeof uses === 'number' && Number.isInteger(uses) && uses > 0 ? Math.min(uses, 10_000) : 1;
    const h = !mod
      ? 24 * 7
      : hours === null
        ? null
        : typeof hours === 'number' && Number.isFinite(hours) && hours > 0
          ? Math.min(hours, 24 * 365)
          : 24 * 7;
    const expires = h === null ? null : this.now() + h * 3_600_000;
    this.store.addInvite({ code, by: by.id, uses: n, expires, role: 'player', created: this.now() });
    return { code, uses: n, expires, link: inviteLink(this.config.publicUrl, code) };
  }

  /**
   * The invite in a link to a party, so the link alone brings a friend all the way in: enough for a
   * full party, for a day. Null where the server is open to all, or where this player may not make
   * invites (a password server's players: a friend is asked for its password).
   */
  makePartyInvite(by: UserRow): string | null {
    const { mode } = this.config;
    if (mode === 'public' || (mode === 'password' && !canModerate(by.role))) return null;
    const code = randomToken(12);
    this.store.addInvite({
      code,
      by: by.id,
      uses: PARTY_MAX - 1,
      expires: this.now() + PARTY_INVITE_MS,
      role: 'player',
      created: this.now(),
    });
    return code;
  }

  /** Whether an invite still lets someone in (for the join page; it is not used up by looking). */
  inviteValid(code: string): boolean {
    const i = this.store.invite(code);
    const now = this.now();
    return !!i && (i.expires === null || i.expires > now) && (i.uses === null || i.uses > 0);
  }

  /* Moderation ------------------------------------------------------------------------------- */

  /** The account a moderation action is about, which the actor must outrank. */
  private target(actor: UserRow, name: unknown): UserRow {
    if (!canModerate(actor.role)) throw new Refusal(403, 'Only admins and moderators can do that.');
    const user = typeof name === 'string' ? this.store.userByName(name.trim()) : undefined;
    if (!user) throw new Refusal(404, 'There is no player with that name on this server.');
    if (user.id === actor.id) throw new Refusal(409, 'That is your own account.');
    if (user.role === 'owner' || (user.role === 'moderator' && actor.role !== 'owner'))
      throw new Refusal(403, 'Moderators can only be moderated by an admin, and admins by nobody.');
    return user;
  }

  private reasonOf = (r: unknown) => (typeof r === 'string' ? r.trim().slice(0, 500) : '');

  ban(actor: UserRow, name: unknown, hours: unknown, reason: unknown): UserRow {
    const user = this.target(actor, name);
    const until =
      typeof hours === 'number' && Number.isFinite(hours) && hours > 0 ? Math.min(FOREVER, this.now() + hours * 3_600_000) : FOREVER;
    const why = this.reasonOf(reason);
    this.store.setBan(user.id, until, why || null);
    this.store.dropRefreshes(user.id);
    this.store.log({ at: this.now(), actor: actor.id, action: until >= FOREVER ? 'ban' : `ban ${hours} h`, target: user.id, reason: why });
    return user;
  }

  unban(actor: UserRow, name: unknown, reason: unknown) {
    const user = this.target(actor, name);
    this.store.setBan(user.id, null, null);
    this.store.log({ at: this.now(), actor: actor.id, action: 'unban', target: user.id, reason: this.reasonOf(reason) });
  }

  /** Records a kick from the server (the connection is closed by the caller). */
  kick(actor: UserRow, name: unknown, reason: unknown): UserRow {
    const user = this.target(actor, name);
    this.store.log({ at: this.now(), actor: actor.id, action: 'kick', target: user.id, reason: this.reasonOf(reason) });
    return user;
  }

  /** The account an admin is about to remove. */
  removable(actor: UserRow, name: unknown): UserRow {
    if (actor.role !== 'owner') throw new Refusal(403, 'Only an admin removes players.');
    return this.target(actor, name);
  }

  /**
   * Removes a player for good: the account and all that goes with it (their runs, look, sign-ins).
   * One who has played goes only with the word typed out, whatever the game asking may have shown.
   * The log keeps their name, as the account it would be read from is gone.
   */
  remove(actor: UserRow, name: unknown, reason: unknown, confirm: unknown, played: (id: string) => Played): UserRow {
    const user = this.removable(actor, name);
    if (confirm !== REMOVE_WORD && played(user.id).seconds > REMOVE_FREELY_S)
      throw new Refusal(409, `${user.name} has played here. Type ${REMOVE_WORD} to remove them and their runs.`);
    const why = this.reasonOf(reason);
    this.store.log({
      at: this.now(),
      actor: actor.id,
      action: 'remove',
      target: user.id,
      reason: why ? `${user.name}: ${why}` : user.name,
    });
    this.store.deleteUser(user.id);
    return user;
  }

  /**
   * An admin names another admin (role "owner": every admin can do all the first one can) or a
   * moderator, or makes a player of a moderator. An admin can only be stepped down by themselves,
   * so no admin can push the others out, and never the last one: a server always has an admin.
   */
  setRole(actor: UserRow, name: unknown, role: unknown) {
    if (actor.role !== 'owner') throw new Refusal(403, 'Only an admin names admins and moderators.');
    if (role !== 'owner' && role !== 'moderator' && role !== 'player')
      throw new Refusal(400, 'The role is "owner", "moderator" or "player".');
    const self = typeof name === 'string' && this.store.userByName(name.trim())?.id === actor.id;
    if (self) {
      if (role === 'owner') return;
      if (this.store.owners() <= 1) throw new Refusal(409, 'You are the only admin. Make someone else an admin before you step down.');
      this.store.setRole(actor.id, role);
      this.store.log({ at: this.now(), actor: actor.id, action: `role ${role}`, target: actor.id, reason: 'Stepped down' });
      return;
    }
    const user = this.target(actor, name);
    this.store.setRole(user.id, role);
    this.store.log({ at: this.now(), actor: actor.id, action: `role ${role === 'owner' ? 'admin' : role}`, target: user.id, reason: '' });
  }

  /** Every account, for the admin's list of players (bans still running shown as such). */
  users(actor: UserRow, online: (id: string) => boolean): UserEntry[] {
    if (!canModerate(actor.role)) throw new Refusal(403, 'Only admins and moderators can see the players.');
    const now = this.now();
    return this.store.users().map((u) => {
      const banned = u.banned_until !== null && u.banned_until > now;
      return {
        name: u.name,
        role: u.role,
        created: u.created,
        bannedUntil: banned ? u.banned_until : null,
        banReason: banned ? u.ban_reason : null,
        online: online(u.id),
      };
    });
  }

  audit(actor: UserRow) {
    if (!canModerate(actor.role)) throw new Refusal(403, 'Only admins and moderators can read the moderation log.');
    const name = (id: string) => this.store.userById(id)?.name ?? '(deleted account)';
    return this.store
      .auditLog()
      .map((a) => ({ at: a.at, actor: name(a.actor), action: a.action, target: name(a.target), reason: a.reason }));
  }

  /** Everything the server holds about a player (docs/specs/online-play.md, 3.5). */
  export(user: UserRow) {
    return {
      about:
        'Everything this Soundwave server holds about your account. You sign in with your identity: the server keeps ' +
        'only its public key for this server, below. Sign-ins are stored only as hashes of their tokens.',
      server: { name: this.config.name, address: this.config.publicUrl },
      account: { id: user.id, name: user.name, role: user.role, created: new Date(user.created).toISOString(), publicKey: user.pubkey },
      ban: user.banned_until
        ? { until: user.banned_until >= FOREVER ? 'for ever' : new Date(user.banned_until).toISOString(), reason: user.ban_reason }
        : null,
      invitesMade: this.store.invitesBy(user.id).map((i) => ({
        usesLeft: i.uses,
        expires: i.expires ? new Date(i.expires).toISOString() : null,
        created: new Date(i.created).toISOString(),
      })),
      moderationAboutYou: this.store
        .auditAbout(user.id)
        .map((a) => ({ at: new Date(a.at).toISOString(), action: a.action, reason: a.reason })),
    };
  }
}
