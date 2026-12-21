// La profondeur des figures 3D, exercice par exercice : ce qu'un dessin de profil ne dit pas (écart des pieds et
// des mains, coudes, prise, regard, point de vue). Un exercice absent d'ici (inventé par l'IA) a des valeurs
// raisonnables : pieds sous les hanches, bras parallèles. Module pur, lu par pose3d.ts.
// Côtés : `near` = le côté proche du dessin (la main N, le pied N), `far` l'autre.
import type { V3 } from "./quat";

export interface Arm3 {
  /** Bras libre : angle vers l'extérieur du bras et de l'avant-bras (degrés). */
  abd?: number;
  /** Bras libre : quelques degrés de plus vers l'avant (la charge passe devant les cuisses). */
  fwd?: number;
  foreOut?: number;
  /** Poignet posé à un endroit du monde : [x du dessin, hauteur, écart au milieu]. */
  hand?: V3;
  /** Poignet tenu devant le buste, depuis le milieu des épaules : [avant, haut, extérieur]. */
  hold?: V3;
  /** Où pointe le coude : [avant, haut, extérieur]. */
  pole?: V3;
  poleChest?: boolean;
  /** Où regarde la paume, et où pointent les doigts (mêmes axes que `hand` ou `hold`). */
  palm?: V3;
  dir?: V3;
  /** Bras libre : 0 = paume vers le corps, 1 = vers l'arrière (bras pendant), −1 = vers l'avant. */
  pronate?: number;
  /** 0 = main ouverte, 1 = poing fermé. */
  grip?: number;
  shrug?: number;
  reach?: number;
}
export interface Leg3 {
  /** Écart du pied au milieu, pointe vers l'extérieur (degrés), genou vers l'extérieur. */
  z?: number;
  yaw?: number;
  out?: number;
  dx?: number;
  dy?: number;
  ankle?: V3;
  pole?: V3;
  foot?: V3;
  instep?: V3;
}
export interface Hints {
  /** Milieu des hanches, s'il ne vient pas du dessin : [x du dessin, hauteur, écart]. */
  root?: V3;
  dx?: number; dy?: number; dz?: number;
  pitch?: number; yaw?: number; roll?: number;
  /** Dos arrondi (+) ou creusé (−), torsion, inclinaison sur le côté ; tête vers le bas (+). */
  flex?: number; twist?: number; side?: number; head?: number;
  near?: Arm3; far?: Arm3; nearLeg?: Leg3; farLeg?: Leg3;
  /** Où pend la boule de la kettlebell depuis la poignée, dans le repère du buste. */
  bell?: V3;
}
export interface Depth {
  all?: Hints;
  keys?: Hints[];
  supine?: boolean;
  /** Le dessin est une vue de face (planche latérale, pas chassés) : la personne nous regarde. */
  frontal?: boolean;
  /** Quel côté du corps est le côté proche du dessin (par défaut : le droit, le gauche sur le dos). */
  near?: "R" | "L";
  /** Le côté qui travaille, pour un exercice à un côté (sinon : les deux). */
  works?: "near" | "far";
  /** Le geste change de côté à chaque répétition (dead bug) : une sur deux se voit en miroir. */
  alternate?: boolean;
  /** Kettlebell tenue à une main (par défaut) ou à deux. */
  bell?: "one" | "both";
  props?: ({ half?: number; dx?: number; dy?: number; kind?: string } | null)[];
  /** Le meilleur point de vue : tour autour de la personne (0 = de profil, 90 = de face, −90 = de dos), hauteur. */
  view?: [number, number];
}

export const both = (a: Arm3): Pick<Hints, "near" | "far"> => ({ near: a, far: a });
export const legs = (l: Leg3): Pick<Hints, "nearLeg" | "farLeg"> => ({ nearLeg: l, farLeg: l });

/** Kettlebell par les cornes, contre le sternum. */
export const HORNS: Arm3 = { hold: [15, -10, 5.5], pole: [0.1, -1, 0.35], palm: [0, 0.1, -1], dir: [0.35, 1, -0.1], grip: 0.9 };
const SQUAT = legs({ z: 15, yaw: 18, out: 0.55 });
export const HIPS_HANDS: Arm3 = { hold: [3, -40, 15], pole: [-0.5, 0, 1], palm: [0.2, 0, -1], dir: [0.7, -0.6, -0.3], grip: 0.2 };
const FLOOR_HAND = (x: number, z: number, pole: V3): Arm3 => ({ hand: [x, 3.6, z], pole, palm: [0, -1, 0], dir: [1, 0, -0.08], grip: 0 });
export const PUSH: Arm3 = FLOOR_HAND(143, 23, [-0.75, 0.2, 0.75]);
/** Allongé : les mains à plat le long du corps. */
export const BESIDE = (x: number): Arm3 => ({ hand: [x, 3.8, 25], pole: [0.1, 0.5, 1], palm: [0, -1, 0], dir: [-1, 0, 0], grip: 0 });
/** À deux mains au bout des bras tendus (swing) ou pliés (curl) : les avant-bras convergent. */
export const TOGETHER: Arm3 = { abd: 2, foreOut: -27, grip: 0.95 };

/** Planche latérale : appui sur l'avant-bras gauche, face à nous, l'autre bras vers le plafond. */
const SIDE_PLANK: Depth = {
  frontal: true, near: "L", works: "near", view: [12, 10],
  all: {
    near: { hand: [152, 3.5, 24], pole: [0.1, -1, -0.4], palm: [0, -1, 0], dir: [0.1, 0, 1], grip: 0.2 },
    far: { abd: 0, pole: [-1, 0, 0], grip: 0.1 },
    nearLeg: { ankle: [31, 5, -3], foot: [0, 0.05, 1] },
    farLeg: { ankle: [31, 14, 2], foot: [0, 0.05, 1] },
  },
  keys: [{ root: [107, 32, 0], pitch: -1 }, { root: [106.5, 37.5, 0], pitch: -4 }],
};
const DEADBUG: Depth = { supine: true, alternate: true, view: [28, 20], all: { ...both({ abd: 2, grip: 0.1 }), ...legs({ z: 10 }) } };
const ROW: Depth = {
  view: [-28, 16], works: "near", props: [{ half: 34, dx: 4 }],
  all: { flex: -4, head: -14, near: { abd: 6, foreOut: 0, grip: 0.95 }, far: { hand: [154, 47.5, 15], pole: [-0.8, 0.1, 0.5], palm: [0, -1, 0], dir: [1, 0, 0], grip: 0 }, ...legs({ z: 11, yaw: 5 }) },
  keys: [{ twist: 0 }, { twist: 5, near: { abd: 12, foreOut: 3, grip: 0.95, reach: -6 } }],
};
const RDL1: Depth = { view: [-22, 10], works: "near", all: { flex: -5, head: -12, near: { abd: 8, foreOut: 0, grip: 0.3 }, far: { abd: 2, grip: 0.95, pronate: 0.5 }, nearLeg: { z: 5, yaw: 3 }, farLeg: { z: 9, yaw: 0, foot: [0.95, -0.1, 0] } }, keys: [{}, { farLeg: { z: 9, yaw: 0, foot: [-0.25, -0.97, 0] } }] };
export const SPLIT = legs({ z: 9, yaw: 3, out: 0.12 });
const TABLE_HAND: Arm3 = { hand: [119, 62, 21], pole: [-0.5, -0.8, 0.5], palm: [1, -0.3, 0], dir: [0.45, 0.9, 0], grip: 0.75 };

export const DEPTH: Record<string, Depth> = {
  goblet: { bell: "both", view: [38, 8], all: { ...both(HORNS), ...SQUAT, bell: [0.12, -1, 0] }, keys: [{}, { head: -18, ...both({ ...HORNS, pole: [0.2, -1, 0.1] }) }] },
  bulgare: { bell: "both", view: [30, 8], works: "near", props: [{ half: 45 }], all: { ...both(HORNS), ...SPLIT, bell: [0.12, -1, 0] } },
  rdl: RDL1,
  swing: {
    bell: "both", view: [30, 8],
    all: { ...both({ ...TOGETHER, pronate: 0.9 }), ...legs({ z: 17, yaw: 14, out: 0.3 }) },
    keys: [{ head: 0 }, { head: -24, flex: -4, ...both({ ...TOGETHER, abd: -4, foreOut: -18, pronate: 0.9 }) }, { head: 0 }],
  },
  row: ROW,
  rowPause: ROW,
  pushup: { view: [40, 14], all: { head: -10, ...both(PUSH), ...legs({ z: 7, yaw: 0 }) }, keys: [{ pitch: -2 }, { pitch: 1 }] },
  floorpress: { supine: true, view: [30, 22], works: "near", all: { near: { abd: 40, foreOut: 0, grip: 0.95, palm: [-1, 0, -0.2] }, far: { ...BESIDE(80), hand: [92, 3.8, 34] }, ...legs({ z: 11, yaw: 4 }), bell: [-0.9, 0.1, 0.45] }, keys: [{}, { near: { abd: 4, foreOut: 0, grip: 0.95, palm: [-1, 0, -0.2] } }] },
  press: {
    view: [48, 6], works: "near",
    all: { near: { abd: 16, foreOut: -8, grip: 0.95 }, far: { abd: 14, foreOut: 6, grip: 0.6 }, ...legs({ z: 12, yaw: 8 }) },
    keys: [{ bell: [0.1, -0.6, 0.8] }, { bell: [-0.75, -0.6, 0.25], near: { abd: 2, foreOut: 0, grip: 0.95, palm: [1, 0, -0.4] } }],
  },
  curl: { bell: "both", view: [36, 6], all: { ...both(TOGETHER), ...legs({ z: 11, yaw: 8 }) }, keys: [both({ ...TOGETHER, fwd: 10 }), both({ ...TOGETHER, fwd: -8 })] },
  triceps: { bell: "both", view: [-32, 10], all: { ...both({ abd: -3, foreOut: -22, grip: 0.95 }), ...legs({ z: 11, yaw: 8 }) } },
  deadbug: DEADBUG,
  jDeadbug: DEADBUG,
  plank: SIDE_PLANK,
  jPlank: SIDE_PLANK,

  jBridge: { supine: true, view: [24, 14], all: { ...both(BESIDE(84)), ...legs({ z: 11, yaw: 4 }) }, keys: [{}, { dy: -5, pitch: 5 }] },
  jBandRow: { view: [-24, 14], all: { ...both({ abd: 6, foreOut: -4, grip: 0.95 }), ...legs({ z: 7, yaw: 3 }) } },
  jBoxSquat: { view: [34, 8], props: [{ half: 20 }], all: { ...both({ abd: 3, grip: 0.1, pronate: 0.6 }), ...legs({ z: 14, yaw: 14, out: 0.45 }) }, keys: [{}, { head: -14 }] },
  jInclinePush: { view: [30, 12], props: [{ half: 50, dx: 6 }], all: { head: -8, ...both({ hand: [168, 50.4, 22], pole: [-0.75, -0.1, 0.7], palm: [0, -1, 0], dir: [1, 0, -0.05], grip: 0 }), ...legs({ z: 7, yaw: 0 }) }, keys: [{}, { pitch: 4 }] },
  jLatWalk: { frontal: true, near: "L", view: [10, 8], all: { dy: -9, pitch: 0, flex: 6, ...both(HIPS_HANDS), ...legs({ yaw: 4, dy: 9.2 }) } },
  jRevLunge: { view: [34, 8], works: "near", all: { ...both(HIPS_HANDS), ...SPLIT } },
  jSeatedPress: { view: [42, 8], props: [{ half: 21 }], all: { ...both({ abd: 34, foreOut: 2, grip: 0.95, palm: [1, 0, 0] }), ...legs({ z: 13, yaw: 8 }) }, keys: [{}, both({ abd: 8, foreOut: -6, grip: 0.95, palm: [1, 0, 0] })] },
  jRdl: { bell: "both", view: [-28, 10], all: { flex: -5, head: -12, ...both({ abd: 0, foreOut: -14, grip: 0.95, pronate: 0.9 }), ...legs({ z: 11, yaw: 5 }) }, keys: [both({ abd: 0, foreOut: -14, fwd: 13, grip: 0.95, pronate: 0.9 }), {}] },
  jRow: ROW,
  jSideLeg: {
    frontal: true, near: "R", works: "near", view: [14, 16],
    all: { root: [84, 19, 0], pitch: -6, side: -4, near: { hand: [120, 4, 27], pole: [-0.2, 0.8, 0.6], palm: [0, -1, 0], dir: [0.6, 0, 0.8], grip: 0 }, far: { hand: [176, 5, 6], pole: [0, -0.2, 1], palm: [0, 1, 0], dir: [1, 0, 0], grip: 0.1 }, farLeg: { ankle: [5, 6.5, 0] } },
  },

  bwSquat: { view: [38, 8], all: { ...both({ abd: 2, grip: 0.05, pronate: 0.8 }), ...SQUAT }, keys: [{}, { head: -18 }] },
  bwSplit: { view: [30, 8], works: "near", props: [{ half: 21 }], all: { ...both(HIPS_HANDS), ...SPLIT } },
  bwRdl: { ...RDL1, all: { ...RDL1.all, far: { abd: 8, foreOut: 0, grip: 0.2 } } },
  bwTableRow: { supine: true, view: [24, 10], props: [{ kind: "table", half: 42 }], all: { ...both(TABLE_HAND), ...legs({ z: 11, yaw: 4 }) } },
  bwPike: { view: [36, 12], all: { ...both({ ...PUSH, hand: [136, 3.6, 21] }), ...legs({ z: 9, yaw: 0 }) } },
  bwDip: { view: [36, 10], props: [{ half: 21, dx: 0 }], all: { ...both({ hand: [60, 46.4, 19], pole: [-1, 0.1, 0.15], palm: [0, -1, 0], dir: [1, 0, 0], grip: 0.35 }), ...legs({ z: 10, yaw: 4 }) } },
  bwBridge: { supine: true, view: [24, 14], works: "near", all: { ...both(BESIDE(84)), ...legs({ z: 10, yaw: 4 }) } },
};
