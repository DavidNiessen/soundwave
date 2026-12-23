import type { GraphicsSettings } from '../../game/graphics';
import type { VenueId } from '../venues/catalog';
import type { StageCast } from './Stage';
import { StageView } from './StageView';

/**
 * The stage a song is played on, built ahead of it.
 *
 * Building a stage takes a second or more, and every song needs one that differs from the last only
 * in who is picked out and how the band is dressed. So one is built while the player is still in the
 * menus, waits there without drawing, and goes from song to song: a song takes it (`takeSongStage`)
 * and gives it back when it ends (`keepSongStage`). Only other graphics or another venue need a new
 * one.
 */
let kept: { key: string; stage: StageView } | null = null;
/** Where it waits: out of sight, but as large as the screen, so it is built at the size it is used at. */
let room: HTMLElement | null = null;

const keyOf = (g: GraphicsSettings, venue: VenueId) => JSON.stringify([g, venue]);

function waitingRoom(): HTMLElement {
  if (!room) {
    room = document.createElement('div');
    room.setAttribute('aria-hidden', 'true');
    room.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;contain:strict';
  }
  if (!room.isConnected) document.body.append(room);
  return room;
}

/** Phones and small tablets have no memory to spare for a second stage: theirs is built with the song. */
function roomToSpare(): boolean {
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  return !(memory !== undefined && memory < 4) && !window.matchMedia('(pointer: coarse)').matches;
}

function keep(key: string, stage: StageView) {
  const mine = { key, stage };
  if (kept && kept.stage !== stage) kept.stage.dispose();
  kept = mine;
  stage.setRate('parked');
  stage.ready.catch(() => {
    if (kept !== mine) return;
    kept = null;
    stage.dispose();
  });
}

/** Builds the stage for the next song, unless it is there already. */
export function warmSongStage(g: GraphicsSettings, venue: VenueId) {
  if (typeof document === 'undefined' || !roomToSpare()) return;
  const key = keyOf(g, venue);
  if (kept?.key === key) return;
  keep(key, new StageView(waitingRoom(), g, { mode: 'play', venue }));
}

/** The stage for a song, shown in `host`: the one kept when it fits, else a new one. */
export function takeSongStage(host: HTMLElement, g: GraphicsSettings, venue: VenueId, cast: StageCast): StageView {
  if (kept?.key === keyOf(g, venue)) {
    const { stage } = kept;
    kept = null;
    stage.recast(cast);
    stage.attach(host);
    stage.setRate('full');
    return stage;
  }
  return new StageView(host, g, { mode: 'play', venue, ...cast });
}

/** Whether a song with these settings finds its stage waiting (it need not wait for the highway then). */
export const songStageWaits = (g: GraphicsSettings, venue: VenueId) => kept?.key === keyOf(g, venue);

/** Takes a song's stage back for the next one. */
export function keepSongStage(stage: StageView, g: GraphicsSettings, venue: VenueId) {
  if (typeof document === 'undefined' || !roomToSpare()) return stage.dispose();
  stage.capture(null);
  stage.attach(waitingRoom());
  keep(keyOf(g, venue), stage);
}
