// Où est chaque muscle sur la peau : des tracés dans des repères simples (autour du buste, de la cuisse, du bras…).
// Chaque point de la peau prend le tracé dont il est le plus « à l'intérieur » ; la distance au bord donne le relief
// et le sillon entre deux muscles. `null` : du relief sans muscle nommé (jambier, dentelé…).
import type { Muscle } from "../../src/lib/training/muscles";

export type Region = "torso" | "thigh" | "shin" | "upper" | "fore";
/** Tracé : [angle en degrés, hauteur]. Angle 0 = devant, 90 = côté extérieur, 180 = derrière, 270 = intérieur.
 * Hauteur : unités au-dessus des hanches pour le buste, part de la longueur (0 → 1) pour un membre. */
export interface Patch { r: Region; m: Muscle | null; p: [number, number][]; /** Angle des fibres (0 = le long du membre). */ f?: number }

export const PATCHES: Patch[] = [
  // Buste, devant
  { r: "torso", m: "pectoraux", f: 65, p: [[4, 31], [20, 28.5], [44, 29.5], [66, 34], [76, 39.5], [62, 44.5], [30, 46.5], [5, 45.5]] },
  { r: "torso", m: "abdos", p: [[3, -4], [3, 7], [34, 7], [30, 2], [14, -4]] },
  { r: "torso", m: "abdos", p: [[3, 8], [3, 14], [33, 14.2], [34, 8]] },
  { r: "torso", m: "abdos", p: [[3, 15], [3, 21], [31, 21.4], [33, 15.2]] },
  { r: "torso", m: "abdos", p: [[3, 22], [3, 28.5], [15, 27.6], [29, 27], [31, 22.4]] },
  { r: "torso", m: "obliques", f: 35, p: [[37, 5], [35, 27], [58, 30], [86, 26], [104, 19], [102, 13], [70, 9], [48, 3]] },
  { r: "torso", m: null, f: 60, p: [[60, 31], [80, 33], [90, 30], [76, 28]] },
  { r: "torso", m: null, f: 60, p: [[70, 35], [88, 37], [94, 33], [80, 33.8]] },
  // Buste, derrière
  { r: "torso", m: "trapezes", f: 60, p: [[178, 24], [166, 33], [148, 40], [124, 45.5], [104, 48.5], [92, 51], [110, 53.5], [140, 57], [178, 60]] },
  { r: "torso", m: null, f: 60, p: [[158, 35.5], [146, 40], [122, 44.5], [110, 41], [128, 37.5]] },
  { r: "torso", m: "dorsaux", f: 35, p: [[176, 13], [176, 23], [163, 32.5], [140, 36], [114, 39.5], [98, 38], [97, 29], [110, 20], [142, 12]] },
  { r: "torso", m: "lombaires", p: [[178, 1], [178, 13], [150, 13], [146, 9], [160, 3]] },
  // Hanches
  { r: "torso", m: "fessiers", f: 40, p: [[177, -1], [168, 6], [146, 8.5], [120, 3], [108, -4], [116, -10], [146, -12.5], [176, -9]] },
  { r: "torso", m: "moyenFessier", p: [[88, 1], [112, 3.5], [140, 9.8], [122, 14], [90, 13.5], [80, 8]] },
  // Cuisse
  { r: "thigh", m: "quadriceps", p: [[-16, 0.14], [22, 0.12], [30, 0.5], [16, 0.82], [-8, 0.82], [-22, 0.5]] },
  { r: "thigh", m: "quadriceps", f: 14, p: [[26, 0.14], [86, 0.18], [100, 0.5], [70, 0.88], [22, 0.86], [34, 0.5]] },
  { r: "thigh", m: "quadriceps", f: -20, p: [[-27, 0.44], [-13, 0.82], [-26, 0.98], [-62, 0.95], [-80, 0.76], [-62, 0.46]] },
  { r: "thigh", m: "adducteurs", f: -20, p: [[-20, 0.12], [-28, 0.4], [-66, 0.43], [-98, 0.66], [-122, 0.42], [-128, 0.12], [-70, 0.04]] },
  { r: "thigh", m: "ischios", f: 6, p: [[176, 0.22], [122, 0.22], [106, 0.5], [112, 0.94], [138, 0.98], [174, 0.62]] },
  { r: "thigh", m: "ischios", f: -6, p: [[184, 0.22], [226, 0.24], [238, 0.6], [236, 0.96], [212, 0.98], [186, 0.62]] },
  // Jambe
  { r: "shin", m: "mollets", p: [[183, 0.03], [235, 0.05], [258, 0.25], [236, 0.5], [204, 0.53], [184, 0.42]] },
  { r: "shin", m: "mollets", p: [[177, 0.03], [125, 0.05], [106, 0.25], [124, 0.45], [158, 0.48], [176, 0.4]] },
  { r: "shin", m: "mollets", p: [[112, 0.49], [160, 0.53], [200, 0.57], [246, 0.54], [218, 0.76], [180, 0.86], [146, 0.76]] },
  { r: "shin", m: null, p: [[6, 0.08], [44, 0.08], [52, 0.45], [24, 0.85], [4, 0.8]] },
  { r: "shin", m: null, p: [[58, 0.1], [98, 0.1], [98, 0.7], [66, 0.8]] },
  // Épaule et bras
  { r: "upper", m: "epaules", f: 8, p: [[-44, 0.02], [-10, -0.22], [52, -0.26], [74, 0.5], [44, 0.36], [-14, 0.2]] },
  { r: "upper", m: "epaules", p: [[56, -0.28], [122, -0.28], [98, 0.56], [80, 0.56]] },
  { r: "upper", m: "epaules", f: -10, p: [[126, -0.28], [196, -0.18], [204, 0.08], [158, 0.28], [104, 0.52]] },
  { r: "upper", m: "biceps", p: [[-56, 0.34], [-34, 0.27], [18, 0.31], [48, 0.48], [46, 0.85], [12, 1], [-30, 0.96], [-62, 0.7]] },
  { r: "upper", m: null, p: [[54, 0.56], [84, 0.62], [76, 0.96], [52, 0.92]] },
  { r: "upper", m: "triceps", p: [[184, 0.16], [250, 0.22], [266, 0.5], [244, 0.82], [206, 0.74], [186, 0.72]] },
  { r: "upper", m: "triceps", p: [[177, 0.24], [140, 0.31], [98, 0.6], [114, 0.84], [152, 0.72], [176, 0.72]] },
  // Avant-bras
  { r: "fore", m: "avantBras", p: [[-82, 0.06], [4, 0.1], [18, 0.6], [0, 0.76], [-60, 0.74], [-94, 0.4]] },
  { r: "fore", m: "avantBras", p: [[18, -0.04], [62, -0.12], [74, 0.3], [42, 0.66], [26, 0.52]] },
  { r: "fore", m: "avantBras", p: [[82, 0], [172, 0.05], [190, 0.45], [150, 0.78], [84, 0.66]] },
];

/** Distance signée d'un point à un polygone (positive à l'intérieur), axes à l'échelle `sx`, `sy`. */
export function inside(p: [number, number][], x: number, y: number, sx: number, sy: number): number {
  let d = Infinity;
  let within = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const ax = (p[j][0] - x) * sx, ay = (p[j][1] - y) * sy, bx = (p[i][0] - x) * sx, by = (p[i][1] - y) * sy;
    const ex = bx - ax, ey = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * ex + ay * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(ax + ex * t, ay + ey * t));
    if (ay > 0 !== by > 0 && 0 < ((bx - ax) * -ay) / (by - ay) + ax) within = !within;
  }
  return within ? d : -d;
}
