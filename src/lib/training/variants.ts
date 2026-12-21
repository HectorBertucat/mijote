// Les variantes d'un exercice : chaque cran de son échelle de progression a sa figure et son tempo. « Pause 3 s
// en bas » tient vraiment 3 s, « 1,5 rep » fait sa demi-remontée, « pieds sur le canapé » les y pose : la figure,
// la courbe, les bips et la durée de la série suivent le cran choisi, sur le site comme dans l'app.
// Un cran sans variante (« 45 s ») garde la figure de base ; un programme dont l'échelle a été récrite aussi.
// Module pur, vérifié par motion-check.ts dans les tests.
import { both, DEPTH, HIPS_HANDS, HORNS, legs, PUSH, TOGETHER, type Arm3, type Depth, type Hints } from "./depth";
import { feet, G, GOBLET, hornsBell, hangBell, HIPS, lying, MOTIONS, plank, sitting, stand } from "./figures";
import { LIBRARY } from "./library";
import type { HeldGear, Key, Motion, Prop } from "./motion";
import type { Exercise } from "./program";
import { mix, mixConstraints, type Angles, type Constraints } from "./skeleton";

export interface Figure { motion: Motion; depth: Depth }
type Make = (f: Figure) => Figure;

// ---------- Changer le tempo ----------

/** Durées de certaines étapes (par numéro). */
const tempo = (durs: Record<number, number>): Make => ({ motion, depth }) => ({ depth, motion: { ...motion, steps: motion.steps.map((s, i) => (durs[i] != null ? { ...s, dur: durs[i], count: durs[i] >= 1 } : s)) } });
/** Un temps d'arrêt après l'étape `after` (ou plus long, s'il existe déjà). */
const hold = (after: number, dur: number, label = "Tiens"): Make => ({ motion, depth }) => {
  const s = motion.steps, next = s[after + 1];
  if (next && next.to === s[after].to) return tempo({ [after + 1]: dur })({ motion, depth });
  return { depth, motion: { ...motion, steps: [...s.slice(0, after + 1), { to: s[after].to, dur, label, count: true }, ...s.slice(after + 1)] } };
};
/** « 1,5 rep » : après la position dure, on fait la moitié du chemin, on y revient, puis on finit. */
const oneAndHalf = (hard: number, words: [string, string] = ["À moitié", "Redescends"]): Make => ({ motion: m, depth: d }) => {
  const [a, b] = [m.keys[0], m.keys[1]];
  const bell = a.bell && b.bell ? { hand: a.bell.hand, dx: (a.bell.dx + b.bell.dx) / 2, dy: (a.bell.dy + b.bell.dy) / 2 } : null;
  const mid: Key = { a: mix(a.a, b.a, 0.5), c: mixConstraints(a.c, b.c, 0.5), bell };
  // Les poses restent rangées du départ à la position dure : la bille du rythme s'arrête à mi-hauteur.
  const to = (i: number) => (i === 1 ? 2 : i);
  const steps = m.steps.map((s) => ({ ...s, to: to(s.to) }));
  let at = steps.findIndex((s) => s.to === to(hard));
  while (steps[at + 1]?.to === to(hard)) at++;
  steps.splice(at + 1, 0, { to: 1, dur: 0.8, label: words[0] }, { to: to(hard), dur: 1, label: words[1] });
  const keys = d.keys ? [d.keys[0], undefined, d.keys[1]].map((k, i) => k ?? (i === 1 ? half(d.keys![0], d.keys![1]) : {})) : undefined;
  return { motion: { ...m, keys: [a, mid, b], steps }, depth: { ...d, ...(keys ? { keys } : {}) } };
};
const avg = (x: unknown, y: unknown): unknown => (typeof x === "number" && typeof y === "number" ? (x + y) / 2 : Array.isArray(x) && Array.isArray(y) ? x.map((v, i) => avg(v, y[i])) : x && y && typeof x === "object" && typeof y === "object" ? Object.fromEntries([...new Set([...Object.keys(x), ...Object.keys(y)])].map((k) => [k, avg((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k])]).filter(([, v]) => v !== undefined)) : (x ?? y));
const half = (a: Hints | undefined, b: Hints | undefined) => (avg(a ?? {}, b ?? {}) ?? {}) as Hints;

// ---------- Changer la pose ----------

const angles = (o: Partial<Angles>, only?: number): Make => ({ motion, depth }) => ({ depth, motion: { ...motion, keys: motion.keys.map((k, i) => (only == null || only === i ? { ...k, a: { ...k.a, ...o } } : k)) } });
const poses = (keys: Key[], more: Partial<Motion> = {}): Make => ({ motion, depth }) => ({ depth, motion: { ...motion, keys, ...more } });
const fixed = (ik: Constraints["ik"], drop: (keyof NonNullable<Constraints["ik"]>)[] = []): Make => ({ motion, depth }) => ({
  depth,
  motion: { ...motion, keys: motion.keys.map((k) => { const all = { ...k.c.ik, ...ik }; for (const d of drop) delete all[d]; return { ...k, c: { ...k.c, ik: all } }; }) },
});
const noBell: Make = ({ motion, depth }) => ({ depth, motion: { ...motion, keys: motion.keys.map((k) => ({ ...k, bell: null })) } });
const bell = (b: Key["bell"], how: "one" | "both" = "both"): Make => ({ motion, depth }) => ({ depth: { ...depth, bell: how }, motion: { ...motion, keys: motion.keys.map((k) => ({ ...k, bell: b })) } });
const gear = (...g: HeldGear[]): Make => ({ motion, depth }) => ({ depth, motion: { ...motion, gear: g } });
const props = (list: Prop[], sizes?: Depth["props"]): Make => ({ motion, depth }) => ({ motion: { ...motion, props: list }, depth: { ...depth, props: sizes } });
/** Des indications de profondeur en plus : partout, et par pose. */
const deep = (all: Hints, more: Partial<Depth> = {}, keys?: Hints[]): Make => ({ motion, depth }) => ({ motion, depth: { ...depth, ...more, all: { ...depth.all, ...all }, ...(keys ? { keys } : {}) } });
const like = (id: string): Make => () => ({ motion: MOTIONS[id], depth: DEPTH[id] ?? {} });
const all = (...list: Make[]): Make => (f) => list.reduce((x, m) => m(x), f);

const CHAIR = (x: number, y = 150, back: "left" | "right" = "left"): Prop => ({ kind: "chair", x, y, w: 36, h: 186 - y, back });
const FIST: Arm3 = { abd: 8, foreOut: 2, grip: 0.95 };
const REST: Arm3 = { abd: 10, foreOut: 4, grip: 0.3 };
const HUG: Arm3 = { hold: [16, -20, 7], pole: [-0.3, -0.8, 0.8], palm: [-1, 0, 0], dir: [0.1, 0.5, -1], grip: 0.3 };
const GOBLET_ARMS = all(angles(GOBLET), bell(hornsBell), deep({ ...both(HORNS), bell: [0.12, -1, 0] }));
const BAG = all(angles(GOBLET), gear({ kind: "bag", at: "chest" }), deep(both(HUG)));

/** Pieds posés sur le canapé : le corps à plat, puis la poitrine plus bas que les pieds. */
const feetUp: Make = all(
  poses([84, 101].map((t) => ({ a: plank(t, 0), c: { anchor: "toeN" as const, at: [36, 149] as [number, number], ik: { handN: { at: [164, G] as [number, number], bend: -1 as const }, handF: { at: [162, G] as [number, number], bend: -1 as const } } } }))),
  props([{ kind: "sofa", x: 2, y: 151, w: 44, h: 35 }], [{ half: 40 }]),
  deep({ ...both({ ...PUSH, hand: [158, 3.6, 23] }) }, { view: [36, 14] }, [{}, {}]),
);

/** Planche latérale : genoux au sol (tibias en arrière), ou jambe du dessus levée. */
const kneePlank: Make = deep(
  {
    ...DEPTH.plank.all,
    nearLeg: { ankle: [70, 5, -38], pole: [-1, 0, 0], foot: [0, 0, -1], instep: [-1, 0, 0] },
    farLeg: { ankle: [70, 14, -36], pole: [-1, 0, 0], foot: [0, 0, -1], instep: [-1, 0, 0] },
  },
  {},
  [{ root: [108, 28, 0], pitch: -5 }, { root: [107, 33, 0], pitch: -10 }],
);
const topLeg: Make = all(angles({ thighF: -104, shinF: -104 }), deep({ ...DEPTH.plank.all, farLeg: { ankle: [37, 50, 2], foot: [0, 0.05, 1] } }));

const oneArmRow: Make = all(
  angles({ torso: 62, neck: -8, upperF: 6, foreF: 16, thighF: 14, shinF: -2 }),
  fixed({}, ["handF"]),
  props([]),
  deep({ far: { hold: [14, -36, 12], pole: [-0.6, 0.2, 0.9], palm: [-1, 0, -0.4], dir: [0.3, -1, -0.2], grip: 0.2 } }),
);

const wall = (x: number): Prop => ({ kind: "door", x, y: -14, w: 6, h: 200, back: "right" });
const onKnees = (t: number): Key => ({ a: { ...plank(t, 0), shinN: -112, shinF: -112, footN: 160, footF: 160 }, c: { anchor: "kneeN", at: [58, 180], ik: { handN: { at: [134, G], bend: -1 }, handF: { at: [132, G], bend: -1 } } } });
const incline = (hand: [number, number], h: number): Make => all(fixed({ handN: { at: hand, bend: -1 }, handF: { at: [hand[0] - 2, hand[1]], bend: -1 } }), deep(both({ hand: [hand[0] - 4, h, 22], pole: [-0.75, -0.1, 0.7], palm: [0, -1, 0], dir: [1, 0, -0.05], grip: 0 })));

const SEAT = CHAIR(62, 148);
const bridgeKeys = (feetX: number, one: boolean): Key[] =>
  [{ torso: 62, neck: 0 }, { torso: 94, neck: 0 }].map((o) => ({
    a: lying({ ...o, upperN: 20, foreN: -60, upperF: 18, foreF: -62, ...(one ? { thighF: -112, shinF: -112 } : {}) }),
    c: { anchor: "shoulder", at: [142, 146], ik: { ankleN: { at: [feetX, G], bend: -1 }, ...(one ? {} : { ankleF: { at: [feetX - 2, G], bend: -1 } }) } },
  }));
const hipThrust = (one: boolean): Make => all(
  poses(bridgeKeys(56, one), { props: [CHAIR(130, 154, "right")] }),
  deep({ ...both({ hold: [12, -38, 13], pole: [-0.4, 0, 1], palm: [-1, 0, 0], dir: [0, -1, -0.3], grip: 0.2 }), dy: -1 }, { props: [{ half: 24 }], keys: undefined, view: [26, 12] }, [{}, {}]),
);

/** Les variantes, cran par cran (null : la figure de base). */
export const VARIANTS: Record<string, (Make | null)[]> = {
  goblet: [null, tempo({ 1: 3 }), oneAndHalf(1), null],
  row: [null, tempo({ 1: 2, 2: 3 }), oneAndHalf(1, ["À moitié", "Remonte"]), oneArmRow],
  rowPause: [null, null, oneAndHalf(1, ["À moitié", "Remonte"]), oneArmRow],
  pushup: [null, tempo({ 0: 3 }), hold(0, 1, "Tiens en bas"), feetUp, all(feetUp, tempo({ 0: 3 }))],
  rdl: [
    // L'orteil de la jambe libre reste au sol, derrière.
    all(fixed({ ankleF: { at: [66, 178], bend: 1 } }), angles({ footF: -40 }), deep({ farLeg: { z: 9, yaw: 0, foot: [0.75, -0.6, 0] } }, {}, [{}, {}])),
    null, tempo({ 0: 3, 1: 1 }), oneAndHalf(1),
  ],
  curl: [null, ...[2, 3].map((d) => all(angles({ upperF: 0, foreF: 6 }), tempo({ 1: d }), deep({ near: { ...FIST, pronate: -0.9 }, far: REST }, { bell: "one", works: "near" }, [{}, {}])))],
  triceps: [
    null,
    all(({ motion, depth }) => ({ depth, motion: { ...motion, keys: motion.keys.map((k) => ({ ...k, a: { ...sitting(), upperN: k.a.upperN, foreN: k.a.foreN, upperF: k.a.upperF, foreF: k.a.foreF }, c: { anchor: "ankleN" as const, at: [130, G] as [number, number] } })) } }), props([SEAT], [{ half: 21 }]), deep(legs({ z: 13, yaw: 8 }))),
    tempo({ 1: 3 }),
    all(angles({ upperF: 0, foreF: 6 }), deep({ near: { abd: 2, foreOut: -10, grip: 0.95 }, far: REST }, { bell: "one", works: "near" }, [{}, { near: { abd: 2, foreOut: 2, grip: 0.95 } }])),
  ],
  bulgare: [all(noBell, angles(HIPS), deep(both(HIPS_HANDS))), null, tempo({ 0: 3 }), oneAndHalf(1), null],
  floorpress: [
    null, tempo({ 2: 3 }), oneAndHalf(1, ["À moitié", "Repousse"]),
    // Hanches levées : le pont fessier tient pendant toute la série.
    all(({ motion, depth }) => ({ depth, motion: { ...motion, keys: motion.keys.map((k) => ({ ...k, a: { ...k.a, torso: 114, neck: -24 }, c: { anchor: "shoulder" as const, at: [130, 177] as [number, number], ik: { ankleN: { at: [48, G] as [number, number], bend: -1 as const }, ankleF: { at: [46, G] as [number, number], bend: -1 as const } } } })) } })),
  ],
  press: [
    null,
    all(({ motion, depth }) => ({ depth, motion: { ...motion, keys: motion.keys.map((k) => ({ ...k, a: { ...k.a, torso: 1, thighN: 0, shinN: -90, thighF: 0, shinF: -90, footN: 180, footF: 180 }, c: { anchor: "kneeN" as const, at: [104, 181] as [number, number] } })) } }), deep(legs({ z: 11, yaw: 0, dy: 0 }))),
    tempo({ 2: 3 }),
    all(({ motion, depth }) => ({ depth, motion: { ...motion, keys: motion.keys.map((k) => ({ ...k, bell: { hand: "handN" as const, dx: 1, dy: -10 } })) } }), deep({}, {}, [{ bell: [0.05, 1, 0.05] }, { bell: [0, 1, 0], near: { abd: 2, foreOut: 0, grip: 0.95 } }])),
  ],
  swing: [null, ...[1, 2].map(() => deep({ near: { ...TOGETHER, foreOut: -20, pronate: 0.9 }, far: { abd: 26, foreOut: 24, grip: 0.3 } }, { bell: "one", works: undefined }, [{}, { head: -24, flex: -4, near: { ...TOGETHER, abd: -4, foreOut: -20, pronate: 0.9 } }, {}])), null],
  deadbug: [null, all(angles({ upperN: 178, foreN: 178 }), bell({ hand: "handN", dx: 0, dy: -10 }), deep({ ...both({ abd: -4, foreOut: -14, grip: 0.9 }), bell: [1, 0, 0] })), tempo({ 0: 4, 2: 4 })],
  plank: [kneePlank, null, null, topLeg],

  jBridge: [
    null, gear({ kind: "miniband" }),
    ...[0, 1, 2].map((i) => (i === 1 ? like("bwBridge") : all(
      ({ motion, depth }: Figure) => ({ depth, motion: { ...motion, keys: motion.keys.map((k, n) => ({ ...k, c: { ...k.c, ik: { ...k.c.ik, handN: { at: (n ? [97, 143] : [92, 163]) as [number, number], bend: 1 as const }, handF: { at: (n ? [95, 143] : [90, 163]) as [number, number], bend: 1 as const } } }, bell: { hand: "handN" as const, dx: -8, dy: -5 } })) } }),
      deep({ ...both({ hold: [8, -43, 8], pole: [-0.2, 0.1, 1], palm: [0, -0.2, -1], dir: [0.1, -1, 0], grip: 0.9 }), bell: [0.3, -1, 0] }, { bell: "both" }),
    ))),
  ],
  jBandRow: [null, null, tempo({ 1: 2 }), null],
  jBoxSquat: [
    null, GOBLET_ARMS,
    all(props([{ kind: "chair", x: 62, y: 160, w: 36, h: 26 }], [{ half: 20 }]), angles({ torso: 34, thighN: 99, shinN: -34, thighF: 97, shinF: -32 }, 1)),
    like("bwSquat"), all(like("bwSquat"), tempo({ 1: 2 })),
  ],
  jInclinePush: [
    all(poses([13, 23].map((t) => ({ a: { ...plank(t, 0), footN: -10, footF: -10 }, c: { anchor: "toeN" as const, at: [104, 185] as [number, number], ik: { handN: { at: [166, 66] as [number, number], bend: -1 as const }, handF: { at: [164, 66] as [number, number], bend: -1 as const } } } }))), props([wall(169)], [{ half: 46 }]), deep(both({ hand: [161, 122, 20], pole: [-0.6, -0.6, 0.5], palm: [1, 0, 0], dir: [0, 1, 0], grip: 0 }), { view: [-30, 10] }, [{ head: -4 }, { head: -4 }])),
    null, null,
    all(incline([172, 150], 41.6), props([{ kind: "bench", x: 156, y: 152, w: 42, h: 34 }], [{ half: 40 }]), ({ motion, depth }) => ({ depth, motion: { ...motion, keys: motion.keys.map((k, i) => ({ ...k, a: plank(i ? 68 : 58, 0) })) } })),
    all(poses([53, 74].map(onKnees)), props([]), deep({ ...both({ ...PUSH, hand: [128, 3.6, 22] }), ...legs({ z: 9, yaw: 0 }) }, { view: [36, 14] }, [{}, {}])),
  ],
  jLatWalk: [null, null, null, null],
  jPlank: [kneePlank, null, null, topLeg],
  jRevLunge: [null, null, all(angles({ upperN: 2, foreN: 6, upperF: 0, foreF: 4 }), gear({ kind: "dumbbell", hands: ["handN", "handF"] }), deep(both(FIST))), GOBLET_ARMS, all(like("bulgare"), GOBLET_ARMS)],
  jSeatedPress: [null, tempo({ 1: 3 }), null, all(({ motion, depth }) => ({ depth, motion: { ...motion, props: [], keys: motion.keys.map((k) => ({ ...k, a: stand({ upperN: k.a.upperN, foreN: k.a.foreN, upperF: k.a.upperF, foreF: k.a.foreF }), c: feet() })) } }), deep(legs({ z: 12, yaw: 8 }), { props: [] }))],
  jRdl: [noBell, null, null, like("rdl"), null],
  jRow: [null, all(gear(), bell(hangBell, "one")), all(gear(), bell(hangBell, "one"), tempo({ 1: 2 })), all(gear(), bell(hangBell, "one"), tempo({ 2: 3 }))],
  jDeadbug: [
    // Débutant : le pied descend effleurer le sol, genou plié.
    angles({ thighF: 212, shinF: -52 }, 1), null, tempo({ 0: 4, 2: 4 }),
    gear({ kind: "dumbbell", hands: ["handN", "handF"] }),
  ],
  jSideLeg: [null, null, null, tempo({ 1: 3 })],

  bwSquat: [null, tempo({ 1: 3 }), oneAndHalf(1), BAG],
  bwSplit: [null, tempo({ 0: 3 }), tempo({ 1: 2 }), BAG],
  bwRdl: [
    null, null,
    all(angles({ upperN: 88, foreN: 90, upperF: 86, foreF: 88 }), deep(both({ abd: 2, foreOut: -4, grip: 0.1 }))),
    all(gear({ kind: "bag", at: "handF" }), deep({ far: { abd: 4, grip: 0.95, pronate: 0.5 } })),
  ],
  bwTableRow: [
    // La serviette autour d'une poignée de porte : debout, penché en arrière, pieds près de la porte.
    all(
      poses([-20, -8].map((t) => ({ a: { torso: t, neck: 0, thighN: -t, shinN: -t, thighF: -t - 1, shinF: -t - 1, upperN: 60, foreN: 60, upperF: 58, foreF: 58 }, c: { anchor: "ankleN" as const, at: [132, G] as [number, number], ik: { handN: { at: [134, 88] as [number, number], bend: -1 as const }, handF: { at: [133, 88] as [number, number], bend: -1 as const } } } })), { props: [wall(152)] }),
      deep({ ...both({ hand: [133, 101, 8], pole: [-0.9, -0.5, 0.5], palm: [0, 0, -1], dir: [1, 0, 0], grip: 0.9 }), ...legs({ z: 11, yaw: 5 }) }, { supine: false, near: "R", view: [-34, 10], props: [{ half: 44 }] }),
    ),
    null, tempo({ 1: 2 }),
    fixed({ ankleN: { at: [6, G], bend: -1 }, ankleF: { at: [4, G], bend: -1 } }),
    all(({ motion, depth }) => ({ depth, motion: { ...motion, props: [...(motion.props ?? []), CHAIR(-8, 158, "left")], keys: motion.keys.map((k, i) => ({ ...k, a: { ...k.a, torso: i ? 90 : 104 }, c: { ...k.c, ik: { ...k.c.ik, ankleN: { at: [4, 151] as [number, number], bend: -1 as const }, ankleF: { at: [2, 151] as [number, number], bend: -1 as const } } } })) } }), ({ motion, depth }) => ({ motion, depth: { ...depth, props: [...(depth.props ?? []), { half: 20 }] } })),
  ],
  bwPike: [
    null,
    all(poses([134, 154].map((t, i) => ({ a: { ...plank(0, 0), torso: t, neck: 0, thighN: -31 + i * 2, shinN: -31 + i * 2, thighF: -33 + i * 2, shinF: -33 + i * 2, footN: -46, footF: -46 }, c: { anchor: "toeN" as const, at: [58, 185] as [number, number], ik: { handN: { at: [140, G] as [number, number], bend: -1 as const }, handF: { at: [138, G] as [number, number], bend: -1 as const } } } })))),
    tempo({ 1: 1 }),
    all(
      poses([146, 166].map((t, i) => ({ a: { ...plank(0, 0), torso: t, neck: 0, thighN: -62 + i * 4, shinN: -62 + i * 4, thighF: -64 + i * 4, shinF: -64 + i * 4, footN: -60, footF: -60 }, c: { anchor: "toeN" as const, at: [36, 150] as [number, number], ik: { handN: { at: [140, G] as [number, number], bend: -1 as const }, handF: { at: [138, G] as [number, number], bend: -1 as const } } } }))),
      props([CHAIR(10, 152)], [{ half: 21 }]),
    ),
  ],
  bwDip: [
    null, fixed({ ankleN: { at: [133, G], bend: 1 }, ankleF: { at: [131, G], bend: 1 } }), tempo({ 0: 3 }),
    ({ motion, depth }) => ({ motion: { ...motion, props: [...(motion.props ?? []), CHAIR(126, 153, "right")], keys: motion.keys.map((k) => ({ ...k, c: { ...k.c, ik: { ...k.c.ik, ankleN: { at: [142, 147] as [number, number], bend: 1 as const }, ankleF: { at: [140, 147] as [number, number], bend: 1 as const } } } })) }, depth: { ...depth, props: [...(depth.props ?? []), { half: 21 }] } }),
  ],
  bwBridge: [null, tempo({ 1: 3 }), hipThrust(false), all(hipThrust(true), tempo({ 1: 2 }))],
};

const cache = new Map<string, Figure>();

/** La figure d'un exercice de la bibliothèque à un cran de son échelle. */
export function libraryFigure(ex: string, level = 0): Figure | null {
  const motion = MOTIONS[ex];
  if (!motion) return null;
  const make = VARIANTS[ex]?.[level] ?? null;
  const key = make ? `${ex}:${level}` : ex;
  const hit = cache.get(key);
  if (hit) return hit;
  const base: Figure = { motion, depth: DEPTH[ex] ?? {} };
  const out = make ? make(base) : base;
  cache.set(key, out);
  return out;
}

type Prog = { motions?: Record<string, Motion>; exercises?: Record<string, Exercise> } | null | undefined;

/** Le cran dont la figure s'applique : 0 si l'échelle du programme n'est plus celle de la bibliothèque. */
export function figureLevel(p: Prog, ex: string, level: number): number {
  const own = p?.exercises?.[ex]?.ladder;
  return own && own[level] !== LIBRARY[ex]?.ladder[level] ? 0 : level;
}

/** La figure d'un exercice : celle du programme (exercice inventé), sinon celle de la bibliothèque à ce cran. */
export function figureOf(p: Prog, ex: string, level = 0): Figure | null {
  const own = p?.motions?.[ex];
  return own ? { motion: own, depth: {} } : libraryFigure(ex, figureLevel(p, ex, level));
}
export const motionOf = (p: Prog, ex: string, level = 0): Motion | null => figureOf(p, ex, level)?.motion ?? null;

/** La figure de repli du rythme guidé : la planche. */
export const GUIDE_FALLBACK = "jPlank";

/** L'id de la figure qui rythme une série : celle de l'exercice, sinon la planche (un programme a toujours ses
 * figures ; filet de sécurité). L'API de l'app la donne pour que l'app dessine la même courbe que le site. */
export function guideFigureId(p: Prog, ex: string): string {
  return motionOf(p, ex) ? ex : GUIDE_FALLBACK;
}

/** La figure qui rythme une série (voir `guideFigureId`), au cran choisi. Le site et l'API de l'app en tirent la même durée de répétition. */
export function guideMotion(p: Prog, ex: string, level = 0): Motion {
  return motionOf(p, ex, level) ?? MOTIONS[GUIDE_FALLBACK];
}
