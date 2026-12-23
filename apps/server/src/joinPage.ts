/**
 * The page an invite link opens (`/join?invite=…`). Every server serves its own, so an invite works
 * with nothing hosted anywhere else: it opens the desktop app on a soundwave:// link, or the web
 * game with the invite filled in, and says how to paste the link in by hand. It looks like the game's
 * own way in (apps/web/src/ui/WayIn.tsx): the words large on the near-black, and the door beside them.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { joinQuery } from '@soundwave/core/net/protocol';
import type { Config } from './config.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The game's own files on the page, from packages/brand (the server's image copies them in: apps/server/Dockerfile). */
export const JOIN_FILES = [
  'band/duo.webp',
  'band/bass.webp',
  'fonts/bai-jamjuree/bai-jamjuree-latin-600-normal.woff2',
  'fonts/bai-jamjuree/bai-jamjuree-latin-700-normal.woff2',
  'fonts/bai-jamjuree/bai-jamjuree-latin-ext-700-normal.woff2',
] as const;

/**
 * A picture or font of the game's, written into the page itself: the page is one answer, also behind
 * a proxy that serves the server under a path. Read once, on the first invite opened. A server
 * without the file still has a page that works, so what is missing is left out.
 */
const files = new Map<string, string>();
const { resolve } = createRequire(import.meta.url);
function dataUrl(type: string, path: (typeof JOIN_FILES)[number]): string {
  let url = files.get(path);
  if (url === undefined) {
    try {
      url = `data:${type};base64,${readFileSync(resolve(`@soundwave/brand/${path}`)).toString('base64')}`;
    } catch {
      url = '';
    }
    files.set(path, url);
  }
  return url;
}

/** Bai Jamjuree: 600 for sentences, 700 for the words that are large (a server's name may need the wider set). */
const FONTS = [
  { weight: 600, file: JOIN_FILES[2], range: 'U+0000-00FF, U+2000-206F, U+20AC, U+2122' },
  { weight: 700, file: JOIN_FILES[3], range: 'U+0000-00FF, U+2000-206F, U+20AC, U+2122' },
  { weight: 700, file: JOIN_FILES[4], range: 'U+0100-02BA, U+1E00-1E9F, U+1EF2-1EFF' },
];
const fontFaces = () =>
  FONTS.map(({ weight, file, range }) => {
    const url = dataUrl('font/woff2', file);
    return (
      url &&
      `@font-face { font-family: 'Bai Jamjuree'; font-weight: ${weight}; src: url(${url}) format('woff2'); unicode-range: ${range}; }`
    );
  }).join('\n');

/**
 * `kind`: an invite (the default), or a recovery link an admin made for a player who lost their
 * identity (it binds their new one to their account). `party`: the party the invite is to, whose link
 * may have no `code` (the server wants none, or it was used up).
 */
export function joinPage(config: Config, code: string, valid: boolean, kind: 'invite' | 'recover' = 'invite', party = ''): string {
  const name = esc(config.name);
  const carries = joinQuery({ [kind]: code, party });
  const query = `server=${encodeURIComponent(config.publicUrl)}&${carries}`;
  const app = `soundwave://join?${query}`;
  const web = `${config.webGameUrl}/?${query}`;
  const link = `${config.publicUrl}/join?${carries}`;
  const recover = kind === 'recover';
  // The door the link belongs to in the game: the pair for an invite, the bass player for coming back.
  const figure = dataUrl('image/webp', recover ? 'band/bass.webp' : 'band/duo.webp');
  const lead = !valid ? 'Your invite to' : recover ? 'Welcome back to' : party ? 'You’re invited to a party on' : 'You’re invited to';
  const about = !valid
    ? 'It has run out or was used up. Ask whoever sent it for a new link.'
    : recover
      ? 'This link gives you your account back, with the identity of the game you open it in. It works once.'
      : esc(config.description) || 'Play Soundwave together, with your own music.';
  const ways =
    valid &&
    `<div class="ways">
      <a class="btn" href="${esc(app)}">Open in the Soundwave app</a>
      <a class="text" href="${esc(web)}">Play in your browser</a>
      <a class="text" href="${esc(config.downloadUrl)}">Download Soundwave</a>
    </div>`;
  const paste =
    valid &&
    `<div class="paste">
      <p>Did the app not open? In Soundwave, go to <b>Online</b>, choose <b>${recover ? 'I’ve been here before' : 'I was invited'}</b> and paste this link:</p>
      <code>${esc(link)}</code>
    </div>`;
  // As large as its letters leave room for: a long name takes more lines, and no word is broken.
  const size = Math.max(9, Math.min(16, config.name.length), ...config.name.split(/\s+/).map((w) => w.length));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0c0a11">
<title>Join ${name} · Soundwave</title>
<style>
  ${fontFaces()}
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; min-height: 100svh; display: flex; background: #0c0a11; color: #fff;
    font: 600 clamp(1rem, 0.35vw + 0.85rem, 1.3rem)/1.4 'Bai Jamjuree', system-ui, sans-serif; }
  main { flex: 1.55 1 0; min-width: 0; container-type: inline-size; display: flex; flex-direction: column; justify-content: space-between;
    gap: 2rem; padding: clamp(1.2rem, 4vh, 2.6rem) clamp(1.2rem, 4vw, 4.5rem); }
  p, h1 { margin: 0; }
  .mark { display: flex; align-items: center; gap: 0.6rem; font-size: 1.25em; font-weight: 700; line-height: 1; text-transform: uppercase; }
  .mark::before { content: ''; width: 1.25rem; height: 1.25rem; border: 0.375rem solid #a78bff; border-radius: 50%; }
  h1 { font-weight: 700; line-height: 0.92; letter-spacing: -0.045em; text-transform: uppercase; overflow-wrap: anywhere; }
  h1 span { display: block; margin-bottom: 0.5em; font-size: clamp(1.4rem, 5cqw, 2.6rem); line-height: 1; letter-spacing: -0.03em; }
  h1 strong { display: block; line-height: 1.02; font-size: clamp(1.7rem, min(calc(150cqw / var(--len)), 24vh), 9.5rem); font-weight: inherit; }
  .about { max-width: 34em; margin-top: 1.4em; font-size: 1.12em; overflow-wrap: anywhere; }
  .ways { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.6rem; margin-top: 1.8em; }
  .ways::after { content: ''; order: 1; flex-basis: 100%; }
  .text { order: 2; }
  .btn { display: grid; place-items: center; min-height: 3.75rem; padding: 0.4rem 1.4rem; border-radius: 0.75rem; background: #6b3ff2; color: #fff;
    font-size: 1.25em; font-weight: 700; line-height: 1.1; letter-spacing: -0.02em; text-align: center; text-decoration: none; text-transform: uppercase;
    transition: background 0.18s; }
  .text { padding: 0.7rem 0; color: inherit; text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 5px; }
  @media (hover: hover) { .btn:hover { background: #7b4dff; } .text:hover { color: #ab90ff; } }
  a:focus-visible { outline: 3px solid #b9a3ff; outline-offset: 3px; border-radius: 0.75rem; }
  .paste { color: #c9c4d6; }
  .paste b { color: #fff; font-weight: inherit; }
  code { display: block; width: fit-content; max-width: 100%; margin-top: 0.6rem; padding: 0.7rem 0.9rem; border-radius: 0.6rem; background: #1d1a25; color: #fff;
    font: inherit; overflow-wrap: anywhere; user-select: all; -webkit-user-select: all; }
  .door { position: relative; flex: 1 1 0; min-width: 0; overflow: hidden; background: #7b4dff; }
  .door.back { background: #fff; }
  .door.shut { background: #1d1a25; }
  .door img { position: absolute; left: 50%; bottom: 0; height: min(92%, 62rem, 43vw); transform: translate(-46%, 17%); animation: walk-on 0.5s cubic-bezier(0.23, 1, 0.32, 1); }
  .door.shut img { filter: grayscale(1); opacity: 0.35; }
  @keyframes walk-on { from { opacity: 0; transform: translate(-30%, 17%); } }
  @media (max-width: 760px), (max-width: 1100px) and (orientation: portrait) {
    body { flex-direction: column-reverse; }
    main { flex: 1 0 auto; justify-content: flex-start; }
    .mark { display: none; }
    .door { flex: 0 0 34vh; }
    .door img { height: 190%; transform: translate(-46%, 50%); animation: none; }
    .door.shut { flex-basis: 40vh; }
    .btn { flex: 1 0 100%; }
  }
  @media (prefers-reduced-motion: reduce) { .door img { animation: none; } }
</style>
</head>
<body>
<main>
  <p class="mark">Soundwave</p>
  <div>
    <h1 style="--len: ${size}"><span>${lead}</span><strong>${name}</strong></h1>
    <p class="about">${about}</p>
    ${ways || ''}
  </div>
  ${paste || '<p></p>'}
</main>
<div class="door ${valid ? (recover ? 'back' : '') : 'shut'}">${figure && `<img src="${figure}" alt="">`}</div>
</body>
</html>`;
}
