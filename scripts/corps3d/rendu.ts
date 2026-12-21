// Un petit moteur de rendu logiciel, pour voir les figures 3D sans écran (aperçus, revue d'une pose) : même
// éclairage simple que l'app, écrit un PNG. Aucune dépendance.
import { deflateSync } from "node:zlib";
import { cross, dot, norm, sub, type V3 } from "../../src/lib/training/quat";

export interface Mesh { pos: V3[]; nor: V3[]; tri: number[]; uv?: [number, number][]; shade: (uv: [number, number] | null, vertex: number) => [number, number, number] }

export interface Camera { eye: V3; at: V3; fov: number }

export function render(w: number, h: number, cam: Camera, meshes: Mesh[], bg: [number, number, number] = [246, 243, 237]): Uint8Array {
  const ss = 2, W = w * ss, H = h * ss;
  const col = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) col.set(bg, i * 3);
  const zb = new Float32Array(W * H).fill(Infinity);
  const f = norm(sub(cam.at, cam.eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  const k = H / 2 / Math.tan((cam.fov * Math.PI) / 360);
  const key = norm([0.5, 0.9, 0.6] as V3), key2 = norm([r[0] * -0.5 + u[0] * 0.5 - f[0], r[1] * -0.5 + u[1] * 0.5 - f[1], r[2] * -0.5 + u[2] * 0.5 - f[2]] as V3);
  for (const m of meshes) {
    const P = m.pos.map((p) => { const d = sub(p, cam.eye), z = dot(d, f); return [W / 2 + (dot(d, r) * k) / z, H / 2 - (dot(d, u) * k) / z, z] as V3; });
    for (let t = 0; t < m.tri.length; t += 3) {
      const [ia, ib, ic] = [m.tri[t], m.tri[t + 1], m.tri[t + 2]], [a, b, c] = [P[ia], P[ib], P[ic]];
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-6 || a[2] < 1 || b[2] < 1 || c[2] < 1) continue;
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1]))); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))); x++) {
          const p = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area, q = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area, s = 1 - p - q;
          if (p < 0 || q < 0 || s < 0) continue;
          const z = p * a[2] + q * b[2] + s * c[2], i = y * W + x;
          if (z >= zb[i]) continue;
          zb[i] = z;
          const n = norm([0, 1, 2].map((d) => p * m.nor[ia][d] + q * m.nor[ib][d] + s * m.nor[ic][d]) as V3);
          const uv = m.uv ? ([p * m.uv[ia][0] + q * m.uv[ib][0] + s * m.uv[ic][0], p * m.uv[ia][1] + q * m.uv[ib][1] + s * m.uv[ic][1]] as [number, number]) : null;
          const base = m.shade(uv, ia);
          const l = 0.42 + 0.38 * Math.max(0, dot(n, key)) + 0.32 * Math.max(0, dot(n, key2));
          for (let d = 0; d < 3; d++) col[i * 3 + d] = Math.min(255, base[d] * l);
        }
    }
  }
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let d = 0; d < 3; d++) {
    let v = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) v += col[((y * ss + j) * W + x * ss + i) * 3 + d];
    out[(y * w + x) * 3 + d] = v / (ss * ss);
  }
  return out;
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
