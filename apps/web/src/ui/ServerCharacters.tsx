/**
 * The admin page's characters: what this server adds to the game's own. An admin adds one from the
 * figure files made for it (docs/server-characters.md), one for each part it plays; its picture is
 * taken here from the figure itself. The files are looked at before they are sent, so what is wrong
 * with one is said at once, and the server looks again (apps/server/src/content.ts).
 */
import { Drum, FolderOpen, Pencil, Plus, TriangleAlert, Trash2, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { online } from '@soundwave/client/client';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import { CONTENT_NAME_MAX, CONTENT_PICTURE_MAX, type ContentId, type ContentItem } from '@soundwave/core/net/protocol';
import { MATERIAL_MAX, materialHeader, digest } from '@soundwave/core/players/material';
import { checkFigure, FIGURE_MAX, unpackFigure } from '@soundwave/core/players/figure';
import { keysOf } from '../input/bindings';
import { putFigure } from '../render/players/figure';
import { EscHint, Hint, type useHints } from './actions';
import { Dialog } from './Dialog';
import { ICON_STROKE, PART_LABEL } from './icons';
import { facePicture } from './playerPicture';
import { partsOfCharacter, useContentPicture, useServerContent } from './useServerContent';

const MB = 1024 * 1024;
const size = (bytes: number) => (bytes < MB ? `${Math.ceil(bytes / 1024)} KB` : `${+(bytes / MB).toFixed(1)} MB`);
const partList = (parts: readonly Part[]) => parts.map((p) => PART_LABEL[p]).join(', ');

/** The face of a server's character; a plain head until its picture is here. */
export function ServerFace({ id }: { id: ContentId }) {
  const url = useContentPicture(id);
  return url ? <img src={url} alt="" draggable={false} /> : <UserRound className="face-none" strokeWidth={ICON_STROKE} aria-hidden />;
}

export function ServerCharacters({
  owner,
  adding,
  onAdding,
  hints,
}: {
  /** Only admins change anything; moderators see what is there. */
  owner: boolean;
  adding: boolean;
  onAdding(on: boolean): void;
  hints: ReturnType<typeof useHints>;
}) {
  const { items, most, used, room } = useServerContent();
  const [note, setNote] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<ContentItem | null>(null);
  const [removing, setRemoving] = useState<ContentItem | null>(null);
  const list = (items ?? []).filter((i) => i.kind === 'character');
  return (
    <div className="admin-page-body">
      <div className="admin-toolbar">
        <p className="admin-toolbar-stats">
          <strong>{items ? list.length : '…'}</strong> of {most}
          <span className="dim">
            {' '}
            · {size(used)} of {size(room)}
          </span>
        </p>
        {owner && (
          <button
            type="button"
            className="btn primary"
            data-action="admin-add"
            data-autofocus
            disabled={!items || list.length >= most}
            onClick={() => onAdding(true)}
          >
            <Plus strokeWidth={ICON_STROKE} aria-hidden />
            Add a character
            <Hint {...keysOf('admin.add')} {...hints} />
          </button>
        )}
      </div>
      {note && (
        <p className="hint admin-note" role="status">
          {note}
        </p>
      )}
      {!items ? (
        <p className="hint">Loading…</p>
      ) : !list.length ? (
        <div className="admin-empty">
          <Drum strokeWidth={ICON_STROKE} aria-hidden />
          <p>
            {most
              ? 'No characters yet. One you add stands in everyone’s character picker, after the game’s own.'
              : 'This server is set up without characters of its own.'}
          </p>
        </div>
      ) : (
        <ol className="admin-rows scroll">
          {list.map((c) => {
            const parts = partsOfCharacter(c);
            return (
              <li key={c.id} className="admin-row character-row">
                <span className="admin-face">
                  <ServerFace id={c.id} />
                </span>
                <span className="admin-row-text">
                  <span className="admin-row-title">{c.name}</span>
                  <span className="admin-row-sub">
                    {parts.length === PARTS.length ? 'Every part' : partList(parts)} ·{' '}
                    {size(Object.values(c.files).reduce((n, f) => n + f.size, 0))}
                  </span>
                </span>
                {owner && (
                  <>
                    <button type="button" className="btn small" aria-label={`Rename ${c.name}`} onClick={() => setRenaming(c)}>
                      <Pencil strokeWidth={ICON_STROKE} aria-hidden />
                      Rename
                    </button>
                    <button type="button" className="btn small danger" aria-label={`Remove ${c.name}`} onClick={() => setRemoving(c)}>
                      <Trash2 strokeWidth={ICON_STROKE} aria-hidden />
                      Remove
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {adding && <AddCharacter onClose={() => onAdding(false)} onDone={(name) => setNote(`${name} is here for everyone now.`)} />}
      {renaming && (
        <Rename item={renaming} onClose={() => setRenaming(null)} onDone={(name) => setNote(`${renaming.name} is called ${name} now.`)} />
      )}
      {removing && (
        <Dialog title="Remove the character" variant="card" closeLabel="Keep it" onClose={() => setRemoving(null)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">Remove {removing.name}?</h2>
              <p className="hint">It is gone for everyone at once. Whoever plays as {removing.name} is the band’s own again.</p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Keep it
                <EscHint />
              </button>
              <button
                type="button"
                className="btn danger wide"
                onClick={() => {
                  const { id, name } = removing;
                  close();
                  void online.removeContent(id).then(
                    () => setNote(`${name} was removed from the server.`),
                    (e) => setNote((e as Error).message),
                  );
                }}
              >
                Remove
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}

function Rename({ item, onClose, onDone }: { item: ContentItem; onClose(): void; onDone(name: string): void }) {
  const [name, setName] = useState(item.name);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Dialog title="Rename the character" variant="card" closeLabel="Cancel" onClose={onClose}>
      {(close) => (
        <form
          className="pause-card"
          onSubmit={(e) => {
            e.preventDefault();
            void online.renameContent(item.id, name).then(
              (r) => (onDone(r.name), close()),
              (x) => setProblem((x as Error).message),
            );
          }}
        >
          <h2 className="display">Rename {item.name}</h2>
          <label className="meta-field">
            <span className="dim">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={CONTENT_NAME_MAX} data-autofocus />
          </label>
          {problem && (
            <p className="party-error on-card" role="alert">
              {problem}
            </p>
          )}
          <button type="submit" className="btn primary big" disabled={!name.trim() || name.trim() === item.name}>
            Rename
          </button>
          <button type="button" className="btn" data-sfx="back" onClick={close}>
            Cancel
            <EscHint />
          </button>
        </form>
      )}
    </Dialog>
  );
}

const base64 = (b: Blob) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).split(',')[1] ?? '');
    r.onerror = () => fail(new Error('That file could not be read.'));
    r.readAsDataURL(b);
  });
/** An id of its own for a character that is on no server yet, to picture it by. */
const draftId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

function AddCharacter({ onClose, onDone }: { onClose(): void; onDone(name: string): void }) {
  const [name, setName] = useState('');
  const [materials, setMaterials] = useState<File | null>(null);
  const [files, setFiles] = useState<Partial<Record<Part, File>>>({});
  const [picture, setPicture] = useState<{ blob: Blob; url: string } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const has = PARTS.filter((p) => files[p]);
  const shown = picture?.url;
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown)), [shown]);

  const take = async (chosen: File[]) => {
    const wrong: string[] = [];
    const next = { ...files };
    const id = draftId();
    let first: Part | undefined;
    for (const file of chosen)
      try {
        if (/\.swmat$/i.test(file.name)) {
          if (file.size > MATERIAL_MAX) throw new Error('Materials exceed 8 MiB.');
          materialHeader(new Uint8Array(await file.arrayBuffer()));
          setMaterials(file);
          continue;
        }
        if (file.size > FIGURE_MAX) throw new Error(`A figure can be at most ${size(FIGURE_MAX)}.`);
        const figure = await unpackFigure(await file.arrayBuffer());
        checkFigure(figure);
        next[figure.part] = file;
        first ??= figure.part;
        putFigure(id, figure);
        // zed-lead.figure: Zed, unless the player has named them already.
        const from = file.name.replace(/\.figure$/i, '').replace(new RegExp(`[-_ ]${figure.part}$`, 'i'), '');
        setName((n) => n || (from.charAt(0).toUpperCase() + from.slice(1)).slice(0, CONTENT_NAME_MAX));
      } catch (e) {
        const why = (e as Error).message;
        wrong.push(`${file.name} is not a figure the stage can show.${/^[A-Z].*\.$/.test(why) ? ` ${why}` : ''}`);
      }
    setFiles(next);
    setProblems(wrong);
    if (!first) return;
    try {
      const blob = await facePicture(first, { custom: id });
      if (blob.size > CONTENT_PICTURE_MAX) throw new Error('too big');
      setPicture({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setProblems([...wrong, 'No picture could be taken of it on this device.']);
    }
  };

  const add = async (close: () => void) => {
    if (!picture) return;
    setBusy(true);
    try {
      const sent: Record<string, string> = { picture: await base64(picture.blob) };
      for (const p of has) sent[p] = await base64(files[p]!);
      if (materials && (await online.supportsMaterials())) {
        const { header, chunk } = materialHeader(new Uint8Array(await materials.arrayBuffer()));
        for (const role of header.roles) {
          const file = files[role.part];
          if (!file || (await digest(new Uint8Array(await file.arrayBuffer()))) !== role.figure)
            throw new Error('Materials need the matching final ' + role.part + ' figure.');
        }
        for (const c of [...header.maps, ...header.roles]) if ((await digest(chunk(c))) !== c.hash) throw new Error('Damaged materials.');
        sent.materials = await base64(materials);
      }
      const made = await online.addContent({ kind: 'character', name, files: sent });
      onDone(made.name);
      close();
    } catch (e) {
      setProblems([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="Add a character" variant="card" className="wide-card" closeLabel="Cancel" onClose={onClose}>
      {(close) => (
        <form
          className="window-body add-character"
          onSubmit={(e) => {
            e.preventDefault();
            void add(close);
          }}
        >
          <h2 className="display">Add a character</h2>
          {materials && (
            <p>
              {materials.name}{' '}
              <button type="button" onClick={() => setMaterials(null)}>
                Remove materials
              </button>
            </p>
          )}
          <p className="hint">
            One .figure per part and an optional .swmat for compatible servers. Add only characters you made or may share: whoever runs the
            server answers for them.
          </p>
          <div className="add-character-who">
            <span className="admin-face big">
              {picture ? (
                <img src={picture.url} alt="" draggable={false} />
              ) : (
                <UserRound className="face-none" strokeWidth={ICON_STROKE} aria-hidden />
              )}
            </span>
            <div>
              <input
                ref={chooser}
                type="file"
                accept=".figure,.swmat"
                multiple
                hidden
                onChange={(e) => {
                  void take([...(e.target.files ?? [])]);
                  e.target.value = '';
                }}
              />
              <button type="button" className="btn" data-autofocus disabled={busy} onClick={() => chooser.current?.click()}>
                <FolderOpen strokeWidth={ICON_STROKE} aria-hidden />
                {has.length ? 'Choose more files' : 'Choose the files'}
              </button>
              <p className="hint" role="status">
                {!has.length
                  ? 'No files yet.'
                  : has.length === PARTS.length
                    ? 'They play every part.'
                    : `They play ${partList(has)}. The band’s own stand in for them on ${partList(PARTS.filter((p) => !files[p]))}.`}
              </p>
            </div>
          </div>
          <label className="meta-field">
            <span className="dim">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={CONTENT_NAME_MAX} />
          </label>
          {problems.map((p) => (
            <p key={p} className="party-error on-card" role="alert">
              <TriangleAlert strokeWidth={ICON_STROKE} aria-hidden />
              {p}
            </p>
          ))}
          <div className="add-character-end">
            <button type="submit" className="btn primary" disabled={busy || !has.length || !picture || !name.trim()}>
              {busy ? 'Adding…' : 'Add to the server'}
            </button>
            <button type="button" className="btn" data-sfx="back" onClick={close}>
              Cancel
              <EscHint />
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
