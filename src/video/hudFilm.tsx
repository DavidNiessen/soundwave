/**
 * The game's own HUD in a replay's video. The HUD is made of elements, which cannot be drawn onto a
 * canvas as they are, so it is set up out of sight in a frame the size of the video's screen, with
 * the game's stylesheet, and written to as in the game (HudWriter). For each frame of the video its
 * animations are put where the video's clock has them, and each part is written down as it looks. The
 * parts of many frames are then pictured together: an SVG holding them and the rules that style them.
 *
 * This runs on the page (a worker has no elements), and hands the pictures to the video's worker.
 */
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { HudWriter, type HudPlace } from '../game/hudWriter';
import { DEFAULT_SETTINGS } from '../game/settings';
import { videoScreen, videoSize } from '../game/videoExport';
import { hudRefs, PlayHud } from '../ui/PlayHud';
import { absoluteUrls, escapeXml, fontCovers, mentionsAny, viewportToPixels } from './hudStyles';
import type { HudFrame, HudReel, PaintJob } from './protocol';

/**
 * The parts pictured one by one, and how far each reaches beyond its own box as it moves (a ring
 * runs off a card, a star pops), as a share of its size.
 */
const PARTS = [
  { id: 'bar', reach: 0 },
  { id: 'run', reach: 0.15 },
  { id: 'deck', reach: 0.35 },
  { id: 'feedback', reach: 0.4 },
  { id: 'break', reach: 0.9 },
] as const;

/** Classes the HUD takes on as it goes, which it does not have at the start. */
const STATES = ['overdrive', 'od-ready', 'strike-ready', 'drained', 'interlude', 'pop', 'on', 'final', 'leaving', 'ghost'];

/** Keys of a keyframe that are not properties. */
const NOT_STYLE = new Set(['offset', 'computedOffset', 'easing', 'composite']);
const cssName = (key: string) => (key.startsWith('--') ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));

const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error ?? new Error('A file could not be read.'));
    r.readAsDataURL(blob);
  });

/** The artwork as small as the HUD shows it: it goes into every picture of the bar. */
async function smallCover(cover: Blob, size: number): Promise<string | null> {
  try {
    const picture = await createImageBitmap(cover);
    const side = Math.min(picture.width, picture.height);
    const canvas = new OffscreenCanvas(size, size);
    const g = canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, size, size);
    picture.close();
    return await dataUrl(await canvas.convertToBlob({ type: 'image/png' }));
  } catch {
    // A picture that cannot be read: the generated one stands in, as for a song without artwork.
    return null;
  }
}

/** Every rule of the page's stylesheets, with addresses that hold anywhere. */
function pageStyles(): string {
  let css = '';
  for (const sheet of document.styleSheets) {
    const base = sheet.href ?? document.baseURI;
    try {
      for (const rule of sheet.cssRules) css += `${absoluteUrls(rule.cssText, base)}\n`;
    } catch {
      /* a sheet from elsewhere (a browser extension's) is not the game's */
    }
  }
  return css;
}

export class HudFilm {
  private readonly scale: number;
  private readonly writer: HudWriter;
  private readonly hud: HTMLElement;
  private readonly parts: { id: string; reach: number; el: HTMLElement }[];
  /** When each animation began, on the video's clock. */
  private readonly born = new WeakMap<Animation, number>();
  private readonly serializer = new XMLSerializer();
  private css = '';

  private constructor(
    private readonly frame: HTMLIFrameElement,
    private readonly root: Root,
    private readonly job: PaintJob,
    place: HudPlace,
  ) {
    this.scale = videoSize(job.video).width / videoScreen(job.video.layout).width;
    this.hud = this.doc.querySelector<HTMLElement>('.hud')!;
    this.parts = PARTS.map((p) => ({ ...p, el: this.hud.querySelector<HTMLElement>(`.hud-${p.id}`)! }));
    const { beats, downbeats } = job.chart;
    const bars = downbeats.map((i) => beats[i]).filter((x) => x !== undefined);
    this.writer = new HudWriter(hudRefs(this.hud), job.chart, bars, true);
    this.writer.place(place);
  }

  private get doc() {
    return this.frame.contentDocument!;
  }

  /** Sets the HUD of a job up. Throws where this browser cannot picture elements. */
  static async open(job: PaintJob, place: HudPlace): Promise<HudFilm> {
    const { width, height } = videoScreen(job.video.layout);
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px;border:0;visibility:hidden;pointer-events:none`;
    document.body.append(frame);
    let root: Root | null = null;
    try {
      const doc = frame.contentDocument!;
      const html = doc.documentElement;
      html.lang = document.documentElement.lang;
      // Laid out as for a mouse, whatever is in the player's hands as the video is made.
      html.dataset.input = 'mouse';
      html.dataset.motion = document.documentElement.dataset.motion ?? 'full';
      html.style.setProperty('--ui-scale', String(job.uiScale));
      const style = doc.createElement('style');
      style.textContent = pageStyles();
      doc.head.append(style);
      const play = doc.createElement('div');
      play.className = `play film ${job.video.layout}`;
      play.dataset.lanes = String(job.chart.lanes);
      const hud = doc.createElement('div');
      hud.className = 'hud';
      play.append(hud);
      doc.body.append(play);

      const rem = Number.parseFloat(frame.contentWindow!.getComputedStyle(html).fontSize);
      const cover = job.cover ? await smallCover(job.cover, Math.ceil(4 * rem * (videoSize(job.video).width / width))) : null;
      root = createRoot(hud);
      const made = root;
      flushSync(() =>
        made.render(
          <PlayHud
            title={job.title}
            coverUrl={cover ?? undefined}
            position={1}
            total={1}
            chart={job.chart}
            settings={DEFAULT_SETTINGS}
            replay
          />,
        ),
      );
      const film = new HudFilm(frame, root, job, place);
      await film.gatherStyles();
      await film.check();
      // The HUD's first look is where it starts, not something it moves into.
      for (const a of doc.getAnimations()) a.finish();
      return film;
    } catch (e) {
      root?.unmount();
      frame.remove();
      throw e;
    }
  }

  dispose() {
    this.writer.dispose();
    // It may be a screen going away that ends this, and React takes nothing down in the middle of that.
    setTimeout(() => {
      this.root.unmount();
      this.frame.remove();
    }, 0);
  }

  /**
   * The rules the pictures need, as one text: those that can hold for the HUD, with its typefaces
   * inside. In a picture the window is the picture's own, so what depends on the window's size
   * (media queries, vw and vh) is settled here.
   */
  private async gatherStyles() {
    const win = this.frame.contentWindow! as Window & typeof globalThis;
    const { width, height } = videoScreen(this.job.video.layout);
    const known = new Set(['play', 'film', ...STATES]);
    for (const el of this.doc.querySelectorAll('.play, .play *')) for (const c of el.classList) known.add(c);
    const faces: CSSFontFaceRule[] = [];
    let css = '';
    const take = (rules: CSSRuleList) => {
      for (const rule of rules) {
        if (rule instanceof win.CSSStyleRule) {
          if (mentionsAny(rule.selectorText, known)) css += rule.cssText;
        } else if (rule instanceof win.CSSMediaRule) {
          if (win.matchMedia(rule.media.mediaText).matches) take(rule.cssRules);
        } else if (rule instanceof win.CSSSupportsRule) {
          if (win.CSS.supports(rule.conditionText)) take(rule.cssRules);
        } else if (rule instanceof win.CSSFontFaceRule) faces.push(rule);
        else if (!(rule instanceof win.CSSKeyframesRule)) css += rule.cssText;
      }
    };
    for (const sheet of this.doc.styleSheets) take(sheet.cssRules);

    // The words on the tag and the numbers come later, but are all plain letters.
    const text = this.hud.textContent ?? '';
    let fonts = '';
    for (const face of faces) {
      const family = face.style.getPropertyValue('font-family');
      const weight = face.style.getPropertyValue('font-weight');
      const range = face.style.getPropertyValue('unicode-range');
      if (!family.includes('Bai Jamjuree') || !['600', '700'].includes(weight) || !fontCovers(range, `A${text}`)) continue;
      const url = /url\("?([^")]+)"?\)/.exec(face.style.getPropertyValue('src'))?.[1];
      if (!url) continue;
      const file = await dataUrl(await (await fetch(url)).blob());
      fonts += `@font-face{font-family:${family};font-weight:${weight};${range ? `unicode-range:${range};` : ''}src:url("${file}") format("woff2")}`;
      // The frame lays the HUD out with the same faces.
      await this.doc.fonts.load(`${weight} 16px ${family}`, `A${text}`);
    }
    const rem = win.getComputedStyle(this.doc.documentElement).fontSize;
    this.css = escapeXml(
      `${fonts}${viewportToPixels(css, width, height)}
      svg:root{font-size:${rem};--ui-scale:${this.job.uiScale};background:none}
      body{width:${width}px;height:${height}px;background:none!important}
      .play{background:none!important}
      *,*::before,*::after{animation:none!important;transition:none!important}`,
    );
  }

  /** Makes sure a picture really comes out, and can be read back: some browsers leave it blank or lock the canvas. */
  private async check() {
    const markup = '<b style="position:absolute;inset:0;background:#f00"></b>';
    const sheet = await this.picture([{ markup, x: 0, y: 0, width: 4, height: 4, sx: 0, sy: 0 }], 4, 4);
    const g = new OffscreenCanvas(4, 4).getContext('2d')!;
    g.drawImage(sheet, 0, 0);
    sheet.close();
    if (g.getImageData(1, 1, 1, 1).data[0] < 200) throw new Error('Elements come out blank in a picture here.');
  }

  /** Moves the HUD on through these frames, and pictures its parts in each but the first `unseen`. */
  async draw(frames: HudFrame[], unseen = 0): Promise<HudReel> {
    // What looks the same is pictured once, however many frames show it.
    const tiles = new Map<string, Tile>();
    const css: string[] = [];
    const shown: Tile[][] = [];
    let rested = performance.now();
    for (const [i, f] of frames.entries()) {
      await this.moveTo(f);
      shown.push(i < unseen ? [] : this.writeDown(tiles, css));
      // The page has a turn now and then: the menus stay smooth meanwhile.
      if (performance.now() - rested > 6) {
        await new Promise((r) => setTimeout(r, 0));
        rested = performance.now();
      }
    }

    // Laid out in rows, on as many sheets as it takes.
    const plans: { tiles: Tile[]; width: number; height: number }[] = [];
    const sheetOf = new Map<Tile, number>();
    let x = 0;
    let y = 0;
    let row = 0;
    for (const tile of [...tiles.values()].sort((a, b) => b.height - a.height)) {
      if (x + tile.width > SHEET && x) {
        x = 0;
        y += row;
        row = 0;
      }
      let plan = plans.at(-1);
      if (!plan || (y + tile.height > SHEET && y)) {
        plans.push((plan = { tiles: [], width: 0, height: 0 }));
        x = y = row = 0;
      }
      tile.sx = x;
      tile.sy = y;
      plan.tiles.push(tile);
      sheetOf.set(tile, plans.length - 1);
      x += tile.width;
      row = Math.max(row, tile.height);
      plan.width = Math.max(plan.width, x);
      plan.height = Math.max(plan.height, y + tile.height);
    }
    const sheets: ImageBitmap[] = [];
    for (const p of plans) sheets.push(await this.picture(p.tiles, p.width, p.height, css.join('')));
    return {
      sheets,
      frames: shown.map((list) =>
        list.map((tile) => ({
          x: tile.x,
          y: tile.y,
          width: tile.width,
          height: tile.height,
          sheet: sheets[sheetOf.get(tile)!],
          sx: tile.sx,
          sy: tile.sy,
        })),
      ),
    };
  }

  /** Puts the HUD, and every animation on it, where the video's clock has them in this frame. */
  private async moveTo(f: HudFrame) {
    const w = this.writer;
    if (f.first) w.reset(f.run.overdriveActive);
    w.interlude(f.interlude);
    w.drained(f.drained);
    if (f.feedback) w.feedback(f.feedback.text, f.feedback.kind, f.feedback.delta);
    w.update(f.run, f.t, f.beat, { countdown: f.playing, strike: false });
    for (const a of this.doc.getAnimations()) {
      let born = this.born.get(a);
      if (born === undefined) {
        this.born.set(a, (born = f.now));
        a.pause();
      }
      const at = f.now - born;
      if (at >= Number(a.effect!.getComputedTiming().endTime)) a.finish();
      else a.currentTime = at;
    }
    // What waits for an animation to end (a number that rolled away is taken out) runs first.
    await Promise.resolve();
    await Promise.resolve();
  }

  /** The parts of the HUD in view, as they look now: tiles made before are used again. */
  private writeDown(tiles: Map<string, Tile>, css: string[]): Tile[] {
    const win = this.frame.contentWindow!;
    // A picture does not move: what is animated right now is written down as it stands. The names
    // it goes by are set once the tile is known to be new, so that equal tiles are found.
    const moving = new Map<Element, string[]>();
    for (const a of this.doc.getAnimations()) {
      const effect = a.effect as KeyframeEffect;
      const el = effect.target;
      if (!el) continue;
      const style = win.getComputedStyle(el, effect.pseudoElement);
      const names = new Set(effect.getKeyframes().flatMap((k) => Object.keys(k).filter((x) => !NOT_STYLE.has(x))));
      const held = [...names].map((k) => `${cssName(k)}:${style.getPropertyValue(cssName(k))}!important`).join(';');
      const rules = moving.get(el) ?? [];
      rules.push(`${effect.pseudoElement ?? ''}{${held}}`);
      moving.set(el, rules);
    }
    const out: Tile[] = [];
    const s = this.scale;
    for (const { id, reach, el } of this.parts) {
      if (win.getComputedStyle(id === 'feedback' ? el.firstElementChild! : el).opacity === '0') continue;
      const box = el.getBoundingClientRect();
      // The outer edges lie on whole pixels of the video, so nothing is drawn between two.
      const mx = box.width * reach;
      const my = Math.max(box.height * reach, reach && 24);
      const x = Math.floor((box.left - mx) * s);
      const y = Math.floor((box.top - my) * s);
      const width = Math.ceil((box.right + mx) * s) - x;
      const height = Math.ceil((box.bottom + my) * s) - y;
      // Only the deck goes by the values on the HUD itself (--streak-p, --od-level).
      const hud = `class="${this.hud.className}"${id === 'deck' ? ` style="${escapeXml(this.hud.style.cssText)}"` : ''}`;
      const inside = [...moving].filter(([target]) => el.contains(target));
      const mark = (name: (n: number) => string) => inside.forEach(([target], n) => target.setAttribute('data-film', name(n)));
      const write = () => `<div ${hud}>${this.serializer.serializeToString(el)}</div>`;
      mark(String);
      const key = `${x},${y},${width},${height}|${inside.map(([, r]) => r.join('')).join('|')}|${write()}`;
      let tile = tiles.get(key);
      if (!tile) {
        const n0 = `${tiles.size}-`;
        mark((n) => n0 + n);
        inside.forEach(([, rules], n) => rules.forEach((r) => css.push(`[data-film="${n0}${n}"]${r}`)));
        tiles.set(key, (tile = { markup: write(), x, y, width, height, sx: 0, sy: 0 }));
      }
      for (const [target] of inside) target.removeAttribute('data-film');
      out.push(tile);
    }
    return out;
  }

  /** Pictures these tiles on one sheet, in the video's pixels. */
  private async picture(tiles: Tile[], width: number, height: number, css = ''): Promise<ImageBitmap> {
    const s = this.scale;
    const screen = videoScreen(this.job.video.layout);
    const play = [...this.hud.parentElement!.attributes].map((a) => `${a.name}="${escapeXml(a.value)}"`).join(' ');
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" data-input="mouse" data-motion="${this.doc.documentElement.dataset.motion}" ` +
      `width="${width}" height="${height}"><style>${this.css}${escapeXml(css)}</style>${tiles
        .map(
          (t) =>
            `<svg x="${t.sx}" y="${t.sy}" width="${t.width}" height="${t.height}" style="overflow:hidden" ` +
            `viewBox="${t.x / s} ${t.y / s} ${t.width / s} ${t.height / s}">` +
            `<foreignObject x="0" y="0" width="${screen.width}" height="${screen.height}">` +
            `<body xmlns="http://www.w3.org/1999/xhtml"><div ${play}>${t.markup}</div></body></foreignObject></svg>`,
        )
        .join('')}</svg>`;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The HUD could not be pictured.'));
      // An address made of the text itself: from a Blob's, the canvas would be locked.
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });
    // By way of a canvas: a bitmap made straight from such a picture counts as from elsewhere, and
    // locks every canvas it is drawn on.
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d')!.drawImage(img, 0, 0);
    return canvas.transferToImageBitmap();
  }
}

/** A part of the HUD as it looked in some frame: where it stands on the video, and on its sheet. */
interface Tile {
  markup: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sx: number;
  sy: number;
}

/** The longest side of a sheet, pixels. */
const SHEET = 4096;
