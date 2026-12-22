/**
 * The player's band member on their own, in their look: a small 3D view of just that figure, drawn
 * on the page above the menus (not the stage behind them), playing their part on a loop. Used on
 * the Online tab, under the player's nametag.
 *
 * The figures' materials read the venue's shared uniforms (clock, beat, light). Where the stage
 * draws on the page too (no worker), those are the stage's own: they are set for the portrait just
 * before it draws, and put back right after.
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { PARTS, type Part } from '../chart/types';
import type { Avatar } from '../net/protocol';
import { loadBandSet } from '../render/aurora/assets';
import { Figures, type Person } from '../render/aurora/figures';
import { shared } from '../render/aurora/shared';

/** The band data's name for each part. */
const KEY: Record<Part, string> = { vocals: 'vox', lead: 'lead', bass: 'bass', drums: 'drums' };
/** A steady tempo for the loop, beats per second. */
const BPS = 2;

/** How long a colour takes to become the next, and a full turn, s. */
const FADE_S = 0.28;
const TURN_S = 0.9;
const still = () => document.documentElement.dataset.motion === 'reduced';

/**
 * The portrait where the part may change: the new band member walks on from the side their part is
 * on as the one before walks off. The one before stays until the new one is drawn, so the place is
 * never empty. `spin` turns the figure round once each time it goes up.
 */
export function AvatarStand({ part, avatar, spin = 0 }: { part: Part; avatar: Avatar | null; spin?: number }) {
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

function AvatarPortrait({ part, avatar, spin, onReady }: { part: Part; avatar: Avatar | null; spin: number; onReady(): void }) {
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
    let live = true;
    let raf = 0;
    let cleanup = () => {};
    void loadBandSet().then((set) => {
      if (!live) return;
      const renderer = new THREE.WebGLRenderer({ canvas: el, alpha: true, antialias: true, powerPreference: 'low-power' });
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
      const who = set.data.band?.[KEY[part]] ?? Object.values(set.data.band ?? {})[0];
      const figures = new Figures(set);
      const person: Person = {
        pos: [0, 0, 0],
        yaw: 0,
        scale: 1,
        character: who?.character ?? Object.keys(set.data.characters)[0],
        calm: who?.clip ?? '',
        hype: who?.clip ?? '',
        threshold: 2,
        phase: 0,
        spot: 1.3,
        part: KEY[part],
      };
      // The character's mesh is not built round its own feet: it is stood so that its middle is.
      const info = set.data.characters[person.character];
      const mesh = info ? set.scene.getObjectByName(info.mesh) : undefined;
      if (mesh) {
        const box = new THREE.Box3().setFromObject(mesh);
        const mid = box.getCenter(new THREE.Vector3());
        person.pos = [-mid.x, -box.min.y, -mid.z];
      }
      figures.add([person], true);
      scene.add(figures.group);
      // The colours worn now and the ones on their way: a change is dyed in, not switched.
      const dye = { top: new THREE.Color(), bottom: new THREE.Color(), finish: new THREE.Color(), own: 0 };
      const goal = { top: new THREE.Color(), bottom: new THREE.Color(), finish: new THREE.Color(), own: 0 };
      const SLOTS = ['top', 'bottom', 'finish'] as const;
      let dyeing = 0;
      const wear = (k: number) => {
        // From no look of their own there is no colour to come from: only how much of it shows changes.
        for (const c of SLOTS) dye[c].lerp(goal[c], dye.own < 0.01 ? 1 : k);
        dye.own += (goal.own - dye.own) * k;
        Object.assign(person, { top: dye.top.clone(), bottom: dye.bottom.clone(), finish: dye.finish.clone(), recolor: dye.own });
        figures.restyle(person);
      };
      restyle.current = (a) => {
        if (a) for (const c of SLOTS) goal[c].set(a[c]);
        goal.own = a ? 1 : 0;
        dyeing = still() ? 0 : FADE_S * 4;
        if (!dyeing) wear(1);
      };
      restyle.current(look.current);
      dyeing = 0;
      wear(1);

      // Framed head to toe, filling the height, as a character stands in a lobby.
      const size = () => {
        const w = el.clientWidth || 1;
        const h = el.clientHeight || 1;
        renderer.setPixelRatio(Math.min(2, devicePixelRatio));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      };
      size();
      const ro = new ResizeObserver(size);
      ro.observe(el);
      camera.position.set(0, 1.0, 5.1);
      camera.lookAt(0, 1.02, 0);

      // The uniforms the portrait sets, kept to be put back for the stage.
      const saved = { time: 0, beat: 0, band: new THREE.Vector3(), feature: 0, energy: 0 };
      const start = performance.now();
      let last = 0;
      const frame = () => {
        raf = requestAnimationFrame(frame);
        const t = (performance.now() - start) / 1000;
        const dt = Math.min(0.1, t - last);
        last = t;
        if (dyeing > 0) {
          dyeing -= dt;
          wear(dyeing > 0 ? 1 - Math.exp((-dt * 3) / FADE_S) : 1);
        }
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
        figures.group.rotation.y = -0.2 + Math.sin(t * 0.35) * 0.25 + (still() ? 0 : eased * Math.PI * 2);
        renderer.render(scene, camera);
        shared.uTime.value = saved.time;
        shared.uBeat.value = saved.beat;
        shared.uBand.value[0].copy(saved.band);
        shared.uFeature.value[0] = saved.feature;
        shared.uEnergy.value = saved.energy;
      };
      frame();
      ready.current();
      cleanup = () => {
        ro.disconnect();
        figures.dispose();
        renderer.dispose();
      };
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, [part]);

  useEffect(() => restyle.current(avatar), [avatar]);

  return <canvas ref={canvas} className="avatar-portrait" aria-hidden />;
}
