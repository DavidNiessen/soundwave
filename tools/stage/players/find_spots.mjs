/**
 * Finds where stickers go on every figure, and writes apps/web/src/render/players/spots.json: for
 * each figure and each of its places, the largest round of surface that a crowd in front of the
 * stage sees all through the loop (hands, straps and drums pass in front of most of a figure).
 *
 *   node tools/stage/players/find_spots.mjs          run again after build_players.py
 *
 * For characters a server adds (export_figure.py), the places go into the figure files themselves:
 *
 *   node tools/stage/players/find_spots.mjs --into my-character-lead.figure ...
 */
import { execFile } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';

const WEB = new URL('../../../apps/web/', import.meta.url);
const { unpackFigure } = await import(new URL('../../../packages/core/src/players/figure.ts', import.meta.url).href);
const { layFlat, surfaceOf } = await import(new URL('src/render/players/wrap.ts', WEB).href);

const [CLOTH, SKIN, , INSTRUMENT] = [0, 1, 2, 3];
const J = Object.fromEntries(
  // As in build_players.py.
  'root hips spine chest head uarm_l larm_l hand_l uarm_r larm_r hand_r thigh_l shin_l foot_l thigh_r shin_r foot_r gear tail ride'
    .split(' ')
    .map((n, i) => [n, i]),
);
/** The places of each part, in the order the game names them (ui/wearing.ts), with the half sizes to try. */
const BODY = { sizes: [0.075, 0.066, 0.058, 0.05, 0.043, 0.036] };
const arm = (side) => ({
  ...BODY,
  sizes: BODY.sizes.slice(2),
  on: (t) => t.wear && (t.joint === J[`uarm_${side}`] || t.joint === J[`larm_${side}`]),
});
const PLACES = {
  vocals: [
    { ...BODY, on: (t) => t.wear && [J.chest, J.spine].includes(t.joint) },
    arm('l'),
    arm('r'),
    { ...BODY, on: (t) => t.wear && [J.thigh_l, J.thigh_r].includes(t.joint) },
  ],
  lead: [
    { ...BODY, on: (t) => t.paint },
    { ...BODY, on: (t) => t.paint },
    { ...BODY, on: (t) => t.wear && [J.uarm_l, J.larm_l, J.uarm_r, J.larm_r, J.chest].includes(t.joint) },
    { ...BODY, on: (t) => t.wear && [J.thigh_l, J.thigh_r].includes(t.joint) },
  ],
  drums: [
    // On the skin of the kick drum, clear of its rim and of what is printed on it.
    {
      sizes: [0.066, 0.06, 0.054],
      alike: true,
      from: ([x, y]) => Math.abs(x + 0.06) < 0.05 && y > 0.48,
      on: (t) => t.kind === INSTRUMENT && t.z > 0.9 && t.y < 0.6,
    },
    { sizes: [0.06, 0.054, 0.048, 0.042], on: (t) => t.paint && t.z < 0.95 && t.y > 0.55 && t.x > -0.4 },
    { sizes: [0.11, 0.1, 0.09, 0.08, 0.07, 0.06], on: (t) => t.paint && t.x < -0.4 },
    { ...BODY, on: (t) => t.wear && [J.uarm_l, J.larm_l, J.uarm_r, J.larm_r, J.chest, J.spine].includes(t.joint) },
  ],
};
PLACES.bass = PLACES.lead;

/** Points spread evenly over a round of radius 1. */
const DISC = Array.from({ length: 70 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 70);
  return [r * Math.cos(i * 2.39996), r * Math.sin(i * 2.39996), r];
});
/** Metres per pixel of the pictures that are looked at, and from where they are taken. */
const PX = 0.004;
const VIEWS = [-0.6, 0, 0.6];
const FRAMES = 6;

const half = (h) => {
  const e = (h >> 10) & 31;
  const m = (h & 1023) / 1024;
  return (h & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m) : 2 ** -14 * m);
};

/** The figure as it stands at a frame of its loop: every vertex, metres. */
function pose(f, frame) {
  const m = new Float32Array(f.joints * 12);
  for (let i = 0; i < m.length; i++) m[i] = half(f.anim[frame * f.joints * 12 + i]);
  const out = new Float32Array(f.verts * 3);
  for (let i = 0; i < f.verts; i++) {
    const p = [0, 1, 2].map((a) => f.min[a] + (f.position[i * 4 + a] / 65535) * f.size[a]);
    let sum = 0;
    for (let k = 0; k < 3; k++) sum += f.weights[i * 4 + k];
    for (let k = 0; k < 3; k++) {
      const w = f.weights[i * 4 + k] / sum;
      if (!w) continue;
      const j = f.joints4[i * 4 + k] * 12;
      for (let a = 0; a < 3; a++)
        out[i * 3 + a] += w * (m[j + a * 4] * p[0] + m[j + a * 4 + 1] * p[1] + m[j + a * 4 + 2] * p[2] + m[j + a * 4 + 3]);
    }
  }
  return out;
}

const W = 800;
/** The figure as each view sees it at each of a few moments: where its vertices are, and what is in front. */
function picturesOf(f) {
  const out = [];
  for (let n = 0; n < FRAMES; n++) {
    const p = pose(f, Math.floor((n * f.frames) / FRAMES));
    for (const yaw of VIEWS) {
      const depth = new Float32Array(W * W).fill(-Infinity);
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      const q = new Float32Array(f.verts * 3);
      for (let i = 0; i < f.verts; i++) {
        q[i * 3] = (p[i * 3] * c - p[i * 3 + 2] * s) / PX + W / 2;
        q[i * 3 + 1] = p[i * 3 + 1] / PX + 40;
        q[i * 3 + 2] = p[i * 3] * s + p[i * 3 + 2] * c;
      }
      for (let t = 0; t < f.tris; t++) {
        const [a, b, d] = [f.index[t * 3] * 3, f.index[t * 3 + 1] * 3, f.index[t * 3 + 2] * 3];
        const area = (q[b] - q[a]) * (q[d + 1] - q[a + 1]) - (q[b + 1] - q[a + 1]) * (q[d] - q[a]);
        if (area <= 0) continue;
        const x1 = Math.min(W - 1, Math.floor(Math.max(q[a], q[b], q[d])));
        const y1 = Math.min(W - 1, Math.floor(Math.max(q[a + 1], q[b + 1], q[d + 1])));
        for (let y = Math.max(0, Math.ceil(Math.min(q[a + 1], q[b + 1], q[d + 1]))); y <= y1; y++)
          for (let x = Math.max(0, Math.ceil(Math.min(q[a], q[b], q[d]))); x <= x1; x++) {
            const u = ((q[d] - q[b]) * (y - q[b + 1]) - (q[d + 1] - q[b + 1]) * (x - q[b])) / area;
            const v = ((q[a] - q[d]) * (y - q[d + 1]) - (q[a + 1] - q[d + 1]) * (x - q[d])) / area;
            if (u < 0 || v < 0 || u + v > 1) continue;
            const z = u * q[a + 2] + v * q[b + 2] + (1 - u - v) * q[d + 2];
            if (z > depth[y * W + x]) depth[y * W + x] = z;
          }
      }
      out.push({ q, depth });
    }
  }
  return out;
}

/** How much of a point on a triangle is seen: 1 when it faces every view with nothing in front. */
function seen(pictures, vs, u, v) {
  let sum = 0;
  const [a, b, d] = vs.map((i) => i * 3);
  const w = 1 - u - v;
  for (const { q, depth } of pictures) {
    const e = [q[b] - q[a], q[b + 1] - q[a + 1], (q[b + 2] - q[a + 2]) / PX];
    const g = [q[d] - q[a], q[d + 1] - q[a + 1], (q[d + 2] - q[a + 2]) / PX];
    const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
    const facing = n[2] / (Math.hypot(...n) || 1);
    if (facing <= 0) continue;
    const x = Math.round(u * q[a] + v * q[b] + w * q[d]);
    const y = Math.round(u * q[a + 1] + v * q[b + 1] + w * q[d + 1]);
    const z = u * q[a + 2] + v * q[b + 2] + w * q[d + 2];
    // Within a pixel a slope is this much deeper; a pickguard lies closer than that on flat paint.
    const slope = (Math.sqrt(1 - Math.min(1, facing) ** 2) / facing) * PX;
    if (z > (depth[y * W + x] ?? 0) - 0.0012 - Math.min(0.02, slope)) sum += Math.min(1, facing * 1.3);
  }
  return sum / pictures.length;
}

function trianglesOf(f) {
  return Array.from({ length: f.tris }, (_, t) => {
    const vs = [0, 1, 2].map((k) => f.index[t * 3 + k]);
    const p = vs.map((i) => [0, 1, 2].map((a) => f.min[a] + (f.position[i * 4 + a] / 65535) * f.size[a]));
    const [x, y, z] = [0, 1, 2].map((a) => (p[0][a] + p[1][a] + p[2][a]) / 3);
    const u = p[1].map((v, a) => v - p[0][a]);
    const v = p[2].map((w, a) => w - p[0][a]);
    const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    const [, kind, , slot] = f.palette[f.joints4[vs[0] * 4 + 3]];
    let joint = 0;
    let most = -1;
    for (let k = 0; k < 3; k++) {
      const w = f.weights[vs[0] * 4 + k];
      if (w > most) [most, joint] = [w, f.joints4[vs[0] * 4 + k]];
    }
    return {
      p,
      x,
      y,
      z,
      swatch: f.joints4[vs[0] * 4 + 3],
      area,
      vs,
      kind,
      joint,
      wear: kind === CLOTH || kind === SKIN,
      paint: kind === INSTRUMENT && slot === 'finish',
    };
  });
}

// Where a figure could be better seen, said at the end.
const poor = [];

/** The best place on a figure for each of its part's stickers. */
function spotsOf(name, f) {
  const tris = trianglesOf(f);
  const surface = surfaceOf(f);
  const pictures = picturesOf(f);
  const taken = [];
  const s = PLACES[f.part].map(({ sizes, on, alike, from }, n) => {
    // One try for every couple of centimetres, where most of the views see it.
    const cells = new Map();
    tris.forEach((t, i) => {
      if (!on(t) || t.area < 1e-8) return;
      const [A, B, C] = t.p;
      const long = Math.max(
        ...[
          [A, B],
          [B, C],
          [C, A],
        ].map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])),
      );
      const steps = Math.max(1, Math.ceil(long / 0.02));
      for (let a = 0; a < steps; a++)
        for (let b = 0; a + b < steps; b++) {
          const [u, v] = [(a + 1 / 3) / steps, (b + 1 / 3) / steps];
          const at = [0, 1, 2].map((k) => A[k] * u + B[k] * v + C[k] * (1 - u - v));
          const key = at.map((x) => Math.round(x / 0.02)).join();
          if (cells.has(key) || (from && !from(at))) continue;
          const shown = seen(pictures, t.vs, u, v);
          if (shown > 0.45) cells.set(key, [i, ...at]);
        }
    });
    let best = null;
    for (const [i, x, y, z] of cells.values()) {
      const flat = layFlat(surface, [i, x, y, z, 0], sizes[0]);
      const near = flat.tris.map((t) => [
        t,
        ...[0, 1, 2].flatMap((k) => [...flat.sheet.subarray(surface.corner[t * 3 + k] * 2, surface.corner[t * 3 + k] * 2 + 2)]),
      ]);
      // Points all over the largest sticker: what lies under each, and how well it is seen.
      const points = DISC.map(([px, py, r]) => {
        const [X, Y] = [px * sizes[0], py * sizes[0]];
        for (const [t, ax, ay, bx, by, cx, cy] of near) {
          const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
          if (area < 1e-10) continue;
          const u = ((bx - X) * (cy - Y) - (by - Y) * (cx - X)) / area;
          const v = ((cx - X) * (ay - Y) - (cy - Y) * (ax - X)) / area;
          if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
          return {
            r: r * sizes[0],
            own: on(tris[t]) && (!alike || tris[t].swatch === tris[i].swatch) ? 1 : 0,
            shown: seen(pictures, tris[t].vs, u, v),
          };
        }
        return { r: r * sizes[0], own: 0, shown: 0 };
      });
      for (const r of sizes) {
        // Two stickers do not lie on each other.
        if (taken.some((o) => Math.hypot(o[1] - x, o[2] - y, o[3] - z) < (o[4] + r) * 1.05)) continue;
        const under = points.filter((p) => p.r <= r);
        const mean = (k) => under.reduce((sum, p) => sum + p[k], 0) / under.length;
        // All of it there and in sight counts most, then its size.
        const whole = mean('own');
        const shown = mean('shown');
        const score = Math.min(1, shown / 0.85) ** 1.5 * whole ** 3 * (r / sizes[0]) ** 0.4;
        if (!best || score > best.score) best = { score, whole, shown, spot: [i, x, y, z, r] };
      }
    }
    if (!best) {
      poor.push(`${name} ${n}: nothing`);
      return null;
    }
    if (best.score < 0.45)
      poor.push(`${name} ${n}: ${best.score.toFixed(2)} whole ${best.whole.toFixed(2)} shown ${best.shown.toFixed(2)} r ${best.spot[4]}`);
    taken.push(best.spot);
    return best.spot.map((v, i) => (i ? Math.round(v * 1e4) / 1e4 : v));
  });
  // The two on a guitar are told apart as the upper and the lower one.
  if (['lead', 'bass'].includes(f.part) && s[0] && s[1] && s[0][2] < s[1][2]) [s[0], s[1]] = [s[1], s[0]];
  return s;
}

if (process.argv[2] === '--into') {
  for (const path of process.argv.slice(3)) {
    const bytes = readFileSync(path);
    const spots = spotsOf(path, await unpackFigure(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
    const plain = bytes[0] === 0x1f ? gunzipSync(bytes) : bytes;
    const long = plain.readUInt32LE(0);
    let head = Buffer.from(JSON.stringify({ ...JSON.parse(plain.subarray(4, 4 + long).toString()), spots }));
    head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, ' ')]);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(head.length);
    writeFileSync(path, gzipSync(Buffer.concat([size, head, plain.subarray(4 + long)]), { level: 9 }));
    console.log(`${path}: ${spots.filter(Boolean).length} of ${spots.length} places for stickers`);
  }
  if (poor.length) console.log(poor.join('\n'));
  process.exit(0);
}

const files = readdirSync(new URL('public/players/', WEB)).filter((x) => x.endsWith('.figure'));
const only = process.argv.slice(2);
if (!only.length) {
  // Everyone at once is a few minutes of work: shared out over some of the computer's cores.
  const names = files.map((x) => x.slice(0, -7));
  const hands = Math.max(1, Math.min(12, availableParallelism() - 4));
  const parts = await Promise.all(
    Array.from({ length: hands }, (_, h) =>
      promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), ...names.filter((_, i) => i % hands === h)], {
        maxBuffer: 1 << 26,
      }),
    ),
  );
  const all = {};
  for (const { stdout, stderr } of parts) {
    process.stdout.write(stderr);
    Object.assign(all, JSON.parse(stdout));
  }
  const lines = names.map((n) => `  "${n}": ${JSON.stringify(all[n])}`);
  writeFileSync(new URL('src/render/players/spots.json', WEB), `{\n${lines.join(',\n')}\n}\n`);
  process.exit(0);
}

const out = {};
for (const file of files) {
  const name = file.slice(0, -7);
  if (!only.includes(name)) continue;
  const bytes = readFileSync(new URL(`public/players/${file}`, WEB));
  out[name] = spotsOf(name, await unpackFigure(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
}
if (poor.length) console.error(poor.join('\n'));
console.log(JSON.stringify(out));
