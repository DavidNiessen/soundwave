import * as THREE from 'three';
import { digest, readMaterials } from '@soundwave/core/players/material';
import type { Figure } from './figure';
import type { Part } from '@soundwave/core/chart/types';

export type Detail = { quality: 'classic' | 'auto' | 'high'; shading: boolean };
export let detail: Detail = { quality: 'classic', shading: false };
const listeners = new Set<() => void>();
export function observeDetail(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
export function setDetail(value: Detail) {
  if (value.quality === detail.quality && value.shading === detail.shading) return;
  detail = value;
  for (const fn of listeners) fn();
}
export const originals = new WeakMap<Figure, ArrayBuffer>();
type Supply = (id: string, part: Part, hash: string) => Promise<ArrayBuffer | null>;
let supply: Supply = async () => null;
export function supplyMaterials(fn: Supply) {
  supply = fn;
}
const MB = 1024 ** 2;
type Atlas = { textures: THREE.DataTexture[]; users: number; cost: number };
export type Enhanced = { geometry: THREE.BufferGeometry; atlas: Atlas; types: number[]; release: () => void };
export class Wardrobe {
  private used = 0;
  private readonly atlases = new Map<string, Atlas>();
  private readonly limit = typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 24 * MB : 64 * MB;

  async load(f: Figure, base: THREE.BufferGeometry, active: () => boolean): Promise<Enhanced | undefined> {
    const raw = originals.get(f);
    if (!raw || !globalThis.crypto?.subtle) return;
    const hash = await digest(new Uint8Array(raw));
    if (!active()) return;
    const bytes = await supply(f.id, f.part, hash);
    if (!bytes || !active()) return;
    const { mesh, maps, size, types, key } = await readMaterials(bytes, f, hash);
    if (!active()) return;
    const cost = mesh.source.length * 32 + mesh.index.byteLength;
    const texCost = size * size * 16 + 16;
    let atlas = this.atlases.get(key);
    if (cost + texCost > 24 * MB || this.used + cost + (atlas ? 0 : texCost) > this.limit) return;
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'aNormal', 'aJoints', 'aWeights']) {
      const attr = base.getAttribute(name) as THREE.BufferAttribute;
      const array = new (attr.array.constructor as new (n: number) => typeof attr.array)(mesh.source.length * 4);
      mesh.source.forEach((v, i) => array.set(attr.array.subarray(v * 4, v * 4 + 4) as never, i * 4));
      geometry.setAttribute(name, new THREE.BufferAttribute(array, 4, attr.normalized));
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uv, 2, true));
    geometry.setAttribute('aTangent', new THREE.BufferAttribute(mesh.tangent, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
    geometry.boundingSphere = base.boundingSphere;
    if (!atlas) {
      const textures = maps.map((a, i) => {
        const tex = new THREE.DataTexture(a, size, size);
        tex.flipY = true;
        if (i === 0) tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        return tex;
      });
      atlas = { textures, users: 0, cost: texCost };
      this.atlases.set(key, atlas);
      this.used += texCost;
    }
    this.used += cost;
    atlas.users++;
    return {
      geometry,
      atlas,
      types,
      release: () => {
        geometry.dispose();
        this.used -= cost;
        if (!--atlas.users) {
          for (const t of atlas.textures) t.dispose();
          this.used -= atlas.cost;
          this.atlases.delete(key);
        }
      },
    };
  }
}
