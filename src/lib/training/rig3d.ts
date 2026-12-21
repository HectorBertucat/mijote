// Le squelette 3D des figures : os, longueurs et repères, communs au solveur (pose3d.ts), au générateur du
// corps (scripts/corps3d/) et aux écrans qui le dessinent. Unités : celles des figures de profil (skeleton.ts),
// environ 1 cm. Repère : x vers l'avant, y vers le haut, z vers la droite de la personne ; le sol est à y = 0.
// Module pur.
export type Side = "R" | "L";

const SIDED = ["clav", "upper", "fore", "twist", "hand", "fingerA", "fingerB", "thigh", "shin", "foot", "toe"] as const;
export type SidedBone = (typeof SIDED)[number];
export type Bone = "pelvis" | "spine" | "chest" | "neck" | "head" | `${SidedBone}${Side}`;

/** Ordre des os dans le fichier du corps et dans les poses envoyées aux écrans. */
export const BONES3: Bone[] = ["pelvis", "spine", "chest", "neck", "head", ...(["R", "L"] as const).flatMap((s) => SIDED.map((b) => `${b}${s}` as Bone))];

const PARENT: Record<SidedBone, SidedBone | "chest" | "pelvis"> = { clav: "chest", upper: "clav", fore: "upper", twist: "fore", hand: "twist", fingerA: "hand", fingerB: "fingerA", thigh: "pelvis", shin: "thigh", foot: "shin", toe: "foot" };
export const PARENT3: Record<Bone, Bone | null> = Object.fromEntries([
  ["pelvis", null], ["spine", "pelvis"], ["chest", "spine"], ["neck", "chest"], ["head", "neck"],
  ...(["R", "L"] as const).flatMap((s) => SIDED.map((b) => { const p = PARENT[b]; return [`${b}${s}`, p === "chest" || p === "pelvis" ? p : `${p}${s}`]; })),
]) as Record<Bone, Bone | null>;

/** Longueurs et décalages du squelette, les mêmes pour les deux silhouettes : les contacts tombent juste. */
export const K3 = {
  hipZ: 9, // hanche : écart au milieu
  shoulderZ: 17, // épaule : écart au milieu
  shoulderY: 46, // hauteur de l'épaule au-dessus des hanches
  shoulderX: 1, // épaule un peu en avant de l'axe
  thigh: 40,
  shin: 39,
  upper: 26,
  fore: 25.5,
  palm: 8, // du poignet au creux de la main
  ankleH: 6.8, // cheville au-dessus de la plante du pied
  wristH: 3.6, // poignet au-dessus du sol, main à plat
  toeBase: 14, // de la cheville à la base des orteils
} as const;

/** Pivots du buste au repos, depuis le milieu des hanches (z positif : côté droit). */
export const REST3: Partial<Record<Bone, [number, number, number]>> = {
  spine: [-2.2, 9.2, 0],
  chest: [-2.7, 22, 0],
  neck: [0, 55, 0],
  head: [3.4, 64.5, 0],
  clavR: [1.4, 48.5, 2],
  clavL: [1.4, 48.5, -2],
};
