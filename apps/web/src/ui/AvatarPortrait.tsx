/**
 * The player's character on their own, in their look: a small 3D view of just that figure, drawn
 * on the page above the menus (not the stage behind them), playing their part on a loop. Used on
 * the Online tab, under the player's nametag.
 *
 * The figures' materials read the venue's shared uniforms (clock, beat, light). Where the stage
 * draws on the page too (no worker), those are the stage's own: they are set for the portrait just
 * before it draws, and put back right after.
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { PARTS, type Part } from '@soundwave/core/chart/types';
import type { Avatar, CharacterId } from '@soundwave/core/net/protocol';
import { shared } from '../render/aurora/shared';
import type { Figure } from '../render/players/figure';
import { Players, wornBy, type Player } from '../render/players/players';
import { keyOf } from '../render/players/roster';
import { facingOf, spotsOf } from '../render/players/spots';

/** A steady tempo for the loop, beats per second. */
const BPS = 2;

/** How long a colour takes to become the next, and a full turn, s. */
const FADE_S = 0.28;
const TURN_S = 0.9;
/** How much of the figure is seen when one of its places is looked at: so many times the sticker's half size, m. */
const CLOSE = 11;
const CLOSE_MIN = 0.62;

/** Looking at the places for stickers (WearScreen.tsx). */
export interface Closeup {
  /** The place marked and looked at. */
  spot: number;
  /** Turned this far by hand, radians: read on every frame. */
  turned: { current: number };
}

const still = () => document.documentElement.dataset.motion === 'reduced';

/**
 * The portrait where the part may change: the new band member walks on from the side their part is
 * on as the one before walks off. The one before stays until the new one is drawn, so the place is
 * never empty. `spin` turns the figure round once each time it goes up.
 */
export function AvatarStand({ part, avatar, spin = 0, closeup }: { part: Part; avatar: Avatar | null; spin?: number; closeup?: Closeup }) {
  const [on, setOn] = useState<{ part: Part; from: Part | null; dir: number; ready: boolean }>({ part, from: null, dir: 0, ready: false });
  /** The parts already drawn: turning back to the one just left finds it still there. */
  const drawn = useRef(new Set<Part>());
  if (on.part !== part) {
    const back = on.from === part && drawn.current.has(part);
    drawn.current = new Set([...drawn.current].filter((p) => p === on.part || (back && p === part)));
    setOn({ part, from: on.part, dir: Math.sign(PARTS.indexOf(part) - PARTS.indexOf(on.part)), ready: back });
  }
  useEffect(() => {
    if (!on.from || !on.ready) return;
    const t = window.setTimeout(() => setOn((o) => ({ ...o, from: null })), 320);
    return () => clearTimeout(t);
  }, [on]);
  return (
    <>
      {([on.from, on.part] as const).map(
        (p) =>
          p && (
            <div
              key={p}
              className={`avatar-stand ${p !== on.part ? (on.ready ? 'off' : '') : on.ready ? 'on' : 'waiting'}`}
              style={{ ['--dir' as string]: on.dir }}
            >
              <AvatarPortrait
                part={p}
                avatar={avatar}
                spin={spin}
                closeup={closeup}
                onReady={() => {
                  drawn.current.add(p);
                  setOn((o) => (o.part === p && !o.ready ? { ...o, ready: true } : o));
                }}
              />
            </div>
          ),
      )}
    </>
  );
}

interface PortraitProps {
  part: Part;
  avatar: Avatar | null;
  spin: number;
  closeup?: Closeup;
  onReady(): void;
}

function AvatarPortrait({ part, avatar, spin, closeup, onReady }: PortraitProps) {
  const near = useRef(closeup);
  near.current = closeup;
  const ready = useRef(onReady);
  ready.current = onReady;
  const turn = useRef({ count: spin, at: -Infinity });
  useEffect(() => {
    if (turn.current.count !== spin) turn.current = { count: spin, at: performance.now() };
  }, [spin]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef(avatar);
  look.current = avatar;
  const restyle = useRef<(a: Avatar | null) => void>(() => {});

  useEffect(() => {
    const el = canvas.current!;
    let raf = 0;
    const renderer = new THREE.WebGLRenderer({ canvas: el, alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    const players = new Players();
    const person: Player = {
      pos: [0, 0, 0],
      yaw: 0,
      phase: 0,
      spot: 1,
      part: keyOf(part),
      ...wornBy(look.current ?? undefined, part),
      mark: near.current?.spot,
    };
    scene.add(players.group);

    // Framed head to toe, filling the height, and further away for whatever is wider than the place
    // for it (the drums).
    let wide = 1;
    let high = 1.9;
    let middle = 0;
    let worn: Figure | null = null;
    /** Where the camera looks, how much it sees from top to bottom, and how the figure is turned: eased to. */
    const view = { x: 0, y: 0, z: 0, seen: 0, yaw: 0 };
    const size = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setPixelRatio(Math.min(2, devicePixelRatio));
      renderer.setSize(w, h, false);
      players.setHeightPx(h * renderer.getPixelRatio());
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    /** Points the camera at the whole figure, or up close at the place looked at; `k` is how far it gets there. */
    const aim = (k: number, sway: number) => {
      const spot = near.current && worn && spotsOf(worn.id as CharacterId, worn.part)[near.current.spot];
      let to = { x: middle, y: high * 0.52, z: 0, seen: Math.max(high * 1.12, (wide * 1.04) / camera.aspect), yaw: sway };
      if (spot) {
        const [nx, nz] = facingOf(worn!, spot);
        const yaw = Math.max(-1.1, Math.min(1.1, -Math.atan2(nx, nz))) + sway * 0.8 + near.current!.turned.current;
        const [, x, y, z, half] = spot;
        const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
        const seen = Math.max(CLOSE_MIN, half * CLOSE) / Math.min(1, camera.aspect);
        to = { x: x * c + z * s, y, z: z * c - x * s, seen, yaw };
      }
      for (const key of ['x', 'y', 'z', 'seen', 'yaw'] as const) view[key] += (to[key] - view[key]) * k;
      camera.position.set(view.x, view.y, view.z + view.seen / 2 / Math.tan((camera.fov / 2) * (Math.PI / 180)) + (spot ? 0 : 0.4));
      camera.lookAt(view.x, view.y, view.z);
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);

    // The uniforms the portrait sets, kept to be put back for the stage.
    const saved = { time: 0, beat: 0, band: new THREE.Vector3(), feature: 0, energy: 0 };
    const start = performance.now();
    let last = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const t = (performance.now() - start) / 1000;
      const dt = Math.min(0.1, t - last);
      last = t;
      players.dye(dt);
      saved.time = shared.uTime.value;
      saved.beat = shared.uBeat.value;
      saved.band.copy(shared.uBand.value[0]);
      saved.feature = shared.uFeature.value[0];
      saved.energy = shared.uEnergy.value;
      shared.uTime.value = t;
      shared.uBeat.value = t * BPS;
      shared.uBand.value[0].set(0, 0, 0);
      shared.uFeature.value[0] = 1;
      shared.uEnergy.value = 0.6;
      // A slow sway, so the look shows from more than one side.
      const round = Math.min(1, (performance.now() - turn.current.at) / 1000 / TURN_S);
      const eased = round < 0.5 ? 4 * round ** 3 : 1 - (-2 * round + 2) ** 3 / 2;
      const mark = near.current?.spot;
      if (person.mark !== mark) {
        person.mark = mark;
        players.restyle(person);
      }
      aim(
        still() ? 1 : 1 - Math.exp(-7 * dt),
        mark === undefined ? -0.2 + Math.sin(t * 0.35) * 0.25 : still() ? 0 : Math.sin(t * 0.7) * 0.3,
      );
      players.group.rotation.y = view.yaw + (still() ? 0 : eased * Math.PI * 2);
      renderer.render(scene, camera);
      shared.uTime.value = saved.time;
      shared.uBeat.value = saved.beat;
      shared.uBand.value[0].copy(saved.band);
      shared.uFeature.value[0] = saved.feature;
      shared.uEnergy.value = saved.energy;
    };
    // Drawn from when somebody stands there: the first figure may still be on its way.
    players.onDressed = (_, figure) => {
      wide = figure.size[0];
      middle = figure.min[0] + wide / 2;
      high = figure.min[1] + figure.size[1];
      worn = figure;
      size();
      aim(1, 0);
      if (!raf) frame();
      ready.current();
    };
    players.add([person]);
    restyle.current = (a) => {
      Object.assign(person, wornBy(a ?? undefined, part));
      players.restyle(person, still() ? 0 : FADE_S);
    };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      players.dispose();
      renderer.dispose();
    };
  }, [part]);

  useEffect(() => restyle.current(avatar), [avatar]);

  return <canvas ref={canvas} className="avatar-portrait" aria-hidden />;
}
