import {
  Box,
  Check,
  CheckSquare,
  CircleCheck,
  Copy,
  Dices,
  Ellipsis,
  Film,
  Image as ImageIcon,
  Paintbrush,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { keysOf } from '../input/bindings';
import {
  BUILT_IN,
  copyStage,
  findStage,
  isBuiltIn,
  randomColors,
  RANGES,
  stageMedia,
  SKIES,
  SWATCHES,
  TEMPLATE_INFO,
  type BackdropKind,
  type StageColors,
  type StageDef,
  type StageSettings,
} from '../game/stages';
import type { Settings } from '../game/settings';
import { menuPulse } from '../input/rumble';
import { boostMenuStage } from '../render/aurora/menuStage';
import { setPreviewStage } from '../render/stage/showStage';
import { VenuePicture } from './VenuePicture';
import { deleteMedia, getMedia, mediaIds, mediaUrl, putMedia } from '../storage/stageMedia';
import { backInput, confirmInput } from '../input/pads';
import { EscHint, Hint, useHints, type Action } from './actions';
import { Dialog } from './Dialog';
import { ColorPicker } from './ColorPicker';
import { ICON_STROKE } from './icons';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { isTextField } from '../input/inputMode';
import { ON_OFF, type Row } from './SettingsScreen';
import { Seg } from './Seg';
import { FitTitle } from './FitTitle';

interface Options {
  stages: StageSettings;
  /** The player's settings, for the button glyphs. */
  settings: Settings;
  /** Whether the browser is on screen (the main menu's Stage tab): only then does it show its stages. */
  on: boolean;
  onChange(next: StageSettings): void;
}

/** The show's own colours, for the cards of stages without colours of their own. */
const SHOW_COLORS: StageColors = { key: '#ff66c2', accent: '#6be6ff', wash: '#4d33ff' };
const BACKDROP_LABEL: Record<BackdropKind, string> = { venue: '3D stage', video: 'Video', image: 'Picture', gradient: 'Colour' };
const SHOW_OPTIONS = [
  { value: 'chill', label: 'Chill', help: 'Slow, soft light changes. Easy on the eyes.' },
  { value: 'normal', label: 'Normal', help: 'The show follows the music as it was made to.' },
  { value: 'festival', label: 'Festival', help: 'Everything goes, even in quiet parts.' },
];
const TURNS = [
  { value: '0', label: 'Upright' },
  { value: '1', label: '90° right' },
  { value: '2', label: 'Upside down' },
  { value: '3', label: '90° left' },
];
/** The ways to start a new stage: what is behind the highway. */
const STARTS: { kind: BackdropKind; label: string; help: string; icon: LucideIcon }[] = [
  { kind: 'venue', label: '3D stage', help: 'The live stage with lights, band and crowd.', icon: Box },
  { kind: 'video', label: 'My video', help: 'A video of yours, on a loop.', icon: Film },
  { kind: 'image', label: 'My picture', help: 'A picture of yours.', icon: ImageIcon },
  { kind: 'gradient', label: 'Colour', help: 'A calm gradient. The lightest to draw.', icon: Palette },
];
/** How long Test the drop runs the show at full tilt, seconds. */
const DROP_SECONDS = 5;
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** The stage behind follows the card in focus once it has stayed there this long, ms. */
const PREVIEW_SETTLE_MS = 70;
/** An edit reaches the settings (and the disk) once changes have paused this long, ms. */
const COMMIT_MS = 350;
/** Edits closer together than this are undone as one (a slider dragged along). */
const UNDO_JOIN_MS = 700;

type History = { def: StageDef; at: number }[];

/** Keeps a stage as it was before a change, for Undo; changes in quick succession are one. */
function remember(history: History, before: StageDef) {
  const now = performance.now();
  const last = history[history.length - 1];
  if (!last || last.def.id !== before.id || now - last.at > UNDO_JOIN_MS) history.push({ def: before, at: now });
  else last.at = now;
}

/** Lets go of kept videos and pictures that no stage uses any more. */
async function tidyMedia(stages: StageSettings) {
  const used = new Set(stages.mine.flatMap(stageMedia));
  for (const id of await mediaIds().catch(() => [] as string[])) if (!used.has(id)) await deleteMedia(id).catch(() => {});
}

/** Asks for a video or picture file and keeps it; resolves to its id and name, or null when none was picked. */
function pickMedia(kind: 'video' | 'image'): Promise<{ id: string; name: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = kind === 'video' ? 'video/*' : 'image/*';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      putMedia(file).then(
        (id) => resolve({ id, name: file.name.replace(/\.[^.]+$/, '') }),
        () => resolve(null),
      );
    };
    input.oncancel = () => resolve(null);
    input.click();
  });
}

/** Where the stage's drawers open: over the whole game, as every other sheet does. */
const drawerHost = (): Element => document.querySelector('.app') ?? document.body;

/** A kept file's name, once it is read. */
function useMediaName(id: string | null): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setName(null);
    if (id) void getMedia(id).then((m) => live && setName(m ? m.name : 'File not found'));
    return () => {
      live = false;
    };
  }, [id]);
  return name;
}

/**
 * The stage browser, the main menu's Stage tab. The player's own stages come first, then a few
 * templates (the rest are a press away in the list of all templates), picked from cards while the
 * real stage behind the menu shows the one in focus. A new stage starts from what is behind the
 * highway (the 3D stage, a video, a picture or a colour) and opens in the editor beside the stage,
 * which shows every change at once. Changes are kept as they are made; Undo takes them back.
 *
 * Returns the tab's content and its actions, which the main menu puts in its action bar.
 */
export function useStageBrowser({ stages, settings, on, onChange }: Options): {
  view: ReactNode;
  actions: Action[];
  editing: boolean;
  /** Opens the choice of what a new stage starts from. */
  add(): void;
} {
  const hints = useHints(settings);
  /** The card in focus (its stage shows behind the menu), and the stage open in the editor. */
  const [focusId, setFocusId] = useState(stages.active);
  const [editId, setEditId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'new' | null>(null);
  /** Picking the 3D stage a new one starts from, beside the live stage. */
  const [starting, setStarting] = useState(false);
  /** Which stages the cards show; the player's own, unless the one in use is a template. */
  const [kind, setKind] = useState<'mine' | 'templates'>(isBuiltIn(stages.active) ? 'templates' : 'mine');
  const frame = useStageFrame();
  const [activeRow, setActiveRow] = useState<string | null>(null);
  const history = useRef<History>([]);
  /**
   * The stage being edited as it is right now. A change shows at once (on the stage and in the
   * editor); it reaches the settings, and with them the disk, once the changes pause, so dragging a
   * colour or a slider does not save every setting there is on every frame.
   */
  const [draft, setDraft] = useState<StageDef | null>(null);
  const draftRef = useRef<StageDef | null>(null);
  const commitTimer = useRef(0);
  const editing = on && editId ? ((draft?.id === editId ? draft : null) ?? stages.mine.find((d) => d.id === editId) ?? null) : null;
  const focused = findStage(stages, focusId);
  const shown = editing ?? focused;

  // The real stage shows the stage in focus or being edited; leaving the tab puts the one in use back.
  const preview = on ? JSON.stringify(shown) : '';
  // Sweeping across the cards does not switch the stage for every card passed (each switch can start
  // a video): it follows once the pointer or focus settles. Edits show at once.
  const instant = !!editing;
  useEffect(() => {
    const show = () => setPreviewStage(preview ? (JSON.parse(preview) as StageDef) : null);
    if (instant || !preview) return show();
    const t = setTimeout(show, PREVIEW_SETTLE_MS);
    return () => clearTimeout(t);
  }, [preview, instant]);
  useEffect(() => () => setPreviewStage(null), []);
  const latest = useRef(stages);
  latest.current = stages;
  // Leaving the tab closes the editor.
  useEffect(() => {
    if (on) return;
    flushRef.current();
    setEditId(null);
    setDialog(null);
    setStarting(false);
    setFocusId(latest.current.active);
  }, [on]);

  const equip = (id: string) => onChange({ ...flush(), active: id });
  /** Hands the edited stage to the settings now; gives the settings as they then are. */
  const flush = (): StageSettings => {
    clearTimeout(commitTimer.current);
    const d = draftRef.current;
    if (!d) return latest.current;
    draftRef.current = null;
    const next = { ...latest.current, mine: latest.current.mine.map((x) => (x.id === d.id ? d : x)) };
    latest.current = next;
    onChange(next);
    setDraft(null);
    return next;
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => void flushRef.current(), []);
  const save = (def: StageDef) => {
    const before = draftRef.current?.id === def.id ? draftRef.current : latest.current.mine.find((d) => d.id === def.id);
    if (before) remember(history.current, before);
    draftRef.current = def;
    setDraft(def);
    clearTimeout(commitTimer.current);
    commitTimer.current = window.setTimeout(() => flushRef.current(), COMMIT_MS);
  };
  const undo = () => {
    const s = flush();
    const last = history.current.pop();
    if (last) onChange({ ...s, mine: s.mine.map((d) => (d.id === last.def.id ? last.def : d)) });
  };
  /** A copy of `from` (changed by `patch`) as a new stage of the player's, in use and open in the editor. */
  const create = (from: StageDef, patch: Partial<StageDef> = {}) => {
    const s = flush();
    const def = { ...copyStage(s, from), ...patch };
    onChange({ active: def.id, mine: [...s.mine, def] });
    setFocusId(def.id);
    setEditId(def.id);
    setStarting(false);
    history.current = [];
  };
  /** A new stage, from what is to be behind the highway. */
  const start = async (kind: BackdropKind) => {
    setDialog(null);
    // A new 3D stage starts from one of the 3D stages, picked in the panel beside the stage.
    if (kind === 'venue') {
      setFocusId(BUILT_IN[0].id);
      return setStarting(true);
    }
    if (kind === 'gradient') {
      const c = randomColors();
      return create(BUILT_IN[0], { name: 'My colour', backdrop: { kind, from: c.wash, to: c.key } });
    }
    const file = await pickMedia(kind);
    if (file) create(BUILT_IN[0], { name: file.name.slice(0, 32) || 'My stage', backdrop: { kind, media: file.id } });
  };
  const customize = (def: StageDef) => {
    if (isBuiltIn(def.id)) return create(def);
    equip(def.id);
    setEditId(def.id);
    history.current = [];
  };
  const close = () => {
    const s = flush();
    setEditId(null);
    history.current = [];
    void tidyMedia(s);
  };
  /** Deletes stages of the player's own (the one in use gives way to Festival). */
  const remove = (ids: string[]) => {
    // An edit still on its way to the settings (of this stage or another) is kept first.
    const s = flush();
    const gone = new Set(ids);
    const next = { active: gone.has(s.active) ? 'festival' : s.active, mine: s.mine.filter((d) => !gone.has(d.id)) };
    latest.current = next;
    onChange(next);
    setEditId(null);
    setFocusId(next.active);
    setSelected(new Set());
    history.current = [];
    void tidyMedia(next);
  };
  /** Copies of stages of the player's own, each after the last of them. */
  const duplicate = (defs: StageDef[]) => {
    const s = flush();
    const copies: StageDef[] = [];
    for (const d of defs) copies.push(copyStage({ ...s, mine: [...s.mine, ...copies] }, d));
    const next = { ...s, mine: [...s.mine, ...copies] };
    latest.current = next;
    onChange(next);
    setSelected(new Set());
    if (copies.length) setFocusId(copies[copies.length - 1].id);
  };

  /** Stages of the player's own picked for the menu, which acts on several at once (like the library's songs). */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  /** The open stage menu: the stages it is for and where it opens; and stages waiting on a Delete to be confirmed. */
  const [menu, setMenu] = useState<{ ids: string[]; at: { x: number; y: number } | null } | null>(null);
  const [deleting, setDeleting] = useState<string[] | null>(null);
  // Stages that are gone leave the selection too; leaving the tab clears it.
  useEffect(() => {
    setSelected((was) => {
      const kept = [...was].filter((id) => on && stages.mine.some((d) => d.id === id));
      return kept.length === was.size ? was : new Set(kept);
    });
  }, [stages.mine, on]);
  /** Selects or deselects one of the player's stages (Ctrl-click, or Select). Templates cannot be selected. */
  const pick = (id: string) => {
    if (isBuiltIn(id)) return;
    setSelected((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    setAnchor(id);
  };
  /** Selects every stage of the player's from the last one picked to this one (Shift-click). */
  const pickRange = (id: string) => {
    const list = stages.mine.map((d) => d.id);
    const from = list.indexOf(anchor ?? id);
    const to = list.indexOf(id);
    if (from < 0 || to < 0) return pick(id);
    const [a, b] = from < to ? [from, to] : [to, from];
    setSelected((was) => new Set([...was, ...list.slice(a, b + 1)]));
  };
  /**
   * Opens the stage menu: for the selection when there is one (and the stage pressed is in it), else
   * for that stage alone. Without a pointer it opens as a card in the middle of the screen.
   */
  const openMenu = (def: StageDef = shown, at?: { x: number; y: number }) => {
    let ids: string[];
    if (selected.size && selected.has(def.id)) ids = stages.mine.filter((d) => selected.has(d.id)).map((d) => d.id);
    else {
      ids = [def.id];
      if (selected.size) setSelected(new Set());
    }
    setMenu({ ids, at: at ?? null });
  };
  const askDelete = (ids: string[]) => {
    const mine = ids.filter((id) => !isBuiltIn(id));
    if (mine.length) setDeleting(mine);
  };
  // Test the drop: the stage plays one for a few seconds, and the button says so meanwhile. Only a
  // 3D stage has a show to drop.
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    if (!dropping) return;
    const t = setTimeout(() => setDropping(false), DROP_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [dropping]);
  const drop = () => {
    if (dropping) return;
    boostMenuStage(DROP_SECONDS);
    menuPulse('launch');
    setDropping(true);
  };
  const dropAction = (def: StageDef): Action[] =>
    def.backdrop.kind === 'venue'
      ? [
          {
            id: 'drop',
            label: dropping ? 'Dropping…' : 'Test the drop',
            icon: Sparkles,
            ...keysOf('stages.drop'),
            disabled: dropping,
            sfx: 'none',
            run: drop,
          },
        ]
      : [];

  /** The stage editor drawer's own actions (its Done is the drawer's close). */
  const editorActions: Action[] = !editing
    ? []
    : [
        ...(editing.backdrop.kind === 'venue'
          ? [
              {
                id: 'random',
                label: 'Random colours',
                icon: Dices,
                ...keysOf('stages.random'),
                run: () => save({ ...editing, colors: randomColors() }),
              },
            ]
          : []),
        ...dropAction(editing),
        { id: 'undo', label: 'Undo', icon: Undo2, ...keysOf('stages.undo'), bar: false, run: undo },
      ];
  const selecting = selected.size > 0;
  const browsing = on && !dialog && !editing && !starting && !menu && !deleting;
  // The keyboard's menu key and Shift+F10 open the menu too; Ctrl+A selects every stage of the player's.
  useEffect(() => {
    if (!browsing) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTextField(e.target)) return;
      if (e.code === 'ContextMenu' || (e.code === 'F10' && e.shiftKey)) {
        e.preventDefault();
        openMenu();
      } else if (e.code === 'KeyA' && (e.ctrlKey || e.metaKey) && !e.altKey) {
        e.preventDefault();
        setSelected(new Set(stages.mine.map((d) => d.id)));
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const own = !isBuiltIn(shown.id);
  const actions: Action[] = !browsing
    ? []
    : [
        ...(selecting
          ? [{ id: 'clear', label: 'Clear selection', icon: X, kbd: 'Escape', sfx: 'back' as const, run: () => setSelected(new Set()) }]
          : []),
        { id: 'new-stage', label: 'New stage', icon: Plus, ...keysOf('stages.new'), bar: false, run: () => setDialog('new') },
        {
          id: 'edit',
          label: isBuiltIn(shown.id) ? 'Copy and customize' : 'Customize',
          icon: Paintbrush,
          ...keysOf('stages.edit'),
          run: () => customize(shown),
        },
        ...dropAction(shown),
        {
          id: 'options',
          label: selecting ? `Options for ${selected.size}` : 'Options',
          icon: Ellipsis,
          ...keysOf('lists.options'),
          run: () => openMenu(),
        },
        {
          id: 'select',
          label: selected.has(shown.id) ? 'Deselect' : 'Select',
          icon: CheckSquare,
          ...keysOf('lists.select'),
          disabled: !own,
          run: () => pick(shown.id),
        },
        {
          id: 'delete',
          label: selecting ? `Delete ${selected.size}` : 'Delete',
          icon: Trash2,
          ...keysOf('lists.delete'),
          bar: false,
          disabled: !selecting && !own,
          run: () => askDelete(selecting ? [...selected] : [shown.id]),
        },
      ];

  const card = (d: StageDef) => (
    <StageCard
      key={d.id}
      def={d}
      active={d.id === stages.active}
      focused={d.id === shown.id}
      selected={selected.has(d.id)}
      onFocus={() => setFocusId(d.id)}
      onPick={(e) => {
        // The stage behind the menu follows the card in focus, and a tap does not always move focus
        // (Safari on iPhone and iPad never focuses a tapped button): the card pressed is shown.
        setFocusId(d.id);
        // Ctrl (Cmd on a Mac) picks one stage more or less, Shift a run of them.
        if (e.ctrlKey || e.metaKey) return pick(d.id);
        if (e.shiftKey && !isBuiltIn(d.id)) return pickRange(d.id);
        if (selecting) setSelected(new Set());
        setAnchor(d.id);
        if (d.id === stages.active && !isBuiltIn(d.id)) customize(d);
        else equip(d.id);
      }}
      onMenu={(at) => {
        setFocusId(d.id);
        openMenu(d, at);
      }}
    />
  );
  /** What the stage menu offers: for one stage, or for every one selected. */
  const menuItems = (ids: string[]): MenuItem[] => {
    const defs = ids.map((id) => findStage(stages, id)).filter((d) => ids.includes(d.id));
    if (defs.length > 1)
      return [
        { id: 'duplicate', label: `Duplicate ${defs.length} stages`, icon: Copy, run: () => duplicate(defs) },
        { id: 'delete', label: `Delete ${defs.length} stages…`, icon: Trash2, danger: true, stays: true, run: () => askDelete(ids) },
      ];
    const d = defs[0];
    if (!d) return [];
    const inUse = d.id === stages.active;
    const mine = !isBuiltIn(d.id);
    return [
      { id: 'use', label: inUse ? 'In use' : 'Use this stage', icon: CircleCheck, disabled: inUse, run: () => equip(d.id) },
      { id: 'edit', label: mine ? 'Customize' : 'Copy and customize', icon: Paintbrush, run: () => customize(d) },
      ...(mine
        ? [
            { id: 'duplicate', label: 'Duplicate', icon: Copy, run: () => duplicate([d]) },
            {
              id: 'select',
              label: selected.has(d.id) ? 'Deselect' : 'Select',
              icon: CheckSquare,
              run: () => pick(d.id),
            },
            { id: 'delete', label: 'Delete…', icon: Trash2, danger: true, stays: true, run: () => askDelete([d.id]) },
          ]
        : []),
    ];
  };
  const menuTitle = (ids: string[]) => (ids.length > 1 ? `${ids.length} stages selected` : findStage(stages, ids[0]).name);
  const deletingNames = (deleting ?? []).map((id) => findStage(stages, id)).filter((d) => deleting?.includes(d.id));
  const view = (
    <div className={`stages ${editing ? 'is-editing' : ''}`}>
      <h2 className="sr-only">Pick a stage</h2>
      {editing ? (
        <Editor
          def={editing}
          actions={editorActions}
          onClose={close}
          hints={hints}
          activeRow={activeRow}
          setActiveRow={setActiveRow}
          onSave={save}
          canUndo={history.current.length > 0}
          onDelete={() => remove([editing.id])}
        />
      ) : starting ? (
        <TemplatePanel
          shown={shown.id}
          onFocus={setFocusId}
          hints={hints}
          onUse={(id) => create(findStage(stages, id))}
          onClose={() => {
            setStarting(false);
            setFocusId(latest.current.active);
          }}
        />
      ) : (
        <div className="panes">
          {/* The live stage itself stands in this frame (the page's stage layer is laid under it). */}
          <section className="stage-frame" ref={frame} aria-label="Highlighted stage">
            <div className="stage-frame-text">
              <div className="grow">
                <FitTitle as="h3" className="stage-frame-name" title={shown.name} />
                <p>{shown.id === stages.active ? 'In use' : stageInfo(shown)}</p>
              </div>
              <button type="button" className="btn big white" data-action="edit" data-nav-skip onClick={() => customize(shown)}>
                Customize
                <Hint {...keysOf('stages.edit')} {...hints} />
              </button>
              {shown.id !== stages.active && (
                <button type="button" className="btn big primary" data-nav-skip onClick={() => equip(shown.id)}>
                  Use this stage
                  <Hint kbd="Enter" pad={confirmInput(hints.style)} {...hints} />
                </button>
              )}
            </div>
          </section>
          <section className="stage-side" aria-label="Pick a stage">
            <div className="switch-row" role="group" aria-label="Which stages" data-nav-group="stage-kind">
              {(['mine', 'templates'] as const).map((k) => (
                <button key={k} type="button" className="switch-opt" aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {k === 'mine' ? 'Your stages' : 'Templates'}
                </button>
              ))}
            </div>
            <div
              className="stage-grid"
              role="listbox"
              aria-label={kind === 'mine' ? 'Your stages' : 'Templates'}
              data-nav-group="stage-cards"
            >
              {(kind === 'mine' ? stages.mine : BUILT_IN).map(card)}
              {kind === 'mine' && (
                <button
                  type="button"
                  className="dashed-card"
                  data-action="new-stage"
                  data-autofocus={stages.mine.length ? undefined : ''}
                  onClick={() => setDialog('new')}
                >
                  <span className="dashed-title">New stage</span>
                  <Hint {...keysOf('stages.new')} {...hints} />
                </button>
              )}
            </div>
          </section>
        </div>
      )}
      {menu && !deleting && (
        <ContextMenu
          title={menuTitle(menu.ids)}
          label={`${menuTitle(menu.ids)} options`}
          at={menu.at}
          items={menuItems(menu.ids)}
          onClose={() => setMenu(null)}
        />
      )}
      {deleting && (
        <Dialog
          title={deleting.length > 1 ? `Delete ${deleting.length} stages` : `Delete ${deletingNames[0]?.name ?? 'stage'}`}
          variant="card"
          closeLabel="Keep"
          onClose={() => {
            setDeleting(null);
            setMenu(null);
          }}
        >
          {(keep) => (
            <div className="pause-card">
              <h2 className="display">{deleting.length > 1 ? `Delete ${deleting.length} stages?` : 'Delete this stage?'}</h2>
              <p className="hint">
                {deleting.length > 1 ? (
                  `These ${deleting.length} stages are`
                ) : (
                  <>
                    <b>{deletingNames[0]?.name}</b> is
                  </>
                )}{' '}
                deleted with the videos and pictures only {deleting.length > 1 ? 'they use' : 'it uses'}. This cannot be undone.
              </p>
              <button type="button" className="btn primary big" data-autofocus data-sfx="back" onClick={keep}>
                Keep
                <EscHint />
              </button>
              <button
                type="button"
                className="btn danger wide"
                onClick={() => {
                  remove(deleting);
                  setDeleting(null);
                  setMenu(null);
                }}
              >
                <Trash2 strokeWidth={ICON_STROKE} aria-hidden />
                {deleting.length > 1 ? `Delete ${deleting.length} stages` : 'Delete stage'}
              </button>
            </div>
          )}
        </Dialog>
      )}
      {dialog === 'new' &&
        createPortal(
          <Dialog
            title="New stage"
            variant="page"
            hints={hints}
            onClose={() => setDialog(null)}
            closeLabel="Back"
            actions={STARTS.map(({ kind, label, icon }, i) => ({
              id: `start-${kind}`,
              label,
              icon,
              kbd: `Digit${i + 1}`,
              bar: false,
              run: () => void start(kind),
            }))}
          >
            <h2 className="page-question">What goes behind the highway?</h2>
            <div className="start-cards" data-nav-group="starts">
              {STARTS.map(({ kind, label, help }, i) => (
                <button
                  key={kind}
                  type="button"
                  className={`start-card start-${kind} ${i === 0 ? 'first' : ''}`}
                  data-action={`start-${kind}`}
                  data-autofocus={i === 0 ? '' : undefined}
                  onClick={() => void start(kind)}
                >
                  <span className="start-picture" aria-hidden>
                    {kind === 'venue' && <VenuePicture venue={BUILT_IN[0].venueId} />}
                  </span>
                  <span className="start-name">
                    {label}
                    <Hint kbd={`Digit${i + 1}`} {...hints} />
                  </span>
                  <span className="start-about">{help}</span>
                </button>
              ))}
            </div>
            <p className="pick-note">You can change anything later.</p>
          </Dialog>,
          drawerHost(),
        )}
    </div>
  );
  // While a stage is edited or every template is shown, Esc steps back here, not out of the game.
  return { view, actions, editing: !!editing || (on && starting), add: () => setDialog('new') };
}

/** A stage at a glance: its colours and darkness for a 3D stage, else its picture, video or colour. */
function Swatch({ def }: { def: StageDef }) {
  const c = def.colors ?? SHOW_COLORS;
  const b = def.backdrop;
  const media = (b.kind === 'video' || b.kind === 'image') && b.media ? b.media : null;
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setThumb(null);
    if (media) void mediaUrl(media).then((u) => live && setThumb(u));
    return () => {
      live = false;
    };
  }, [media]);
  if (b.kind === 'venue')
    return (
      <span
        className="stage-swatch venue"
        aria-hidden
        style={{
          ['--key' as string]: c.key,
          ['--accent' as string]: c.accent,
          ['--wash' as string]: c.wash,
          ['--dark' as string]: 1 - Math.min(1, def.venue) * 0.75,
          ['--beams' as string]: Math.min(1, def.beams),
        }}
      >
        <VenuePicture venue={def.venueId} />
      </span>
    );
  return (
    <span
      className="stage-swatch media"
      aria-hidden
      style={b.kind === 'gradient' ? { background: `linear-gradient(160deg, ${b.from}, ${b.to})` } : undefined}
    >
      {b.kind === 'image' && thumb && <img src={thumb} alt="" />}
      {b.kind === 'video' && thumb && <video src={thumb} muted playsInline preload="metadata" />}
      {b.kind === 'video' && <Film className="media-icon" strokeWidth={ICON_STROKE} />}
      {(b.kind === 'video' || b.kind === 'image') && !b.media && <span className="stage-cycle">No file yet</span>}
    </span>
  );
}

/** What a stage is, in a few words: a template by its look, the player's own by what it is made of. */
const stageInfo = (def: StageDef) =>
  TEMPLATE_INFO[def.id] ??
  (def.backdrop.kind !== 'venue'
    ? { video: 'My video', image: 'My picture', gradient: 'Colour' }[def.backdrop.kind]
    : `3D stage${def.screens ? ', your video on its screens' : def.colors ? ', your colours' : ''}`);

/**
 * Lays the live stage behind the menus into a frame of the page for as long as the frame is on
 * screen: the stage's layer follows the frame's place (see `.stage-host` in the styles).
 */
function useStageFrame() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!el) return;
    const root = document.documentElement;
    const place = () => {
      // Read without the screen's slide, which moves the frame but not its place.
      let [x, y] = [0, 0];
      for (let n: HTMLElement | null = el; n; n = n.offsetParent as HTMLElement | null) {
        x += n.offsetLeft;
        y += n.offsetTop;
      }
      y -= el.closest('.home-body')?.scrollTop ?? 0;
      root.style.setProperty('--frame', `${y}px auto auto ${x}px`);
      root.style.setProperty('--frame-w', `${el.offsetWidth}px`);
      root.style.setProperty('--frame-h', `${el.offsetHeight}px`);
    };
    place();
    const size = new ResizeObserver(place);
    size.observe(el);
    size.observe(document.body);
    const body = el.closest('.home-body');
    body?.addEventListener('scroll', place, { passive: true });
    return () => {
      size.disconnect();
      body?.removeEventListener('scroll', place);
    };
  }, [el]);
  return setEl;
}

function StageCard({
  def,
  active,
  focused,
  selected,
  onFocus,
  onPick,
  onMenu,
}: {
  def: StageDef;
  active: boolean;
  focused: boolean;
  selected: boolean;
  onFocus(): void;
  onPick(e: ReactMouseEvent): void;
  /** Its menu, at the pointer (a right-click, or a long press on a touchscreen). */
  onMenu(at: { x: number; y: number }): void;
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      aria-label={selected ? `Selected. ${def.name}` : undefined}
      className={`stage-card ${active ? 'active' : ''} ${focused ? 'focused' : ''} ${selected ? 'selected' : ''}`}
      data-stage={def.id}
      data-autofocus={active ? '' : undefined}
      onFocus={onFocus}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onFocus()}
      onClick={onPick}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <span className="stage-art">
        <Swatch def={def} />
        {selected && (
          <span className="select-mark" aria-hidden>
            <Check strokeWidth={3} />
          </span>
        )}
      </span>
      <span className="stage-text">
        <span className="stage-title">{def.name}</span>
        <span className="stage-meta">{active ? 'In use' : stageInfo(def)}</span>
      </span>
    </button>
  );
}

interface EditorProps {
  def: StageDef;
  /** The drawer's actions for the bar, and what closing it does. */
  actions: Action[];
  onClose(): void;
  hints: ReturnType<typeof useHints>;
  activeRow: string | null;
  setActiveRow(id: string): void;
  onSave(def: StageDef): void;
  canUndo: boolean;
  onDelete(): void;
}

function Editor({ def, actions, onClose, hints, activeRow, setActiveRow, onSave, canUndo, onDelete }: EditorProps) {
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const picker = (label: string) => ({
    label,
    open: pickerFor === label,
    onToggle: () => setPickerFor((p) => (p === label ? null : label)),
    // Picking one of the ready colours (in any row) puts the open picker away.
    onPreset: () => setPickerFor(null),
  });
  const [more, setMore] = useState(false);
  const set = (patch: Partial<StageDef>) => onSave({ ...def, ...patch });
  const b = def.backdrop;
  const venue = b.kind === 'venue';
  const fileId = b.kind === 'video' || b.kind === 'image' ? b.media : null;
  const fileName = useMediaName(fileId);
  const screensName = useMediaName(def.screens);
  const onOff = (id: keyof StageDef, label: string, help: string, value: boolean): Row => ({
    kind: 'choice',
    id,
    label,
    help,
    value: value ? 'on' : 'off',
    options: ON_OFF,
    set: (v) => set({ [id]: v === 'on' }),
  });
  const slider = (id: 'brightness' | 'venue' | 'haze' | 'beams' | 'dim', label: string, help: string, format = pct): Row => ({
    kind: 'slider',
    id,
    label,
    help,
    value: def[id],
    ...RANGES[id],
    format,
    set: (v) => set({ [id]: v }),
  });
  const chooseFile = (kind: 'video' | 'image') => void pickMedia(kind).then((f) => f && set({ backdrop: { kind, media: f.id } }));
  const chooseScreens = () => void pickMedia('video').then((f) => f && set({ screens: f.id }));

  const backdropRows: Row[] = [
    {
      kind: 'choice',
      id: 'backdrop',
      label: 'Background',
      help: 'What is behind the highway: the 3D stage with its lights, or instead your own video, picture or colour.',
      value: b.kind,
      options: (Object.keys(BACKDROP_LABEL) as BackdropKind[]).map((k) => ({ value: k, label: BACKDROP_LABEL[k] })),
      set: (v) =>
        set({
          backdrop:
            v === 'gradient'
              ? { kind: 'gradient', from: '#1a0f4c', to: def.colors?.key ?? '#ff4d9d' }
              : v === 'video' || v === 'image'
                ? { kind: v, media: b.kind === v ? b.media : null }
                : { kind: 'venue' },
        }),
    },
  ];
  if (b.kind === 'video' || b.kind === 'image') {
    backdropRows.push({
      kind: 'action',
      id: 'file',
      label: b.kind === 'video' ? 'Video' : 'Picture',
      help:
        b.kind === 'video'
          ? 'Plays silently on a loop. A library backup keeps it with the stage.'
          : 'Fills the screen behind the highway. A library backup keeps it with the stage.',
      button: fileId ? 'Change' : 'Choose',
      run: () => chooseFile(b.kind as 'video' | 'image'),
      note: fileId ? (fileName ?? '…') : 'None yet',
    });
  }
  if (!venue) backdropRows.push(slider('dim', 'Darken', 'Darkens the background so the notes in front of it stay easy to read.'));

  const sections: { title: string; rows: Row[]; colors?: boolean; gradient?: boolean }[] = [
    {
      title: 'Name',
      rows: [
        {
          kind: 'text',
          id: 'name',
          label: 'Name',
          help: 'What the stage is called on its card.',
          value: def.name,
          set: (v) => set({ name: v.slice(0, 32) }),
        },
      ],
    },
    { title: 'Background', rows: backdropRows, gradient: b.kind === 'gradient' },
  ];
  if (venue) {
    sections.push(
      {
        title: 'Sky',
        rows: [
          {
            kind: 'choice',
            id: 'sky',
            label: 'Sky',
            help: SKIES.map((x) => `${x.label}: ${x.help}`).join(' '),
            value: def.sky,
            options: SKIES,
            set: (v) => set({ sky: v as StageDef['sky'] }),
          },
        ],
      },
      {
        title: 'Colours',
        colors: true,
        rows: [
          {
            kind: 'choice',
            id: 'colorMode',
            label: 'Colours',
            help: 'The show’s own colours change as the music moves on. Your own colour the lights and the arches.',
            value: def.colors ? 'own' : 'show',
            options: [
              { value: 'show', label: 'The show’s' },
              { value: 'own', label: 'My own' },
            ],
            set: (v) => set({ colors: v === 'own' ? (def.colors ?? randomColors()) : null }),
          },
        ],
      },
      {
        title: 'Show',
        rows: [
          {
            kind: 'choice',
            id: 'show',
            label: 'Show',
            help: 'How much the lights move with the music.',
            value: def.show,
            options: SHOW_OPTIONS,
            set: (v) => set({ show: v as StageDef['show'] }),
          },
        ],
      },
      {
        title: 'Light',
        rows: [
          slider(
            'venue',
            'Stage light',
            'How lit the stage, its screens and the sky are. All the way down is a black stage, with only the beams in the dark.',
            (v) => (v === 0 ? 'Black' : pct(v)),
          ),
          slider('brightness', 'Brightness', 'How bright the whole picture is.'),
          slider('haze', 'Haze', 'Fog in the air: more makes the beams stand out as rays.'),
          slider('beams', 'Beams', 'How strong the moving beams are.'),
        ],
      },
    );
    if (more)
      sections.push(
        {
          title: 'Screens',
          rows: [
            {
              kind: 'choice',
              id: 'screensMode',
              label: 'Screens show',
              help: 'Moonrise’s big round screen and the screens beside it: the show’s own pictures, or a video of yours.',
              value: def.screens ? 'video' : 'show',
              options: [
                { value: 'show', label: 'The show' },
                { value: 'video', label: 'My video' },
              ],
              set: (v) => (v === 'show' ? set({ screens: null }) : chooseScreens()),
            },
            ...(def.screens
              ? ([
                  {
                    kind: 'action',
                    id: 'screensFile',
                    label: 'Video',
                    help: 'Plays silently on a loop on the stage’s screens. A library backup keeps it with the stage.',
                    button: 'Change',
                    run: chooseScreens,
                    note: screensName ?? '…',
                  },
                  {
                    kind: 'choice',
                    id: 'screensTurn',
                    label: 'Turn the video',
                    help: 'Turns the video on the screens, for one that shows on its side or upside down.',
                    value: String(def.screensTurn),
                    options: TURNS,
                    set: (v) => set({ screensTurn: Number(v) }),
                  },
                  onOff('screensMirror', 'Mirror the video', 'Flips the video on the screens left to right.', def.screensMirror),
                ] satisfies Row[])
              : []),
          ],
        },
        {
          title: 'Effects',
          rows: [
            onOff(
              'flashes',
              'Flashes',
              'Hard flashes of light on the beat. Off, the lights still move with the music, only softly.',
              def.flashes,
            ),
            onOff('crowd', 'Crowd', 'The audience in front of the stage. Without it the stage is quicker to draw.', def.crowd),
            onOff('pyro', 'Fireworks and flames', 'Fireworks, flame jets and CO2 in songs (the menus never set them off).', def.pyro),
          ],
        },
      );
  }
  const help =
    sections.flatMap((sec) => sec.rows).find((r) => r.id === activeRow)?.help ??
    'Every change shows on the stage at once and is kept as you make it.';
  const tool = (id: string) => actions.find((a) => a.id === id);
  const headButton = (id: string, binding: string, disabled = false) => {
    const a = tool(id);
    return (
      a && (
        <button
          type="button"
          className="btn"
          data-action={id}
          data-nav-skip
          data-sfx={a.sfx}
          disabled={a.disabled || disabled}
          onClick={() => a.run()}
        >
          {a.label}
          <Hint {...keysOf(binding)} {...hints} />
        </button>
      )
    );
  };
  return createPortal(
    <Dialog
      title={def.name}
      variant="page"
      className="see-through stage-page"
      hints={hints}
      closeLabel="Done"
      onClose={onClose}
      actions={actions}
      headEnd={
        <>
          {headButton('drop', 'stages.drop')}
          {headButton('random', 'stages.random')}
          {headButton('undo', 'stages.undo', !canUndo)}
        </>
      }
    >
      {(closeEditor) => (
        <section className="pane light stage-edit" aria-label={`Customize ${def.name}`} data-nav-group="stage-editor">
          <div className="stage-edit-rows">
            {sections.map((sec) => (
              <div key={sec.title} className="stage-edit-part">
                {sec.rows.map((row) => (
                  <EditRow key={row.id} row={row} active={activeRow === row.id} onActive={() => setActiveRow(row.id)} />
                ))}
                {sec.gradient && b.kind === 'gradient' && (
                  <>
                    <ColorRow {...picker('Top')} value={b.from} onPick={(hex) => set({ backdrop: { ...b, from: hex } })} />
                    <ColorRow {...picker('Bottom')} value={b.to} onPick={(hex) => set({ backdrop: { ...b, to: hex } })} />
                  </>
                )}
                {sec.colors &&
                  def.colors &&
                  (['key', 'accent', 'wash'] as const).map((k) => (
                    <ColorRow
                      key={k}
                      {...picker({ key: 'Beams', accent: 'Second beams', wash: 'Stage' }[k])}
                      value={def.colors![k]}
                      onPick={(hex) => set({ colors: { ...def.colors!, [k]: hex } })}
                    />
                  ))}
              </div>
            ))}
            {!venue && b.kind !== 'gradient' && !fileId && <p className="pane-note">Until you choose a file the background stays dark.</p>}
            <div className="stage-edit-more">
              {venue && (
                <button type="button" className="btn" aria-expanded={more} onClick={() => setMore((m) => !m)}>
                  {more ? 'Fewer options' : 'More options'}
                </button>
              )}
              <DeleteButton onDelete={onDelete} />
            </div>
          </div>
          <p className="stage-help" aria-live="polite">
            {help}
          </p>
          {/* A stage is in use from the moment it is customized, and every change is kept: this only closes. */}
          <button type="button" className="btn big primary" data-sfx="back" onClick={closeEditor}>
            Use this stage
            <Hint kbd="Escape" pad={backInput(hints.style)} {...hints} />
          </button>
        </section>
      )}
    </Dialog>,
    drawerHost(),
  );
}

/** One setting of the stage, drawn for the white pane: a name over its choices, a slider, a switch or a file. */
function EditRow({ row, active, onActive }: { row: Row; active: boolean; onActive(): void }) {
  const common = {
    className: `edit-row edit-${row.kind} ${active ? 'active' : ''}`,
    onFocus: onActive,
    onPointerEnter: (e: ReactPointerEvent) => e.pointerType === 'mouse' && onActive(),
  };
  if (row.kind === 'text')
    return (
      <label {...common} className="field edit-row">
        {row.label}
        <input value={row.value} maxLength={32} spellCheck={false} onChange={(e) => row.set(e.target.value)} />
      </label>
    );
  if (row.kind === 'slider')
    return (
      <label {...common}>
        <span>{row.label}</span>
        <input
          type="range"
          min={row.min}
          max={row.max}
          step={row.step}
          value={row.value}
          aria-valuetext={row.format(row.value)}
          style={{ ['--p' as string]: (row.value - row.min) / (row.max - row.min) }}
          onChange={(e) => row.set(Number(e.target.value))}
        />
        <span className="edit-value">{row.format(row.value)}</span>
      </label>
    );
  if (row.kind === 'choice' && row.options === ON_OFF)
    return (
      <button
        type="button"
        {...common}
        className={`${common.className} flip`}
        role="switch"
        aria-checked={row.value === 'on'}
        onClick={() => row.set(row.value === 'on' ? 'off' : 'on')}
      >
        <span>{row.label}</span>
        <span className={`switch ${row.value === 'on' ? 'on' : ''}`} aria-hidden />
      </button>
    );
  if (row.kind === 'choice')
    return (
      <div {...common}>
        <h2 className="pane-label">{row.label}</h2>
        <Seg label={row.label} value={row.value} options={row.options} onPick={row.set} />
      </div>
    );
  if (row.kind === 'action')
    return (
      <div {...common}>
        <span className="edit-file">{row.note}</span>
        <button type="button" className="btn" onClick={row.run}>
          {row.button} {row.label.toLowerCase()}
        </button>
      </div>
    );
  return null;
}

/**
 * A colour of the stage: a press on one of the ready colours, or the picker (the rainbow dot) for
 * any colour at all, opening beneath the row.
 */
function ColorRow({
  label,
  value,
  open,
  onToggle,
  onPreset,
  onPick,
}: {
  label: string;
  value: string;
  open: boolean;
  onToggle(): void;
  /** A ready colour was picked: the picker closes. */
  onPreset(): void;
  onPick(hex: string): void;
}) {
  const own = !SWATCHES.some((hex) => hex.toLowerCase() === value.toLowerCase());
  return (
    <div className={`color-block ${open ? 'open' : ''}`}>
      <div className="color-row" role="group" aria-label={label}>
        <span className="set-label">{label}</span>
        <span className="color-swatches">
          {SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              className={`color-dot ${hex.toLowerCase() === value.toLowerCase() ? 'on' : ''}`}
              style={{ background: hex }}
              aria-label={hex}
              aria-pressed={hex.toLowerCase() === value.toLowerCase()}
              onClick={() => {
                onPick(hex);
                onPreset();
              }}
            />
          ))}
          <button
            type="button"
            className={`color-own ${own ? 'on' : ''} ${open ? 'open' : ''}`}
            style={own ? { ['--own' as string]: value } : undefined}
            aria-label={open ? `${label}: close the colour picker` : `${label}: pick any colour`}
            aria-expanded={open}
            title="Any colour"
            onClick={onToggle}
          >
            <span className="own-wheel" aria-hidden />
            {own && <span className="own-fill" aria-hidden />}
          </button>
        </span>
      </div>
      {open && <ColorPicker label={label} value={value} onChange={onPick} />}
    </div>
  );
}

/** Deleting a stage takes two presses: the first asks, the second (within a few seconds) deletes. */
function DeleteButton({ onDelete }: { onDelete(): void }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 4000);
    return () => clearTimeout(t);
  }, [asking]);
  return (
    <button
      type="button"
      className={`btn ${asking ? 'danger' : 'quiet-danger'}`}
      onClick={() => (asking ? onDelete() : setAsking(true))}
      onBlur={() => setAsking(false)}
    >
      <Trash2 strokeWidth={ICON_STROKE} aria-hidden /> {asking ? 'Press again to delete' : 'Delete'}
    </button>
  );
}

/**
 * The 3D stages a new one can start from, beside the live stage: pointing at one (or moving to it)
 * shows it there, pressing it makes a stage of the player's own from it.
 */
function TemplatePanel({
  shown,
  hints,
  onFocus,
  onUse,
  onClose,
}: {
  shown: string;
  hints: ReturnType<typeof useHints>;
  onFocus(id: string): void;
  onUse(id: string): void;
  onClose(): void;
}) {
  return createPortal(
    <Dialog title="Pick a 3D stage" variant="page" className="see-through stage-page" hints={hints} closeLabel="Back" onClose={onClose}>
      <section className="pane light stage-edit" aria-label="3D stages" data-nav-group="templates">
        <p className="pane-note">Point at a look to see it, press it to make it yours.</p>
        <ul className="template-list">
          {BUILT_IN.map((d, i) => (
            <li key={d.id} className={`template-row ${d.id === shown ? 'shown' : ''}`}>
              <button
                type="button"
                className="template-use"
                data-autofocus={i === 0 ? '' : undefined}
                onFocus={() => onFocus(d.id)}
                onPointerEnter={(e) => e.pointerType === 'mouse' && onFocus(d.id)}
                onClick={() => onUse(d.id)}
              >
                <Swatch def={d} />
                <span className="template-text">
                  <span className="stage-name">{d.name}</span>
                  <span className="stage-tags">{TEMPLATE_INFO[d.id]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </Dialog>,
    drawerHost(),
  );
}
