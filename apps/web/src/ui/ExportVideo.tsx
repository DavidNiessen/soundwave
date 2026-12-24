import { Film } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Chart } from '@soundwave/core/chart/types';
import { VIDEO_GRAPHICS } from '../game/graphics';
import type { ReplayInputs } from '@soundwave/core/game/replay';
import { laneLook, type Settings } from '../game/settings';
import {
  QUALITY_FPS,
  videoBytes,
  videoSize,
  type VideoClip,
  type VideoExportSettings,
  type VideoLayout,
  type VideoQuality,
} from '../game/videoExport';
import { planVideo, type VideoPlan } from '../game/videoRender';
import { keysOf } from '../input/bindings';
import { confirmInput } from '../input/pads';
import { TAB_EVENT } from '../input/menuNav';
import type { VenueId } from '../render/venues/catalog';
import type { ReplayMeta } from '../storage/replays';
import { playSfx } from '../audio/sfx';
import { bestClip, isWhole, runBars, runShape, streakClip } from '../video/clips';
import { exportSeconds, videoExports } from '../video/exports';
import { VideoPreview } from '../video/preview';
import type { PreviewAsk, VideoJob } from '../video/protocol';
import { Hint, useHints } from './actions';
import { ClipLine, type ClipPart } from './ClipLine';
import { Dialog } from './Dialog';
import { exportOf, exportStatus, useExports } from './ExportProgress';
import { DIFFICULTY_LABEL, PART_LABEL } from './icons';
import { clock } from './ReplayScreen';
import { VenuePicture } from './VenuePicture';

/** What the video is made from, but for the song. */
export interface ExportRun {
  chart: Chart;
  inputs: ReplayInputs;
  backdrop: VideoJob['backdrop'];
}

const QUALITIES: { value: VideoQuality; label: string; size: string }[] = [
  { value: '720p', label: 'Small', size: '720p' },
  { value: '1080p', label: 'Sharp', size: '1080p' },
  { value: '2160p', label: 'Best', size: '4K' },
];

/** A preview is laid out well before it is wanted sharp: on a large window it is painted larger. */
const previewQuality = (): VideoQuality => (window.innerWidth * window.devicePixelRatio > 2200 ? '1080p' : '720p');

const sizeLabel = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
const timeLabel = (s: number) =>
  s < 55 ? `about ${Math.max(5, Math.ceil(s / 5) * 5)} seconds` : s < 90 ? 'about a minute' : `about ${Math.round(s / 60)} minutes`;

interface Props {
  replay: ReplayMeta;
  /** The song's artwork, while it is in the library, and the 3D stage in use (none: a stage of the player's own picture). */
  cover?: Blob;
  venue: VenueId | null;
  player: Settings;
  /** The song is no longer in the library: the video can have no music. */
  silent: boolean;
  settings: VideoExportSettings;
  load(replay: ReplayMeta): Promise<ExportRun>;
  onChange(s: VideoExportSettings): void;
  /** Starts the export; called straight from the press, so the save dialog may open. Resolves once it is queued, or given up. */
  onStart(s: VideoExportSettings, plan: VideoPlan, clip?: VideoClip): Promise<void>;
  onClose(): void;
}

/**
 * Setting a replay's video up: a real picture of it, the stretch of the song that goes in, its shape
 * and quality, and what is in it. The choices are remembered; the stretch is not, and starts as the
 * whole song. The screen stays while the video is made, and shows it coming along; it can be left.
 */
export function ExportVideoDialog({ replay, cover, venue, player, silent, settings, load, onChange, onStart, onClose }: Props) {
  const hints = useHints(player);
  const music = settings.music && !silent;
  const [run, setRun] = useState<ExportRun | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    load(replay).then(
      (r) => live && setRun(r),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [load, replay]);

  /* How it can be made here ---------------------------------------------------------------- */

  /** What this device can do with each quality; missing while it is still asked. */
  const [plans, setPlans] = useState<Partial<Record<VideoQuality, VideoPlan | null>>>({});
  const [background, setBackground] = useState<boolean | null>(null);
  // While its video is made, the screen shows how that one is made, whatever is chosen for the next.
  const item = exportOf(useExports(), replay.id);
  const { layout } = item?.video ?? settings;
  useEffect(() => {
    let live = true;
    void Promise.all(
      QUALITIES.map(
        async ({ value }) => [value, await planVideo({ ...settings, quality: value, fps: QUALITY_FPS[value] }, music)] as const,
      ),
    ).then((list) => live && setPlans(Object.fromEntries(list)));
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-deps -- what this device encodes depends on the shape and the music alone
  }, [layout, music]);
  useEffect(() => {
    let live = true;
    void videoExports.available().then((ok) => live && setBackground(ok));
    return () => {
      live = false;
    };
  }, []);
  // A size this device cannot encode falls back to the best one it can.
  const encodes = (q: VideoQuality) => plans[q]?.kind === 'frames';
  const some = QUALITIES.some((q) => encodes(q.value));
  const open = (q: VideoQuality) => !some || encodes(q);
  const quality = item ? item.video.quality : open(settings.quality) ? settings.quality : QUALITIES.findLast((q) => open(q.value))!.value;
  const s: VideoExportSettings = item?.video ?? { ...settings, music, quality, fps: QUALITY_FPS[quality] };
  const plan = plans[quality];
  /** Made while the player carries on; otherwise it is recorded on a screen of its own, and only whole. */
  const behind = plan?.kind === 'frames' && background === true;

  /* The stretch ----------------------------------------------------------------------------- */

  const length = Math.max(replay.duration, run?.chart.duration ?? 0, 1);
  const shape = useMemo(() => run && runShape(run.chart, run.inputs, length), [run, length]);
  const [narrow] = useState(() => window.innerWidth < 700);
  const bars = useMemo(
    () =>
      shape ? runBars(shape, narrow ? 90 : 220) : Array.from({ length: narrow ? 90 : 220 }, () => ({ level: 0, kind: 'hit' as const })),
    [shape, narrow],
  );
  const best = useMemo(() => (run && shape ? bestClip(run.chart, shape) : null), [run, shape]);
  const streak = useMemo(() => (run && shape ? streakClip(run.chart, shape) : null), [run, shape]);
  /** The clip, or null for the whole song, and the moment of it on show. */
  const [cut, setCut] = useState<VideoClip | null>(null);
  const [look, setLook] = useState<number | null>(null);
  const clip = item ? (item.clip ?? null) : cut && !isWhole(cut, length) && behind ? cut : null;
  const span = clip ?? { from: 0, to: length };
  const middle = (c: VideoClip | null) => {
    const at = c ?? best ?? { from: 0, to: length };
    return (at.from + at.to) / 2;
  };
  const shown = look ?? middle(clip);
  const presets = [
    { id: 'all', label: 'Whole song', clip: null, off: false },
    { id: 'best', label: 'Best 30 seconds', clip: best, off: !best },
    { id: 'streak', label: 'Longest streak', clip: streak, off: !streak },
  ];
  const same = (a: VideoClip | null, b: VideoClip | null) => a === b || (!!a && !!b && a.from === b.from && a.to === b.to);
  const preset = presets.findIndex((p) => !p.off && same(p.clip, clip));

  /* The export ----------------------------------------------------------------------------- */

  const [starting, setStarting] = useState(false);
  const [over, setOver] = useState<{ ok: boolean; text: string } | null>(null);
  /** The button was pressed while a video is made: once more gives it up. */
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = window.setTimeout(() => setSure(false), 3000);
    return () => clearTimeout(t);
  }, [sure]);
  useEffect(
    () =>
      videoExports.onFinished((i) => {
        if (i.replayId !== replay.id) return;
        setSure(false);
        setOver(
          i.state === 'saved'
            ? { ok: true, text: i.fileName }
            : i.state === 'failed'
              ? { ok: false, text: i.error ?? 'Something went wrong' }
              : null,
        );
      }),
    [replay.id],
  );
  const busy = starting || !!item;
  const press = () => {
    if (item) {
      if (!sure) return setSure(true);
      return videoExports.cancel(item.id);
    }
    if (!plan || !run || starting) return;
    setOver(null);
    setStarting(true);
    void onStart(s, plan, clip ?? undefined).finally(() => setStarting(false));
  };
  const change = (patch: Partial<VideoExportSettings>) => {
    setOver(null);
    onChange({ ...settings, ...patch });
  };
  const cutTo = (c: VideoClip | null, at: number | null = null) => {
    setOver(null);
    setCut(c);
    setLook(at);
  };
  const onMove = (c: VideoClip, part: ClipPart) =>
    // The picture follows the end that is moved: it is the frame the clip will start or stop on.
    cutTo(c, part === 'from' ? c.from : part === 'to' ? c.to - 0.05 : null);

  // The tab buttons (Q and E, the shoulder buttons) go through the stretches on offer.
  const canCut = behind && !busy;
  const step = useRef<(d: number) => void>(() => {});
  step.current = (d) => {
    if (!canCut) return;
    const on = presets.filter((p) => !p.off);
    const at = on.findIndex((p) => p.id === presets[preset]?.id);
    playSfx('tab');
    cutTo(on[at < 0 ? 0 : (at + d + on.length) % on.length].clip);
  };
  useEffect(() => {
    const onTab = (e: Event) => step.current((e as CustomEvent<number>).detail);
    window.addEventListener(TAB_EVENT, onTab);
    return () => window.removeEventListener(TAB_EVENT, onTab);
  }, []);

  /* What the button says -------------------------------------------------------------------- */

  const seconds = span.to - span.from;
  /** A whole song comes with a moment before it and the finale after. */
  const made = clip ? seconds : seconds + 5;
  const takes = exportSeconds(s, made);
  const size = videoSize(s);
  const button = item
    ? sure
      ? { title: 'Cancel the export?', text: 'Press again to throw the video away' }
      : {
          title: item.state === 'saving' ? 'Saving' : `Exporting ${Math.round(item.progress * 100)}%`,
          text: item.state === 'rendering' ? 'You can leave this screen' : exportStatus(item),
        }
    : starting
      ? { title: 'Export', text: 'Getting the song ready…' }
      : over?.ok
        ? { title: 'Saved', text: over.text }
        : {
            title: 'Export',
            text: !plan
              ? 'Checking this device…'
              : plan.kind === 'live'
                ? `Takes ${clock(length + 4)}, as long as the song`
                : `About ${sizeLabel(videoBytes(s, made))}${takes === null ? '' : `, ${timeLabel(takes)}`}`,
          };
  const note =
    error ||
    (over && !over.ok && `The video could not be exported: ${over.text}`) ||
    (plan === null && 'This browser cannot export video. The desktop app, Chrome, Edge and Safari can.') ||
    [
      plan && background !== null && !behind && 'This browser exports only whole songs. Keep the game in front until it is done.',
      silent && 'The song is no longer in your library, so the video has no music.',
    ]
      .filter(Boolean)
      .join(' ');
  const bad = !!error || (!!over && !over.ok) || plan === null;

  const parts: { id: 'hud' | 'stage' | 'music'; label: string; on: boolean; off?: boolean }[] = [
    { id: 'hud', label: 'HUD', on: s.hud },
    { id: 'stage', label: 'Stage', on: s.stage },
    { id: 'music', label: 'Music', on: s.music, off: silent },
  ];

  return (
    <Dialog
      title="Export video"
      variant="page"
      className="video-page"
      hints={hints}
      closeLabel="Back"
      onClose={onClose}
      headEnd={
        <span className="ev-song">
          <b>{replay.title}</b> {PART_LABEL[replay.part]}, {DIFFICULTY_LABEL[replay.difficulty]}
        </span>
      }
      actions={[{ id: 'export', label: 'Export', icon: Film, ...keysOf('replay.export'), disabled: !plan || !run, bar: false, run: press }]}
    >
      <div className="ev">
        <Preview replay={replay} cover={cover} venue={venue} player={player} run={run} video={s} t={shown} making={item?.id ?? null} />

        <section className="ev-side" aria-label="How the video is made" data-nav-group="export">
          <div className="ev-choices">
            <div role="radiogroup" aria-label="Shape">
              <h2 className="ev-label">Shape</h2>
              <div className="ev-shapes">
                {(
                  [
                    ['landscape', 'Wide'],
                    ['portrait', 'Upright'],
                  ] as [VideoLayout, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    className={`ev-pick ${value}`}
                    aria-checked={s.layout === value}
                    disabled={busy}
                    onClick={() => change({ layout: value })}
                  >
                    <i aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div role="radiogroup" aria-label="Quality">
              <h2 className="ev-label">Quality</h2>
              <div className="ev-qualities">
                {QUALITIES.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    role="radio"
                    className="ev-pick"
                    aria-checked={quality === q.value}
                    disabled={busy || !open(q.value)}
                    onClick={() => change({ quality: q.value, fps: QUALITY_FPS[q.value] })}
                  >
                    {q.label}
                    <small>{open(q.value) ? `${q.size}, ${QUALITY_FPS[q.value]} fps` : 'Not on this device'}</small>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <h2 className="ev-label">In the video</h2>
              <div className="ev-parts">
                {parts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="ev-part"
                    aria-pressed={p.on}
                    disabled={busy || p.off}
                    onClick={() => change({ [p.id]: !p.on })}
                  >
                    {p.label}
                    <small>{p.on ? 'On' : 'Off'}</small>
                  </button>
                ))}
              </div>
            </div>
            {note && <p className={`ev-note ${bad ? 'error' : ''}`}>{note}</p>}
          </div>
          <button
            type="button"
            className={`btn primary ev-go ${item ? 'making' : ''} ${sure ? 'sure' : ''}`}
            data-action="export"
            data-autofocus
            disabled={!item && (!plan || !run || starting)}
            title={`${size.width} by ${size.height}`}
            onClick={press}
          >
            {item && <span className="ev-fill" style={{ transform: `scaleX(${item.progress})` }} aria-hidden />}
            <span className="ev-go-text" role="status">
              <b>{button.title}</b>
              <small>{button.text}</small>
            </span>
            <Hint {...keysOf('replay.export')} {...hints} />
          </button>
        </section>

        <section className="ev-cut" aria-label="How much of the song">
          <div className="ev-cut-head">
            <div className="ev-presets" role="radiogroup" aria-label="How much of the song" data-nav-group="clips">
              {presets.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  className="ev-preset"
                  aria-checked={i === preset}
                  disabled={!canCut || p.off}
                  onClick={() => cutTo(p.clip)}
                >
                  {p.label}
                </button>
              ))}
              {hints.mode !== 'touch' && (
                <span className="ev-keys" aria-hidden>
                  <Hint {...keysOf('menus.tabPrev')} {...hints} />
                  <Hint {...keysOf('menus.tabNext')} {...hints} />
                </span>
              )}
            </div>
            <div className="ev-legend">
              <span className="hit">Notes you hit</span>
              <span className="overdrive">Overdrive</span>
              <span className="miss">Misses</span>
              {hints.mode !== 'touch' && (
                <span className="ev-help" aria-hidden>
                  <Hint kbd="ArrowLeft" pad="b14" {...hints} />
                  <Hint kbd="ArrowRight" pad="b15" {...hints} />
                  move it
                  <Hint kbd="Enter" pad={confirmInput(hints.style)} {...hints} />
                  next handle
                </span>
              )}
            </div>
            <span className="ev-length">
              <b>{clock(seconds)}</b>
              {clip && ` ${clock(clip.from)} to ${clock(clip.to)}`}
            </span>
          </div>
          <ClipLine bars={bars} clip={span} length={length} disabled={!canCut} onMove={onMove} />
        </section>
      </div>
    </Dialog>
  );
}

/**
 * The video at one moment, as it will come out; while it is being made, the frame it has come to.
 * The stage's still stands in until the first picture is there, and where there can be none.
 */
function Preview({
  replay,
  cover,
  venue,
  player,
  run,
  video,
  t,
  making,
}: {
  replay: ReplayMeta;
  cover: Blob | undefined;
  venue: VenueId | null;
  player: Settings;
  run: ExportRun | null;
  video: VideoExportSettings;
  t: number;
  /** The export running for this replay. */
  making: string | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'coming' | 'there' | 'none'>('coming');
  /** The shape of the picture on show, which stays until one of the new shape is there. */
  const [shape, setShape] = useState<VideoLayout>(video.layout);
  const show = useCallback((picture: ImageBitmap) => {
    const c = canvas.current;
    if (!c) return picture.close();
    const { width, height } = picture;
    c.width = width;
    c.height = height;
    c.getContext('bitmaprenderer')!.transferFromImageBitmap(picture);
    setShape(height > width ? 'portrait' : 'landscape');
    setState('there');
  }, []);

  const ask: PreviewAsk = { t, layout: video.layout, hud: video.hud, stage: video.stage };
  const asked = useRef(ask);
  asked.current = ask;
  const preview = useRef<VideoPreview | null>(null);
  const first = useRef({ player, cover, title: replay.title, layout: video.layout });
  const idle = making === null;
  useEffect(() => {
    if (!run || !idle) return;
    const { player: p, cover: art, title, layout } = first.current;
    // Once the screen has come in: building a stage takes the graphics card from its entrance.
    const timer = window.setTimeout(() => {
      try {
        preview.current = new VideoPreview(
          {
            id: 'preview',
            title,
            cover: art,
            chart: run.chart,
            inputs: run.inputs,
            // Without its sound: decoding a song takes longer than everything else here.
            song: { channels: [new Float32Array(Math.ceil((run.chart.duration + 1) * 8000))], sampleRate: 8000 },
            trackSpeed: p.trackSpeed,
            lanes: laneLook(p),
            graphics: VIDEO_GRAPHICS,
            uiScale: p.uiScale,
            backdrop: run.backdrop,
            // With everything in it: the HUD and the stage can be switched on at any time.
            video: { hud: true, stage: true, music: false, layout, quality: previewQuality(), fps: 30 },
          },
          show,
          () => setState((s) => (s === 'there' ? s : 'none')),
        );
        preview.current.at(asked.current);
      } catch {
        setState('none');
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      preview.current?.close();
      preview.current = null;
    };
  }, [run, idle, show]);
  useEffect(() => preview.current?.at(asked.current), [t, video.layout, video.hud, video.stage]);
  useEffect(() => {
    if (making === null) return;
    return videoExports.watch((id, picture) => (id === making ? show(picture) : picture.close()));
  }, [making, show]);

  return (
    <section className={`ev-view ${shape}`} data-state={state} aria-label="The video">
      {state !== 'there' && (
        <div className="ev-wait">
          {venue && video.stage && <VenuePicture venue={venue} />}
          <span role="status">{state === 'none' ? 'No picture of it on this device' : 'Drawing the first frame…'}</span>
        </div>
      )}
      <canvas ref={canvas} width={16} height={9} aria-hidden />
      {state === 'there' && idle && <span className="ev-time">{clock(t)}</span>}
    </section>
  );
}
