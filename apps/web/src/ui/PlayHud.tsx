import { Lock, Pause, Zap } from 'lucide-react';
import type { Chart } from '@soundwave/core/chart/types';
import type { HudRefs } from '../game/hudWriter';
import { speedLabel } from '../game/speedUp';
import { keyLabel, type Settings } from '../game/settings';
import { PadGlyph } from '../input/glyphs';
import { useInputMode } from '../input/inputMode';
import { useGlyphStyle } from '../input/usePads';
import { Hint } from './actions';
import { Cover } from './Cover';
import { DIFFICULTY_LABEL, ICON_STROKE, PART_LABEL } from './icons';
import { PlaceCard, StrikeWord, type ShowdownHudProps } from './ShowdownHud';

interface Props {
  title: string;
  /** The song's artwork, while it is at hand. */
  cover?: Blob;
  /** The artwork as an address instead (a video's HUD holds it as text). */
  coverUrl?: string;
  /** Position in the set, from 1, and how many songs the set has. */
  position: number;
  total: number;
  chart: Chart;
  settings: Settings;
  /** The pause button for the mouse and touch (absent: none). */
  onPause?(): void;
  /** Watched, not played: no lane keys and no prompt to press overdrive. */
  replay?: boolean;
  /** A Showdown's song: the player's place, and whom the overdrive button strikes. */
  showdown?: ShowdownHudProps;
  /** A No Miss run: the furthest one so far (0..1) is marked on the timeline. */
  noMiss?: { best: number };
  /** A Speed Up run: how fast the song plays now (1 = its own speed). */
  speed?: number;
}

/**
 * What stands over the highway while a song plays: the song with its score and timeline at the top,
 * the stars and the note streak at the lower left, the multiplier with overdrive beside it on the
 * deck's foot, where the eyes already are, the tag for each note and the break countdown. The controller fills it in (see
 * `hudRefs`); React only lays it out.
 */
export function PlayHud({
  title,
  cover,
  coverUrl,
  position,
  total,
  chart,
  settings,
  onPause,
  replay = false,
  showdown,
  noMiss,
  speed,
}: Props) {
  const mode = useInputMode();
  const style = useGlyphStyle(settings.glyphs);
  const keys = chart.lanes === 5 ? settings.keys5 : settings.keys4;
  const padKeys = chart.lanes === 5 ? settings.pad5 : settings.pad4;
  const usingPad = mode === 'pad';
  return (
    <>
      <div className="touch-layer" data-hud="touch" />

      {onPause && (
        <button type="button" className="hud-pause" data-sfx="none" tabIndex={-1} aria-label="Pause" onClick={onPause}>
          <Pause strokeWidth={ICON_STROKE} aria-hidden />
          <span className="hud-pause-word">Pause</span>
          <Hint kbd="Escape" mode={mode} style={style} />
        </button>
      )}

      <div className="hud-bar">
        <div className="hud-bar-row">
          {coverUrl ? <img className="cover" src={coverUrl} alt="" /> : <Cover blob={cover} title={title} />}
          <span className="hud-song">
            <span className="hud-title">{title}</span>
            <span className="hud-part">
              {PART_LABEL[chart.part]}, {DIFFICULTY_LABEL[chart.difficulty]}
              {total > 1 && ` (${position} of ${total})`}
              {noMiss && ', No Miss'}
              {speed !== undefined && ', Speed Up'}
            </span>
          </span>
          <span className="hud-score" data-hud="score">
            0
          </span>
          {speed !== undefined && (
            <span className="hud-speed" role="status" aria-label={`Speed ${speedLabel(speed)}`}>
              {/* A new number each time, so that it pops. */}
              <b key={speed} className={speed > 1 ? 'up' : ''}>
                {speedLabel(speed)}
              </b>
            </span>
          )}
          <span className="hud-remaining" data-hud="remaining" aria-hidden />
        </div>
        <div className="hud-timeline" data-hud="timeline" aria-hidden>
          <div className="hud-timeline-fill" />
          {noMiss && noMiss.best > 0 && noMiss.best < 1 && <span className="hud-timeline-best" style={{ left: `${noMiss.best * 100}%` }} />}
        </div>
      </div>

      <div className="hud-run">
        <div className="hud-stars" data-hud="stars" data-count="0" role="img" aria-label="Stars earned">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="hud-star" data-state="off" style={{ ['--i' as string]: i }} />
          ))}
        </div>
        <div className="hud-streak">
          <span>Note streak</span>
          <b data-hud="streak">0</b>
        </div>
      </div>

      <div className={`hud-deck ${showdown ? 'showdown' : ''}`}>
        <div className="hud-dial" data-hud="dial" data-level="1">
          <Multiplier />
          {/* The same number again on the violet that rises over the card, in the ink that reads there. */}
          <span className="hud-dial-fill" data-hud="dial-fill" aria-hidden>
            <Multiplier />
          </span>
          <span className="hud-dial-flash" data-hud="dial-flash" aria-hidden />
          {/* A Showdown hit's Drain halves the multiplier while it lasts. */}
          <span className="hud-hold" aria-hidden>
            <Lock strokeWidth={ICON_STROKE} />
          </span>
        </div>

        <button
          type="button"
          className="hud-od"
          data-hud="od"
          data-sfx="none"
          tabIndex={-1}
          aria-label={showdown ? undefined : 'Start overdrive'}
        >
          <Zap strokeWidth={ICON_STROKE} aria-hidden />
          {/* Both have the one place, and one of them shows, by how the meter is (see .hud-od-hint). */}
          <span className="hud-od-hint ready">
            {mode !== 'touch' && !replay && (
              <>
                Press{' '}
                {usingPad ? (
                  <PadGlyph input={settings.padOverdrive} style={style} />
                ) : (
                  <kbd className="keycap-hint">{keyLabel(settings.overdriveKey)}</kbd>
                )}
              </>
            )}
          </span>
          <span className="hud-od-hint on">Double points</span>
          <span className="hud-od-word">{showdown ? <StrikeWord {...showdown} /> : 'Overdrive'}</span>
          <span className="hud-od-meter" aria-hidden>
            <span data-hud="od-fill" />
          </span>
        </button>
        {showdown && <PlaceCard {...showdown} />}
      </div>
      <div className="hud-feedback">
        <div className="fb-tag" data-hud="feedback">
          <span data-hud="fb-word" />
          <svg className="fb-pip" viewBox="0 0 30 18" aria-hidden>
            <rect className="fb-pip-slot" x="1.5" y="1.5" width="27" height="15" rx="7.5" />
            <rect className="fb-pip-bar" x="6" y="6.5" width="18" height="5" rx="2.5" />
          </svg>
        </div>
      </div>
      <div className="hud-break" data-hud="break" aria-live="off">
        <svg viewBox="0 0 120 120" className="hud-break-ring">
          <circle cx="60" cy="60" r="52" className="track" />
          <circle cx="60" cy="60" r="52" className="fill" pathLength={1} data-hud="break-ring" />
        </svg>
        <div className="hud-break-window">
          <div className="hud-break-num" data-hud="break-num" />
        </div>
      </div>
      {!replay &&
        keys.map((k, i) => (
          <span key={i} className={`lane-key lane-${i} ${usingPad ? 'pad' : ''}`}>
            {usingPad ? <PadGlyph input={padKeys[i]} style={style} /> : keyLabel(k)}
          </span>
        ))}
    </>
  );
}

function Multiplier() {
  return (
    <span className="hud-mult">
      <b data-hud="mult">1</b>
      <i>x</i>
    </span>
  );
}

/** The parts of a HUD (see PlayHud) the controller writes to. */
export function hudRefs(root: HTMLElement): HudRefs {
  const q = (s: string) => root.querySelector<HTMLElement>(s)!;
  return {
    root,
    score: q('[data-hud=score]'),
    dial: q('[data-hud=dial]'),
    dialFill: q('[data-hud=dial-fill]'),
    dialFlash: q('[data-hud=dial-flash]'),
    multipliers: [...root.querySelectorAll<HTMLElement>('[data-hud=mult]')],
    stars: q('[data-hud=stars]'),
    timeline: q('[data-hud=timeline]'),
    remaining: q('[data-hud=remaining]'),
    feedback: q('[data-hud=feedback]'),
    feedbackWord: q('[data-hud=fb-word]'),
    streak: q('[data-hud=streak]'),
    keys: Array.from(root.querySelectorAll<HTMLElement>('.lane-key')),
    touchLayer: q('[data-hud=touch]'),
    overdriveButton: q('[data-hud=od]'),
    overdriveFill: q('[data-hud=od-fill]'),
    breakTimer: q('[data-hud=break]'),
    breakNumber: q('[data-hud=break-num]'),
    breakRing: root.querySelector<SVGCircleElement>('[data-hud=break-ring]')!,
  };
}
