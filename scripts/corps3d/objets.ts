// Objets simples des aperçus : meubles en boîtes, kettlebell tournée.
import { add, apply, fromQuat, type V3 } from "../../src/lib/training/quat";
import type { Held } from "../../src/lib/training/pose3d";
import { linear, type Mesh } from "./rendu";

const mat = (hex: number, gloss: number) => { const c = linear(hex); return () => ({ c, ao: 0.9, gloss, glow: 0 }); };

export function box(b: { kind: string; min: V3; max: V3 }): Mesh {
  const pos: V3[] = [], nor: V3[] = [], tri: number[] = [];
  const add6 = (min: V3, max: V3) => {
    for (let a = 0; a < 3; a++) for (const s of [0, 1]) {
      const n: V3 = [0, 0, 0]; n[a] = s ? 1 : -1;
      const u = (a + 1) % 3, v = (a + 2) % 3, o = pos.length;
      for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const p: V3 = [0, 0, 0]; p[a] = s ? max[a] : min[a]; p[u] = i ? max[u] : min[u]; p[v] = j ? max[v] : min[v]; pos.push(p); nor.push(n); }
      tri.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
  };
  if (b.kind === "table" || b.kind === "chair" || b.kind === "bench") {
    add6([b.min[0], b.max[1] - 5, b.min[2]], b.max);
    for (const x of [b.min[0], b.max[0] - 4]) for (const z of [b.min[2], b.max[2] - 4]) add6([x, 0, z], [x + 4, b.max[1] - 5, z + 4]);
  } else add6(b.min, b.max);
  return { pos, nor, tri, surface: mat(0xd9cfc0, 0.12), ...(b.kind === "table" || b.kind === "door" ? { alpha: 0.35 } : {}) };
}

export function kettlebell(k: Held, r = 8.4): Mesh {
  const pos: V3[] = [], nor: V3[] = [], tri: number[] = [];
  const B = fromQuat(k.q);
  const grid = (nu: number, nv: number, f: (u: number, v: number) => [V3, V3]) => {
    const o = pos.length;
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const [p, n] = f(i / nu, j / nv); pos.push(add(k.p, apply(B, p))); nor.push(apply(B, n)); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = o + i * (nv + 1) + j; tri.push(a, a + 1, a + nv + 2, a, a + nv + 2, a + nv + 1); }
  };
  const cy = -(r + 6.5);
  grid(14, 20, (u, v) => { const a = u * Math.PI, b = v * 2 * Math.PI, n: V3 = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; return [[n[0] * r, Math.max(cy - r * 0.9, cy + n[1] * r), n[2] * r], n]; });
  grid(18, 8, (u, v) => {
    const a = (-20 + u * 220) * (Math.PI / 180), b = v * 2 * Math.PI, R = 6.6, q = 1.7;
    const c: V3 = [0, Math.sin(a) * 6.5 - 6.5, Math.cos(a) * R], n: V3 = [Math.sin(b), Math.cos(b) * Math.sin(a), Math.cos(b) * Math.cos(a)];
    return [[c[0] + n[0] * q, c[1] + n[1] * q, c[2] + n[2] * q], n];
  });
  return { pos, nor, tri, surface: mat(0x2b3245, 0.9) };
}
