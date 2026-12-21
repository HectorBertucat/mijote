// Un petit studio de rendu logiciel, pour regarder les figures 3D sans écran : même lumière que l'app (lumière
// principale douce, ciel, contre-jour, ombre ambiante, ombre portée floue). Écrit un PNG, sans dépendance.
import { deflateSync } from "node:zlib";
import { add, cross, dot, mul, norm, sub, type V3 } from "../../src/lib/training/quat";

/** Ce qu'est la surface en un point : couleur (linéaire), lumière ambiante, brillance, braise (muscle au travail). */
export interface Surface { c: V3; ao: number; gloss: number; glow: number }
export interface Mesh { pos: V3[]; nor: V3[]; tri: number[]; surface: (a: number, b: number, c: number, p: number, q: number, s: number) => Surface; alpha?: number }
export interface Camera { eye: V3; at: V3; fov: number }

export const linear = (hex: number): V3 => [16, 8, 0].map((s) => { const x = ((hex >> s) & 255) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as V3;
const encode = (x: number) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.min(1, x) ** (1 / 2.4) - 0.055);
const tone = (x: number) => { const v = Math.max(0, x) * 0.92; return (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14); };

export function light(s: Surface, n: V3, v: V3, key: V3, right: V3): V3 {
  if (dot(n, v) < 0) n = mul(n, -1);
  const d = dot(n, key), wrap = Math.max(0, (d + 0.35) / 1.35) ** 1.25, sky = 0.5 + 0.5 * n[1], nv = Math.max(0, dot(n, v));
  const back = norm(add(add(mul(v, -0.75), mul(right, 0.75)), [0, 0.45, 0]));
  const rim = Math.max(0, dot(n, back)) ** 1.4 * (1 - nv) ** 1.6;
  const h = norm(add(key, v)), spec = Math.max(0, dot(n, h)) ** 22 * s.gloss;
  const ao = s.ao ** 1.15, open = 0.35 + 0.65 * s.ao;
  const out: V3 = [0, 0, 0];
  const K: V3 = [1.62, 1.56, 1.48], S: V3 = [0.5, 0.54, 0.6], G: V3 = [0.3, 0.27, 0.24], B: V3 = [0.95, 1.0, 1.08];
  for (let i = 0; i < 3; i++) out[i] = tone(s.c[i] * (K[i] * wrap * open + (G[i] + (S[i] - G[i]) * sky) * ao + s.glow) + B[i] * rim * 0.55 * open + spec * 0.55 * open);
  return out;
}

export function render(w: number, h: number, cam: Camera, meshes: Mesh[], o: { dark?: boolean; ground?: V3; radius?: number } = {}): Uint8Array {
  const ss = 2, W = w * ss, H = h * ss, col = new Float32Array(W * H * 3), zb = new Float32Array(W * H).fill(Infinity);
  const f = norm(sub(cam.at, cam.eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f), k = H / 2 / Math.tan((cam.fov * Math.PI) / 360);
  const key = norm(add(add(mul(f, -0.5), mul(r, -0.62)), [0, 1, 0]));
  const top = linear(o.dark ? 0x23252e : 0xf7f5f1), low = linear(o.dark ? 0x101116 : 0xdcd7cd);
  // L'ombre portée : le corps vu du dessus, flouté.
  const N = 192, R = (o.radius ?? 110) * 1.7, sh = new Float32Array(N * N), g0 = o.ground ?? cam.at;
  for (const m of meshes) if (m.alpha == null) for (let t = 0; t < m.tri.length; t += 3) {
    const c = mul(add(add(m.pos[m.tri[t]], m.pos[m.tri[t + 1]]), m.pos[m.tri[t + 2]]), 1 / 3), a = Math.max(0, 1 - c[1] / 95);
    const x = Math.round(((c[0] + key[0] * -c[1] * 0.18 - g0[0]) / R + 0.5) * N), y = Math.round(((c[2] + key[2] * -c[1] * 0.18 - g0[2]) / R + 0.5) * N);
    if (x > 0 && y > 0 && x < N && y < N) sh[y * N + x] = Math.max(sh[y * N + x], 0.25 + 0.75 * a * a);
  }
  const blurred = blur(blur(sh, N, 4), N, 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, dx = (x - W / 2) / k, dy = (H / 2 - y) / k, dir = norm(add(add(f, mul(r, dx)), mul(u, dy)));
    const v = Math.min(1, Math.hypot(x / W - 0.5, (y / H - 0.42) * 1.1) * 1.35), t = v * v;
    let c = [0, 1, 2].map((d) => top[d] + (low[d] - top[d]) * t) as V3;
    if (dir[1] < -0.01) {
      const q = add(cam.eye, mul(dir, -cam.eye[1] / dir[1])), sx = ((q[0] - g0[0]) / R + 0.5) * N, sy = ((q[2] - g0[2]) / R + 0.5) * N;
      if (sx > 1 && sy > 1 && sx < N - 2 && sy < N - 2) { const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy, s = (blurred[iy * N + ix] * (1 - fx) + blurred[iy * N + ix + 1] * fx) * (1 - fy) + (blurred[(iy + 1) * N + ix] * (1 - fx) + blurred[(iy + 1) * N + ix + 1] * fx) * fy; c = mul(c, 1 - Math.min(0.62, s * 0.95)); }
    }
    col.set(c, i * 3);
  }
  for (const m of [...meshes].sort((a, b) => (b.alpha ?? 1) - (a.alpha ?? 1))) {
    const P = m.pos.map((p) => { const d = sub(p, cam.eye), z = dot(d, f); return [W / 2 + (dot(d, r) * k) / z, H / 2 - (dot(d, u) * k) / z, z] as V3; });
    for (let t = 0; t < m.tri.length; t += 3) {
      const [ia, ib, ic] = [m.tri[t], m.tri[t + 1], m.tri[t + 2]], a = P[ia], b = P[ib], c = P[ic], area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-6 || a[2] < 1 || b[2] < 1 || c[2] < 1) continue;
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); x++) {
          const p = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area, q = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area, s = 1 - p - q;
          if (p < 0 || q < 0 || s < 0) continue;
          const z = p * a[2] + q * b[2] + s * c[2], i = y * W + x;
          if (z >= zb[i]) continue;
          if (m.alpha == null) zb[i] = z;
          const mixv = (L: V3[]) => [0, 1, 2].map((d) => p * L[ia][d] + q * L[ib][d] + s * L[ic][d]) as V3;
          const l = light(m.surface(ia, ib, ic, p, q, s), norm(mixv(m.nor)), norm(sub(cam.eye, mixv(m.pos))), key, r), al = m.alpha ?? 1;
          for (let d = 0; d < 3; d++) col[i * 3 + d] = col[i * 3 + d] * (1 - al) + l[d] * al;
        }
    }
  }
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let d = 0; d < 3; d++) {
    let v = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) v += Math.min(1, col[((y * ss + j) * W + x * ss + i) * 3 + d]);
    out[(y * w + x) * 3 + d] = encode(v / (ss * ss));
  }
  return out;
}

function blur(a: Float32Array, n: number, r: number): Float32Array {
  for (const step of [1, n]) { const o = new Float32Array(a.length); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0, w = 0; for (let k = -2 * r; k <= 2 * r; k++) { const p = step === 1 ? x + k : y + k; if (p < 0 || p >= n) continue; const g = Math.exp((-k * k) / (2 * r * r)); s += a[y * n + x + k * step] * g; w += g; } o[y * n + x] = s / w; } a = o; }
  return a;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function png(w: number, h: number, data: Uint8Array, channels: 3 | 4 = 3): Buffer {
  const rows = Buffer.alloc((w * channels + 1) * h);
  for (let y = 0; y < h; y++) rows.set(data.subarray(y * w * channels, (y + 1) * w * channels), y * (w * channels + 1) + 1);
  const chunk = (type: string, body: Buffer) => {
    const t = Buffer.concat([Buffer.from(type), body]), l = Buffer.alloc(4), c = Buffer.alloc(4);
    l.writeUInt32BE(body.length); c.writeUInt32BE(crc(t));
    return Buffer.concat([l, t, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Colle des vignettes de même taille en planche. */
export function sheet(w: number, h: number, tiles: Uint8Array[], cols: number): { w: number; h: number; data: Uint8Array } {
  const rows = Math.ceil(tiles.length / cols), W = w * cols, H = h * rows, data = new Uint8Array(W * H * 3).fill(255);
  tiles.forEach((t, i) => { const x = (i % cols) * w, y = Math.floor(i / cols) * h; for (let r = 0; r < h; r++) data.set(t.subarray(r * w * 3, (r + 1) * w * 3), ((y + r) * W + x) * 3); });
  return { w: W, h: H, data };
}
