// Petite algèbre 3D (vecteurs, repères, quaternions) pour les figures 3D. Module pur.
export type V3 = [number, number, number];
/** Quaternion (x, y, z, w), unitaire. */
export type Quat = [number, number, number, number];
/** Repère orthonormé : trois axes en colonnes (x, y, z). */
export type Basis = [V3, V3, V3];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dist3 = (a: V3, b: V3) => len(sub(a, b));
/** La part de `v` perpendiculaire à `axis` (unitaire), normée ; `fallback` si `v` lui est parallèle. */
export function orth(v: V3, axis: V3, fallback: V3 = [0, 0, 1]): V3 {
  const p = sub(v, mul(axis, dot(v, axis)));
  if (len(p) > 1e-4) return norm(p);
  const q = sub(fallback, mul(axis, dot(fallback, axis)));
  return len(q) > 1e-4 ? norm(q) : orth([0.3, 0.8, 0.5], axis);
}
/** Le repère d'un segment : y le long du segment, x vers son devant, z = x × y. */
export function frame(along: V3, front: V3, fallback?: V3): Basis {
  const y = norm(along);
  const x = orth(front, y, fallback);
  return [x, y, cross(x, y)];
}
export const apply = (m: Basis, v: V3): V3 => [m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2], m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2], m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2]];
export const transpose = (m: Basis): Basis => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
export const compose = (a: Basis, b: Basis): Basis => [apply(a, b[0]), apply(a, b[1]), apply(a, b[2])];
/** Rotation de `deg` degrés autour de `axis` (unitaire). */
export function rot(axis: V3, deg: number): Basis {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), k = 1 - c, [x, y, z] = axis;
  return [[c + x * x * k, y * x * k + z * s, z * x * k - y * s], [x * y * k - z * s, c + y * y * k, z * y * k + x * s], [x * z * k + y * s, y * z * k - x * s, c + z * z * k]];
}
export function toQuat(m: Basis): Quat {
  const [[a, b, c], [d, e, f], [g, h, i]] = m; // colonnes
  const t = a + e + i;
  let q: Quat;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(f - h) / s, (g - c) / s, (b - d) / s, s / 4]; }
  else if (a > e && a > i) { const s = Math.sqrt(1 + a - e - i) * 2; q = [s / 4, (d + b) / s, (g + c) / s, (f - h) / s]; }
  else if (e > i) { const s = Math.sqrt(1 + e - a - i) * 2; q = [(d + b) / s, s / 4, (h + f) / s, (g - c) / s]; }
  else { const s = Math.sqrt(1 + i - a - e) * 2; q = [(g + c) / s, (h + f) / s, s / 4, (b - d) / s]; }
  const l = Math.hypot(...q);
  return q.map((x) => x / l) as Quat;
}
export function fromQuat([x, y, z, w]: Quat): Basis {
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
    [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
    [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  ];
}
/** Le milieu de l'avant-bras tourne deux fois moins que la main. `fore` : repère de l'avant-bras (x = le pli du
 * coude), `hand` : celui de la main (x = la paume). La paume va du pli (supination) vers l'intérieur du corps puis l'arrière (pronation), jamais à l'envers. */
export function halfTwist(fore: Basis, hand: Basis, side: 1 | -1): Basis {
  // La main redressée dans l'axe de l'avant-bras (un poignet cassé à 90°, en pompe, ne compte pas comme torsion).
  const [f, d] = [fore[1], hand[1]], k = cross(d, f), c = dot(d, f);
  const palm = c < -0.999 ? hand[0] : add(add(hand[0], cross(k, hand[0])), mul(cross(k, cross(k, hand[0])), 1 / (1 + c)));
  const p = orth(palm, fore[1], fore[0]);
  let a = Math.atan2(dot(p, fore[2]) * side, dot(p, fore[0]));
  if (a < -1.2) a += 2 * Math.PI;
  const h = (a / 2) * side;
  return frame(fore[1], add(mul(fore[0], Math.cos(h)), mul(fore[2], Math.sin(h))));
}
