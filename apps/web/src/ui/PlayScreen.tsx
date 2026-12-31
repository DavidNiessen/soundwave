import { LogOut, Play, RotateCcw, Settings as SettingsIcon, SkipForward } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { showSong } from '../app/discord';
import { StageBackdrop } from './StageBackdrop';
import { getEngine } from '../audio/engine';
import { playSfx } from '../audio/sfx';
import { playShowdownSfx } from '../audio/showdownSfx';
import type { Chart } from '@soundwave/core/chart/types';
import type { Results } from '@soundwave/core/game/GameSession';
import type { ReplayInputs } from '@soundwave/core/game/replay';
import { AGAIN_LEAD_IN, FINALE_SECONDS, PlayController, type PlayPhase } from '../game/PlayController';
import { addNoMissRun, noMissRecord } from '../game/noMiss';
import { addSpeedRun } from '../game/speedUp';
import type { Settings } from '../game/settings';
import { useInputMode } from '../input/inputMode';
import { focusStart } from '../input/menuNav';
import { menuPulse } from '../input/rumble';
import { backInput } from '../input/pads';
import { EscHint, Hint, useActions, useHints } from './actions';
import { Dialog } from './Dialog';
import { hudRefs, PlayHud } from './PlayHud';
import { ICON_STROKE } from './icons';
import { HitBanner, type HitNote, type StrikeNote } from './ShowdownHud';
import { ConnectionNote } from './Reconnect';
import { NoMissOut, type OutRun } from './NoMissOut';
import { keysOf } from '../input/bindings';
import { BOARD_INTERVAL_MS } from '@soundwave/core/net/protocol';
import { online } from '@soundwave/client/client';
import type { Avatars } from '../render/stage/Stage';
import type { RingSeat } from '../render/aurora/ring';
import { BOLT_MS, throwBolt } from './strikeBolt';

interface Props {
  title: string;
  cover?: Blob;
  /** Position in the set, from 1, and how many songs the set has. */
  position: number;
  total: number;
  buffer: AudioBuffer;
  chart: Chart;
  /** Song time to start at, in seconds (a chart test-played from the middle of the song). */
  startAt?: number;
  settings: Settings;
  /** The song is over: how it went, and the run as recorded (for its replay). */
  /** `speed`: how fast a Speed Up run had become. */
  onFinish(r: Results, inputs?: ReplayInputs, speed?: number): void;
  /** Leaves the song for the next one in the set (absent on the last song). */
  onSkip?(): void;
  /** Opens the settings over the pause menu; `settingsOpen` says they are showing. */
  onSettings(): void;
  settingsOpen: boolean;
  onQuit(): void;
  /** The band on stage dressed as the players on its parts. */
  avatars?: Avatars;
  /** Played as a No Miss run: the key its record is kept under (see game/noMiss). */
  noMiss?: string;
  /** Played as a Speed Up run: the key its top speed is kept under (see game/speedUp). */
  speedUp?: string;
  /**
   * Played with a party: the song starts at the party's moment `at` (performance.now ms), the
   * score goes out ten times a second, and the party's board stands beside the highway. Nobody
   * can restart or skip a song the others are playing.
   */
  together?: {
    at: number;
    board: React.ReactNode;
    onProgress(score: number, streak: number, stars: number): void;
    /** A Showdown: the overdrive button strikes the player above (with hits on), and hits land here. */
    showdown?: {
      songIndex: number;
      hits: boolean;
      me: string;
      /** How many go through after this song (1 in the final). */
      cut: number;
      final: boolean;
      /** The players on the stage's ring of podiums. */
      ring: RingSeat[];
    };
  };
}

/** How long the stage goes dark for before the end of a No Miss run is told, ms. Presses still meant for the song land in it. */
const OUT_DELAY = 650;

/** What the pause menu asks about before it throws the run away. */
type Ask = 'restart' | 'skip' | 'leave';

export function PlayScreen({
  title,
  cover,
  position,
  total,
  buffer,
  chart,
  startAt = 0,
  settings,
  onFinish,
  onSkip,
  onSettings,
  settingsOpen,
  onQuit,
  avatars,
  noMiss,
  speedUp,
  together,
}: Props) {
  const togetherRef = useRef(together);
  // The band is dressed once, as the song is set up.
  const avatarsRef = useRef(avatars);
  avatarsRef.current = avatars;
  togetherRef.current = together;
  // The song is set up with the settings it starts with; the ones that can change mid-song are
  // handed over as they change (see applySettings), so opening the settings never restarts it.
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [ask, setAsk] = useState<Ask | null>(null);
  // Something is open over the pause menu (the settings, or a question): Esc, Tab and the pause
  // button belong to it, not to the menu underneath.
  const covered = settingsOpen || ask !== null;
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const hwRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const pauseRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<PlayController | null>(null);
  const [phase, setPhase] = useState<PlayPhase>('countdown');
  /** The menu is open over a party's song, which plays on (see PlayController.pause). */
  const [menuOpen, setMenuOpen] = useState(false);
  const [count, setCount] = useState(3);
  const [run, setRun] = useState(0);
  /** A No Miss run that ended, once its screen is up. */
  const [out, setOut] = useState<OutRun | null>(null);
  /** The furthest No Miss run before this one, for the mark on the timeline. */
  const [best, setBest] = useState(() => (noMiss ? noMissRecord(noMiss).best : 0));
  /** How fast a Speed Up run plays now. */
  const [speed, setSpeed] = useState(1);
  const boltsRef = useRef<HTMLDivElement>(null);
  const [hit, setHit] = useState<HitNote | null>(null);
  const [fired, setFired] = useState<StrikeNote | null>(null);
  const [note, setNote] = useState<{ text: string; key: number } | null>(null);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
  const mode = useInputMode();
  const hints = useHints(settings);

  useEffect(() => {
    const ctrl = new PlayController(
      getEngine(),
      buffer,
      chart,
      settingsRef.current,
      hwRef.current!,
      hudRefs(hudRef.current!),
      stageRef.current!,
      undefined,
      { avatars: avatarsRef.current, ring: togetherRef.current?.showdown?.ring, noMiss: !!noMiss, speedUp: !!speedUp },
    );
    let prev: PlayPhase = 'countdown';
    // Discord shows the time left, or that the song is paused or over (src/app/discord.ts). The
    // countdown and the song count down alike; the time left is taken once the song plays again.
    let shown: PlayPhase | null = null;
    let shownCount = -1;
    ctrl.onMenu = (open) => {
      playSfx(open ? 'pause' : 'resume');
      menuPulse(open ? 'back' : 'select');
      setMenuOpen(open);
    };
    ctrl.onPhase = (p, n) => {
      if (p !== shown) {
        shown = p;
        showSong({ phase: p === 'countdown' ? 'playing' : p === 'out' ? 'paused' : p, left: ctrl.songLeft });
      }
      if (p === 'paused' && prev !== 'paused') {
        playSfx('pause');
        menuPulse('back');
      } else if (prev === 'paused' && p !== 'paused') {
        playSfx('resume');
        menuPulse('select');
      }
      // A party's song counts itself in out loud: everyone starts on the same beat.
      if (togetherRef.current) {
        if (p === 'countdown' && n !== undefined && n !== shownCount && n <= 3) playShowdownSfx('tick');
        else if (p === 'playing' && prev === 'countdown') playShowdownSfx('go');
      }
      if (n !== undefined) shownCount = n;
      prev = p;
      setPhase(p);
      if (n !== undefined) setCount(n);
    };
    // The song is over: the crowd claps and the stage fires off its finale for a few seconds
    // before the result comes up. Leaving in that time cancels it.
    let finishTimer = 0;
    ctrl.onFinish = (r, inputs) => {
      if (noMiss) addNoMissRun(noMiss, 1);
      const reached = speedUp ? ctrl.playbackRate : undefined;
      if (speedUp && reached) addSpeedRun(speedUp, reached);
      playSfx('finale');
      finishTimer = window.setTimeout(() => finishRef.current(r, inputs, reached), FINALE_SECONDS * 1000);
    };
    setSpeed(1);
    ctrl.onSpeed = (rate) => {
      setSpeed(rate);
      // The song is over sooner now.
      showSong({ phase: 'playing', left: ctrl.songLeft });
    };
    let outTimer = 0;
    ctrl.onOut = (at) => {
      if (!noMiss) return;
      const before = addNoMissRun(noMiss, at);
      outTimer = window.setTimeout(
        () => setOut({ at, best: before.best, tries: before.tries + 1, speed: speedUp ? ctrl.playbackRate : undefined }),
        OUT_DELAY,
      );
    };
    ctrlRef.current = ctrl;
    const party = togetherRef.current;
    void (party ? ctrl.startTogether(party.at) : ctrl.start(startAt, noMiss && run > 0 ? AGAIN_LEAD_IN : undefined));
    // The party sees this player's score as it goes, ten times a second.
    const progress = party
      ? window.setInterval(() => {
          const s = ctrl.session;
          togetherRef.current?.onProgress(Math.round(s.score), s.streak, s.progressStars);
        }, BOARD_INTERVAL_MS)
      : 0;
    const unShowdown = party?.showdown ? showdown(ctrl, party.showdown) : party ? cheers() : () => {};
    // A song that loses the window (a call, another app) pauses instead of running on unseen; a
    // party's song plays on with everyone, so it is left to run.
    const hidden = () => document.hidden && !party && ctrl.pause();
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      clearTimeout(finishTimer);
      clearTimeout(outTimer);
      clearInterval(progress);
      unShowdown();
      ctrl.dispose();
      ctrlRef.current = null;
      showSong(null);
    };
  }, [buffer, chart, startAt, run, noMiss, speedUp]);

  /**
   * Showdown: the overdrive button asks the server whom to strike when this player has someone to
   * aim at (the board says so); the answer spends the charge, or makes the press an overdrive after
   * all. Hits land on the controller as Fog and Drain together, with a warning first.
   */
  function showdown(ctrl: PlayController, sd: { songIndex: number; hits: boolean; me: string }) {
    let asking = false;
    let askTimer = 0;
    const timers = new Set<number>();
    if (sd.hits)
      ctrl.strike = (charge) => {
        if (asking) return true;
        if (!online.board()?.lines.find((l) => l.id === sd.me)?.aim) return false;
        asking = true;
        online.strike(sd.songIndex, charge);
        // No answer (the connection dropped the ask): the press is an overdrive after all, rather
        // than overdrive waiting for an answer that never comes for the rest of the song.
        askTimer = window.setTimeout(() => {
          if (!asking) return;
          asking = false;
          ctrl.overdriveNow();
        }, 1500);
        return true;
      };
    // The ring's podiums follow the board: up by place, down once out, red under a hit.
    const places = () => {
      const board = online.board();
      if (board?.songIndex !== sd.songIndex) return;
      const ranked = board.lines.filter((l) => !l.out).sort((a, b) => b.score - a.score);
      ctrl.setPlaces(board.lines.map((l) => ({ id: l.id, place: ranked.indexOf(l) + 1, out: !!l.out, hit: !!l.hit })));
    };
    places();
    /** Runs `f` at a time on the page's clock (performance.now), or now if that has passed. */
    const later = (at: number, f: () => void) => {
      const t = window.setTimeout(() => (timers.delete(t), f()), Math.max(0, at - performance.now()));
      timers.add(t);
    };
    const rowOf = (id: string) => document.querySelector(`.sd-board [data-id="${CSS.escape(id)}"]`);
    // The board shows only the players around you: a Strike from someone off it comes from its side.
    const bolt = (from: Element | null, to: Element | { x: number; y: number } | null, hit = to instanceof Element ? to : null) => {
      const layer = boltsRef.current;
      const start = from ?? document.querySelector('.sd-board');
      if (layer && start && to) throwBolt(layer, start, to, hit);
    };
    const unBoard = online.subscribeBoard(places);
    const unPlay = online.onPlayEvent((e) => {
      if (e.type === 'cheer') return setNote({ text: `${e.from} cheers you on`, key: performance.now() });
      if (e.songIndex !== sd.songIndex) return;
      if (e.type === 'strikeFired') {
        // Between two others the bolt crosses the board; the player's own Strikes and hits have theirs below.
        if (e.from !== sd.me && e.to !== sd.me) later(e.at - BOLT_MS, () => bolt(rowOf(e.from), rowOf(e.to)));
        return ctrl.showStrike(e.from, e.to, e.at);
      }
      if (e.type === 'struck') {
        // An answer after the wait ran out: the press was an overdrive by then, but a Strike that
        // landed still shows, so the player knows it hit.
        if (!asking) {
          if (e.target) {
            playShowdownSfx('strike');
            bolt(document.querySelector('.hud-od'), rowOf(e.target));
            setFired({ target: e.target, at: performance.now(), ms: e.ms ?? 5000 });
          }
          return;
        }
        asking = false;
        clearTimeout(askTimer);
        if (!e.target) return ctrl.overdriveNow();
        ctrl.spendCharge();
        playShowdownSfx('strike');
        bolt(document.querySelector('.hud-od'), rowOf(e.target));
        setFired({ target: e.target, at: performance.now(), ms: e.ms ?? 5000 });
        return;
      }
      ctrl.hit(e.at, e.ms);
      setHit({ from: e.from, at: e.at, ms: e.ms });
      // The warning now, the impact when it lands.
      playShowdownSfx('incoming');
      later(e.at, () => playShowdownSfx('impact'));
      const striker = online.snapshot().party?.members.find((m) => m.name === e.from)?.id;
      later(e.at - BOLT_MS, () => {
        const deck = hwRef.current?.getBoundingClientRect();
        // Down onto the player's own targets, and their place on the board shakes with it.
        if (deck) bolt(striker ? rowOf(striker) : null, { x: deck.left + deck.width / 2, y: deck.top + deck.height * 0.78 }, rowOf(sd.me));
      });
    });
    return () => {
      unBoard();
      unPlay();
      clearTimeout(askTimer);
      for (const t of timers) clearTimeout(t);
    };
  }

  /** Any other party: players watching can cheer the ones playing on. */
  function cheers() {
    return online.onPlayEvent((e) => {
      if (e.type === 'cheer') setNote({ text: `${e.from} cheers you on`, key: performance.now() });
    });
  }

  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(null), 2500);
    return () => clearTimeout(timer);
  }, [note]);

  useEffect(() => ctrlRef.current?.applySettings(settings), [settings]);
  const looks = JSON.stringify([avatars, together?.showdown?.ring]);
  useEffect(() => ctrlRef.current?.setLooks(avatarsRef.current, togetherRef.current?.showdown?.ring), [looks]);
  useEffect(() => {
    if (covered) {
      if (ctrlRef.current) ctrlRef.current.holdPause = true;
      return;
    }
    // Let go a moment later: the press that closed what was on top must not resume the song too.
    const timer = window.setTimeout(() => {
      if (ctrlRef.current) ctrlRef.current.holdPause = false;
    }, 150);
    return () => clearTimeout(timer);
  }, [covered, run]);
  useEffect(() => {
    if (ctrlRef.current) ctrlRef.current.frozen = settingsOpen;
    // Back from the settings, focus returns to the button that opened them.
    if (!settingsOpen && ctrlRef.current && pauseRef.current) {
      const from = pauseRef.current.querySelector<HTMLElement>('[data-opens="settings"]');
      if (from) from.focus({ preventScroll: true });
      else focusStart(pauseRef.current);
    }
  }, [settingsOpen]);

  // The highway is laid out differently for touch (square targets at the foot of the screen).
  useEffect(() => {
    ctrlRef.current?.relayout();
  }, [mode]);

  // A party's song never pauses: its menu opens over the song, which plays on underneath.
  const paused = phase === 'paused' || (menuOpen && phase !== 'finished');
  // The pause menu stays a moment after resuming, to fade out rather than vanish in one frame.
  const [pauseLeaving, setPauseLeaving] = useState(false);
  const wasPaused = useRef(paused);
  useEffect(() => {
    const was = wasPaused.current;
    wasPaused.current = paused;
    if (paused || !was) return setPauseLeaving(false);
    setPauseLeaving(true);
    const timer = window.setTimeout(() => setPauseLeaving(false), 200);
    return () => clearTimeout(timer);
  }, [paused]);
  // The pause menu takes focus as it opens, so the keyboard and a controller land on Resume, and
  // Tab stays inside it.
  useEffect(() => {
    if (!paused) return;
    focusStart();
    const box = pauseRef.current!;
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || coveredRef.current) return;
      const all = Array.from(box.querySelectorAll<HTMLElement>('button:not([disabled])'));
      const i = all.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      all[e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : i === all.length - 1 ? 0 : i + 1]?.focus();
    };
    window.addEventListener('keydown', trap, true);
    return () => window.removeEventListener('keydown', trap, true);
  }, [paused]);
  const again = () => {
    if (noMiss) setBest(noMissRecord(noMiss).best);
    setOut(null);
    setCount(AGAIN_LEAD_IN);
    setRun((r) => r + 1);
  };
  // No bar during a song: this keeps the menu actions of the screen underneath switched off. Only
  // the end of a No Miss run has keys of its own, for the buttons on it.
  useActions(
    out
      ? [
          { id: 'retry', label: 'Go again', icon: RotateCcw, ...keysOf('results.retry'), bar: false, run: again },
          { id: 'leave', label: 'Leave', icon: LogOut, kbd: 'Escape', sfx: 'back', bar: false, run: onQuit },
        ]
      : [],
  );

  const set = total > 1;
  const question = {
    restart: {
      title: 'Restart the song?',
      hint: 'This run and its score are thrown away, and the song starts from the top.',
      yes: 'Restart song',
    },
    skip: { title: 'Skip this song?', hint: 'It gets no score, and the next song in the set starts.', yes: 'Skip to next song' },
    leave: together
      ? {
          title: 'Leave this song?',
          hint: 'You get no score for it and go back to the party, which plays on. You can join the next song.',
          yes: 'Leave the song',
        }
      : set
        ? {
            title: 'Leave the set?',
            hint: 'The set ends here and this song gets no score. The songs you finished keep theirs.',
            yes: 'Leave the set',
          }
        : { title: 'Leave the song?', hint: 'This run and its score are thrown away.', yes: 'Leave the song' },
  }[ask ?? 'restart'];
  const confirm = () => {
    const what = ask;
    setAsk(null);
    if (what === 'restart') setRun((r) => r + 1);
    else if (what === 'skip') onSkip?.();
    else onQuit();
  };

  return (
    <div
      className={`play ${paused ? 'is-paused' : ''} ${settingsOpen ? 'under-settings' : ''} ${phase === 'out' ? 'is-out' : ''}`}
      data-lanes={chart.lanes}
      data-od-side={settings.touchOverdriveSide}
      data-nav-off={paused || out ? undefined : ''}
      inert={settingsOpen}
    >
      <div ref={stageRef} className="layer stage-host" />
      <StageBackdrop />
      <canvas ref={hwRef} className="layer highway" />
      <div ref={hudRef} className="hud">
        <PlayHud
          title={title}
          cover={cover}
          position={position}
          total={total}
          chart={chart}
          settings={settings}
          onPause={() => ctrlRef.current?.pause()}
          showdown={together?.showdown && { ...together.showdown, fired }}
          noMiss={noMiss ? { best } : undefined}
          speed={speedUp ? speed : undefined}
        />
      </div>
      {together?.board}
      {together && <ConnectionNote />}
      <div className="strike-layer" ref={boltsRef} aria-hidden />
      {hit && <HitBanner hit={hit} onOver={() => setHit(null)} />}
      {together?.showdown && phase === 'countdown' && (
        <div className="sd-round" aria-live="polite">
          <span className="sd-round-title">{together.showdown.final ? 'Final' : `Round ${together.showdown.songIndex + 1}`}</span>
          <span className="sd-round-sub">{together.showdown.final ? 'The best one wins' : `Top ${together.showdown.cut} go through`}</span>
        </div>
      )}
      {note && (
        <p className="showdown-note" key={note.key} role="status">
          {note.text}
        </p>
      )}
      {phase === 'countdown' && count > 0 && (
        <div className="countdown" key={count}>
          {count}
        </div>
      )}
      {out && phase === 'out' && (
        <NoMissOut run={out} song={title} hints={hints} onAgain={again} onSkip={onSkip} onLeave={onQuit} set={total > 1} />
      )}
      {/* wasPaused: the render that resumes keeps it too, before the effect above has run. */}
      {(paused || pauseLeaving || wasPaused.current) && (
        <div className={`overlay card ${paused ? '' : 'leaving'}`} data-modal={paused ? '' : undefined} inert={!paused} ref={pauseRef}>
          <div className="dialog pause-card" role="dialog" aria-modal="true" aria-label="Paused">
            <h2 className="display pause-title">{together ? 'Playing on' : 'Paused'}</h2>
            <p className="pause-song">
              {title}
              {total > 1 && `, song ${position} of ${total}`}.{' '}
              {together
                ? 'The song plays on underneath, for you as for the rest of the party.'
                : 'The highway rewinds a little when you resume.'}
            </p>
            <button type="button" className="btn big primary" data-sfx="none" data-autofocus onClick={() => void ctrlRef.current?.resume()}>
              <Play strokeWidth={ICON_STROKE} aria-hidden />
              {together ? 'Back to the song' : 'Resume'}
              <Hint kbd="Escape" pad={backInput(hints.style)} {...hints} />
            </button>
            {/* The party plays on: a song is not restarted for one player. */}
            {!together && (
              <button type="button" className="btn wide" onClick={() => setAsk('restart')}>
                <RotateCcw strokeWidth={ICON_STROKE} aria-hidden />
                Restart song
              </button>
            )}
            <button type="button" className="btn wide" data-opens="settings" onClick={onSettings}>
              <SettingsIcon strokeWidth={ICON_STROKE} aria-hidden />
              Settings
            </button>
            {onSkip && (
              <button type="button" className="btn wide" onClick={() => setAsk('skip')}>
                <SkipForward strokeWidth={ICON_STROKE} aria-hidden />
                Skip to next song
              </button>
            )}
            <button type="button" className="btn wide" data-sfx="back" onClick={() => setAsk('leave')}>
              <LogOut strokeWidth={ICON_STROKE} aria-hidden />
              {total > 1 && !together ? 'Leave the set' : 'Leave the song'}
            </button>
          </div>
        </div>
      )}
      {paused && ask && (
        <Dialog title={question.title} variant="card" closeLabel="Go back" onClose={() => setAsk(null)}>
          {(close) => (
            <div className="pause-card">
              <h2 className="display">{question.title}</h2>
              <p className="hint">{question.hint}</p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={close}>
                Go back
                <EscHint />
              </button>
              <button type="button" className="btn wide" data-sfx={ask === 'leave' ? 'back' : undefined} onClick={confirm}>
                {question.yes}
              </button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
