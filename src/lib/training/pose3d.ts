// Figures en 3D : les poses clés et le tempo restent ceux des figures de profil (figures.ts, motion.ts) ; ici, on
// leur donne une largeur. Chaque pose 2D fixe la hauteur du bassin, l'inclinaison du buste, les appuis ; les
// indications de `depth.ts` disent le reste (écart des pieds, coudes, mains sur la kettlebell). Coudes et genoux
// sont calculés (cinématique inverse), les segments gardent leur longueur, les appuis restent au sol.
// Résultat : l'orientation de chaque os, que l'app applique au corps. Module pur.
import { add, compose, cross, dot, frame, halfTwist, len, lerp3, mul, norm, orth, rot, sub, apply, toQuat, type Basis, type Quat, type V3 } from "./quat";
import { type Arm3, type Depth, type Hints, type Leg3 } from "./depth";
import { ease, type Key, type Motion, type Prop } from "./motion";
import { BONES3, K3, REST3, type Bone, type Side } from "./rig3d";
import { mix, mixConstraints, solve, type Skeleton } from "./skeleton";

/** Hauteur du sol dans les figures de profil : une cheville posée (y = 183) est à `ankleH` du sol. */
const FLOOR = 183 + K3.ankleH;

export interface Held { p: V3; q: Quat }
export interface Pose3 {
  /** Milieu des hanches. */
  root: V3;
  /** Orientation de chaque os (repère du monde), dans l'ordre de BONES3. */
  q: Quat[];
  /** Kettlebell : milieu de la poignée, y vers le haut de la poignée, z le long de la barre. */
  bell?: Held;
  joints: Record<Bone, V3>;
}

const lerpAny = (a: unknown, b: unknown, t: number): unknown => {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * t;
  if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => lerpAny(x, b[i], t));
  if (a && b && typeof a === "object" && typeof b === "object") {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = lerpAny((a as Record<string, unknown>)[k] ?? (b as Record<string, unknown>)[k], (b as Record<string, unknown>)[k] ?? (a as Record<string, unknown>)[k], t);
    return out;
  }
  return t < 0.5 ? (a ?? b) : (b ?? a);
};
const merge = (a: Hints | undefined, b: Hints | undefined): Hints => ({ ...a, ...b, near: { ...a?.near, ...b?.near }, far: { ...a?.far, ...b?.far }, nearLeg: { ...a?.nearLeg, ...b?.nearLeg }, farLeg: { ...a?.farLeg, ...b?.farLeg } });

/** Sur le dos ? Déduit du sens où plient les genoux (une figure inventée ne le dit pas). */
export function isSupine(m: Motion): boolean {
  let s = 0;
  for (const k of m.keys) {
    if (Math.abs(k.a.torso) < 60) return false;
    const p = solve(k.a, k.c);
    for (const side of ["N", "F"] as const) {
      const d: [number, number] = [p[`ankle${side}`][0] - p.hip[0], -(p[`ankle${side}`][1] - p.hip[1])];
      const kn: [number, number] = [p[`knee${side}`][0] - p.hip[0], -(p[`knee${side}`][1] - p.hip[1])];
      s += kn[0] * -d[1] + kn[1] * d[0]; // positif : genou du côté « devant » d'une personne sur le ventre
    }
  }
  return s < -40;
}

/** Articulation du milieu d'un membre à deux segments ; la cible est rapprochée si elle est trop loin. */
function bend(root: V3, target: V3, l1: number, l2: number, pole: V3): { mid: V3; end: V3 } {
  const max = (l1 + l2) * 0.9995;
  let d = sub(target, root);
  const l = Math.max(Math.abs(l1 - l2) + 0.5, Math.min(max, len(d)));
  d = norm(d);
  const c = (l1 * l1 + l * l - l2 * l2) / (2 * l1 * l);
  const h = Math.sqrt(Math.max(0, 1 - c * c));
  return { mid: add(root, add(mul(d, l1 * c), mul(orth(pole, d), l1 * h))), end: add(root, mul(d, l)) };
}

/** Une pose : la figure de profil `s` (et sa kettlebell), plus les indications de profondeur. */
export function lift(s: Skeleton, torsoDeg: number, h: Hints, depth: Depth, supine: boolean, bell: { dx: number; dy: number; hand: string } | null): Pose3 {
  const front2 = supine ? -1 : 1; // de quel côté du buste est le ventre, dans le plan de profil
  const near: Side = depth.near ?? (supine ? "L" : "R");
  const P = (p: [number, number], z = 0): V3 => [p[0] - 100, FLOOR - p[1], z];
  const t = ((torsoDeg + (h.pitch ?? 0)) * Math.PI) / 180;
  const up: V3 = [Math.sin(t), Math.cos(t), 0];
  const fwd: V3 = [front2 * Math.cos(t), -front2 * Math.sin(t), 0];
  const right: V3 = [0, 0, front2];
  // Sur le côté (planche latérale, jambe levée) : le plan de profil est vu de face, la personne nous regarde.
  const facing: Basis = depth.frontal ? [[0, 0, 1], up, cross([0, 0, 1], up)] : [fwd, up, right];
  let pelvis: Basis = facing;
  if (h.yaw) pelvis = compose(rot([0, 1, 0], h.yaw), pelvis);
  if (h.roll) pelvis = compose(rot(pelvis[0], h.roll), pelvis);
  const lying = s.hip[1] > 170;
  const root: V3 = h.root ? [h.root[0] - 100, h.root[1], h.root[2]] : add(P(s.hip), [h.dx ?? 0, (h.dy ?? 0) - (lying ? 1.6 : 0), h.dz ?? 0]);
  // Le dos : `flex` (arrondi, réparti), `twist` et `side` entre le bassin et la poitrine.
  const local = (k: number): Basis => compose(rot([0, 0, 1], -(h.flex ?? 0) * k), compose(rot([0, 1, 0], (h.twist ?? 0) * k), rot([1, 0, 0], (h.side ?? 0) * k)));
  const B: Partial<Record<Bone, Basis>> = { pelvis };
  const J: Partial<Record<Bone, V3>> = { pelvis: root };
  const rest = (b: Bone) => REST3[b]!;
  const child = (b: Bone, parent: Bone, off: V3) => { J[b] = add(J[parent]!, apply(B[parent]!, off)); };
  child("spine", "pelvis", rest("spine"));
  B.spine = compose(pelvis, local(0.5));
  child("chest", "spine", sub(rest("chest"), rest("spine")));
  B.chest = compose(pelvis, local(1));
  child("neck", "chest", sub(rest("neck"), rest("chest")));
  const head = h.head ?? 0;
  B.neck = compose(B.chest, rot([0, 0, 1], -head * 0.45));
  child("head", "neck", sub(rest("head"), rest("neck")));
  B.head = compose(B.chest, rot([0, 0, 1], -head));

  const chest = B.chest;
  const palms: Partial<Record<Side, V3>> = {};
  const grips: Partial<Record<Side, Basis>> = {};
  for (const side of ["R", "L"] as Side[]) {
    const isNear = side === near;
    const N = isNear ? "N" : "F";
    const sg = side === "R" ? 1 : -1;
    const lateral = mul(chest[2], sg); // vers l'extérieur
    let arm: Arm3 = (isNear ? h.near : h.far) ?? {};
    const leg: Leg3 = (isNear ? h.nearLeg : h.farLeg) ?? {};

    // ── Jambe
    const hip = add(root, apply(pelvis, [0, 0, sg * K3.hipZ]));
    J[`thigh${side}`] = hip;
    const flat = (v: [number, number]): V3 => [v[0], -v[1], 0];
    const A2 = s[`ankle${N}`], K2 = s[`knee${N}`], T2 = s[`toe${N}`];
    const footDir2: V3 = depth.frontal ? [0, 0, 1] : norm(flat([T2[0] - A2[0], T2[1] - A2[1]]));
    const onToes = !depth.frontal && Math.abs(footDir2[1]) > 0.5 && T2[1] > 178;
    // Vers l'extérieur, sur l'axe z du monde (de face : z vient simplement vers nous).
    const out = depth.frontal ? 1 : Math.sign(pelvis[2][2]) * sg;
    const ankleTarget: V3 = leg.ankle ? [leg.ankle[0] - 100, leg.ankle[1], leg.ankle[2]] : depth.frontal ? add(hip, add(flat([A2[0] - s.hip[0], A2[1] - s.hip[1]]), [leg.dx ?? 0, leg.dy ?? 0, leg.z ?? 0])) : add(P(A2), [leg.dx ?? 0, (leg.dy ?? 0) - (onToes ? 1.8 : 0), out * (leg.z ?? K3.hipZ + 1)]);
    const legDir = norm(sub(ankleTarget, hip));
    // Le devant de la jambe, même hanche fléchie à fond : il tourne avec elle, du ventre vers la tête.
    const flexion = Math.atan2(dot(legDir, pelvis[0]), -dot(legDir, pelvis[1]));
    const straightPole = orth(add(mul(pelvis[0], Math.cos(flexion)), mul(pelvis[1], Math.sin(flexion))), legDir);
    const mid2: [number, number] = [(s.hip[0] + A2[0]) / 2, (s.hip[1] + A2[1]) / 2];
    let bend2 = flat([K2[0] - mid2[0], K2[1] - mid2[1]]);
    // Un genou ne plie jamais vers l'arrière, même si le dessin de profil l'esquisse.
    if (!supine && dot(bend2, straightPole) < 0) bend2 = add(bend2, mul(straightPole, -dot(bend2, straightPole)));
    const kneePole = leg.pole ? leg.pole : depth.frontal ? straightPole : add(add(mul(bend2, 0.12), mul(straightPole, 0.6)), [0, 0, out * (leg.out ?? 0.1) * (0.6 + 0.12 * len(bend2))]);
    const L = bend(hip, ankleTarget, K3.thigh, K3.shin, kneePole);
    J[`shin${side}`] = L.mid;
    J[`foot${side}`] = L.end;
    const thigh = sub(L.mid, hip), shin = sub(L.end, L.mid);
    // Le devant de la cuisse et du tibia : du côté où pointe le genou.
    const kneeOut = add(sub(L.mid, add(hip, mul(norm(sub(L.end, hip)), dot(sub(L.mid, hip), norm(sub(L.end, hip)))))), mul(orth(kneePole, norm(sub(L.end, hip))), 0.8));
    B[`thigh${side}`] = frame(thigh, kneeOut);
    B[`shin${side}`] = frame(shin, add(kneeOut, mul(norm(thigh), 0)));
    const yaw = leg.yaw ?? (depth.frontal ? 0 : 6);
    let dir = leg.foot ?? footDir2;
    // Un pied qui se tend près du sol ne passe pas à travers : il se redresse juste ce qu'il faut.
    const toeY = (v: V3) => L.end[1] + 14 * v[1] - 4.3 * Math.max(0, Math.abs(v[0]));
    if (!depth.frontal && toeY(norm(dir)) < 1.6 && L.end[1] > 5) {
      let lo = 0, hi = 1;
      const toward = (k: number) => norm(lerp3(norm(dir), [front2, 0.02, 0], k));
      for (let i = 0; i < 14; i++) { const k = (lo + hi) / 2; if (toeY(toward(k)) < 1.6) lo = k; else hi = k; }
      dir = toward(hi);
    }
    const turn = rot([0, 1, 0], -out * yaw);
    const instep: V3 = leg.instep ?? (depth.frontal ? norm(sub(hip, L.end)) : leg.foot && !leg.instep ? [-dir[1] * front2, dir[0] * front2, 0] : [-dir[1] * front2, dir[0] * front2, 0]);
    const flatFoot = !depth.frontal && Math.abs(dir[1]) < 0.35 && dir[0] * front2 > -2;
    B[`foot${side}`] = flatFoot ? frame(apply(turn, dir), leg.instep ?? (instep[1] < -0.3 ? instep : [0, 1, 0])) : frame(dir, instep);
    J[`toe${side}`] = add(L.end, apply(B[`foot${side}`]!, [-4.3, 14, 0]));
    B[`toe${side}`] = onToes ? frame([front2, 0, 0], [0, 1, 0]) : B[`foot${side}`]!;

    // ── Bras
    const S2 = s.shoulder, E2 = s[`elbow${N}`], H2 = s[`hand${N}`];
    const lift2 = (v: V3, deg: number): V3 => { const a = (deg * Math.PI) / 180; return norm(add(mul(norm(v), Math.cos(a)), mul(lateral, Math.sin(a)))); };
    const u2 = flat([E2[0] - S2[0], E2[1] - S2[1]]), f2 = flat([H2[0] - E2[0], H2[1] - E2[1]]);
    // Une main posée au sol dans le dessin l'est aussi en 3D, à plat.
    if (H2[1] >= 176 && !arm.hand && !arm.hold && !depth.frontal && !supine) arm = { pole: [-0.75, 0.2, 0.75], palm: [0, -1, 0], dir: [1, 0, -0.08], grip: 0, ...arm, hand: [H2[0] - 6, K3.wristH, 21] };
    const solveArm = (sh: V3) => {
      if (arm.hand || arm.hold) {
        const o = J.pelvis!;
        const target: V3 = arm.hand ? [arm.hand[0] - 100, arm.hand[1], out * arm.hand[2]] : add(add(add(o, apply(chest, [0, K3.shoulderY, 0])), sub(J.chest!, add(o, apply(chest, rest("chest"))))), add(add(mul(chest[0], arm.hold![0]), mul(chest[1], arm.hold![1])), mul(lateral, arm.hold![2])));
        const p = arm.pole ?? [-1, -0.4, 0.5];
        const pole = arm.hand && !arm.poleChest ? ([p[0], p[1], out * p[2]] as V3) : add(add(mul(chest[0], p[0]), mul(chest[1], p[1])), mul(lateral, p[2]));
        const r = bend(sh, target, K3.upper, K3.fore, pole);
        return { e: r.mid, w: r.end, pole };
      }
      const ahead = (v: V3): V3 => { const a = (((arm.fwd ?? 0) * Math.PI) / 180) * front2, c = Math.cos(a), k = Math.sin(a); return [v[0] * c - v[1] * k, v[0] * k + v[1] * c, v[2]]; };
      const u = lift2(ahead(u2), arm.abd ?? 5), f = lift2(ahead(f2), arm.foreOut ?? 0);
      const pole: V3 = arm.pole ? add(add(mul(chest[0], arm.pole[0]), mul(chest[1], arm.pole[1])), mul(lateral, arm.pole[2])) : depth.frontal ? mul(chest[0], -1) : [front2 * u[1], -front2 * u[0], 0];
      const e = add(sh, mul(u, K3.upper));
      return { e, w: add(e, mul(f, K3.fore)), pole };
    };
    const clav = rest(`clav${side}`);
    child(`clav${side}`, "chest", sub(clav, rest("chest")));
    const off: V3 = sub([K3.shoulderX, K3.shoulderY, sg * K3.shoulderZ], clav);
    const base = add(J[`clav${side}`]!, apply(chest, off));
    // L'épaule suit le bras : elle monte quand il se lève, avance quand il pousse, recule quand il tire.
    const first = norm(sub(solveArm(base).e, base));
    const rise = Math.max(0, (Math.acos(Math.max(-1, Math.min(1, -dot(first, chest[1])))) * 180) / Math.PI - 55) * 0.24 + (arm.shrug ?? 0);
    const reach = Math.max(-0.6, dot(first, chest[0])) * 9 + (arm.reach ?? 0);
    const swing = compose(rot([1, 0, 0], sg * -rise), rot([0, 1, 0], sg * -reach));
    const C = compose(chest, swing);
    const sh = add(J[`clav${side}`]!, apply(C, off));
    B[`clav${side}`] = compose(C, frame(off, [1, 0, 0]));
    J[`upper${side}`] = sh;
    const { e, w, pole } = solveArm(sh);
    J[`fore${side}`] = e;
    const axis = norm(sub(w, sh));
    const bulge = add(sub(e, add(sh, mul(axis, dot(sub(e, sh), axis)))), mul(orth(pole, axis), 2.5));
    const upperV = sub(e, sh), foreV = sub(w, e);
    B[`upper${side}`] = frame(upperV, mul(arm.hand || arm.hold ? bulge : pole, -1));
    // Bras libre : la charnière du coude vient du bras seul, elle tient même bras plié à fond ou tendu.
    const foreB = arm.hand || arm.hold ? frame(foreV, mul(bulge, -1)) : frame(foreV, cross(cross(norm(upperV), B[`upper${side}`]![0]), foreV));
    B[`fore${side}`] = foreB;
    J[`twist${side}`] = lerp3(e, w, 0.5);
    J[`hand${side}`] = w;
    const inWorld = (v: V3): V3 => (arm.hold || arm.poleChest ? add(add(mul(chest[0], v[0]), mul(chest[1], v[1])), mul(lateral, v[2])) : [v[0], v[1], out * v[2]]);
    const handDir = arm.dir ? norm(inWorld(arm.dir)) : norm(foreV);
    // Paume : vers le corps par défaut ; `pronate` la tourne vers l'arrière (bras pendant), −1 vers l'avant.
    const pr = arm.pronate ?? 0;
    const palm = orth(arm.palm ? inWorld(arm.palm) : add(mul(lateral, -(1 - Math.abs(pr))), mul(foreB[0], -pr)), handDir, foreB[0]);
    B[`hand${side}`] = frame(handDir, palm);
    B[`twist${side}`] = halfTwist(foreB, B[`hand${side}`]!, sg);
    palms[side] = add(w, add(mul(handDir, K3.palm), mul(palm, 2.6)));
    grips[side] = B[`hand${side}`]!;
    J[`fingerA${side}`] = add(w, mul(handDir, 10));
    // Doigts : la prise se referme vers la paume.
    const g = arm.grip ?? 0.25;
    const curl = (deg: number): Basis => { const a = (deg * Math.PI) / 180; return frame(add(mul(handDir, Math.cos(a)), mul(palm, Math.sin(a))), add(mul(palm, Math.cos(a)), mul(handDir, -Math.sin(a)))); };
    B[`fingerA${side}`] = curl(4 + g * 78);
    B[`fingerB${side}`] = curl(6 + g * 168);
    J[`fingerB${side}`] = add(J[`fingerA${side}`]!, mul(B[`fingerA${side}`]![1], 4));
  }

  const out: Pose3 = { root, q: BONES3.map((b) => toQuat(B[b]!)), joints: J as Record<Bone, V3> };
  if (bell) {
    const side: Side = bell.hand === "handN" ? near : near === "R" ? "L" : "R";
    const both = depth.bell === "both";
    const p = both ? mul(add(palms.R!, palms.L!), 0.5) : palms[side]!;
    const bar = both ? chest[2] : norm(cross(grips[side]![1], grips[side]![0]));
    const down = h.bell ? norm(h.bell.length === 3 ? add(add(mul(chest[0], h.bell[0]), mul(chest[1], h.bell[1])), mul(chest[2], h.bell[2] * (side === "R" ? 1 : -1))) : h.bell) : norm([bell.dx, -bell.dy, 0]);
    const y = mul(down, -1);
    const z = orth(bar, y);
    out.bell = { p, q: toQuat([cross(y, z), y, z]) };
  }
  return out;
}

/** La pose à la part `e` (0 à 1) du chemin entre deux poses clés. */
export function poseBetween(m: Motion, d: Depth, from: number, to: number, e: number, supine = d.supine ?? isSupine(m)): Pose3 {
  const A: Key = m.keys[from], B: Key = m.keys[to];
  const a = mix(A.a, B.a, e);
  const s = solve(a, mixConstraints(A.c, B.c, e));
  const h = lerpAny(merge(d.all, d.keys?.[from]), merge(d.all, d.keys?.[to]), e) as Hints;
  const bell = A.bell && B.bell ? { hand: A.bell.hand, dx: A.bell.dx + (B.bell.dx - A.bell.dx) * e, dy: A.bell.dy + (B.bell.dy - A.bell.dy) * e } : (A.bell ?? null);
  // L'inclinaison réelle du buste : celle de la figure résolue (l'ancrage peut la changer).
  const torso = (Math.atan2(s.shoulder[0] - s.hip[0], -(s.shoulder[1] - s.hip[1])) * 180) / Math.PI;
  const dumb = m.gear?.some((g) => g.kind === "dumbbell");
  return lift(s, torso, h, d, supine, dumb ? null : bell);
}

/** La pose à l'instant `t` (même horloge que `sample`). */
export function sample3(m: Motion, d: Depth, t: number): Pose3 {
  const total = m.steps.reduce((x, s) => x + s.dur, 0);
  let x = ((t % total) + total) % total;
  let from = 0;
  for (const [i, s] of m.steps.entries()) {
    if (x < s.dur || i === m.steps.length - 1) return poseBetween(m, d, from, s.to, ease(Math.min(1, x / (s.dur || 1))));
    x -= s.dur;
    from = s.to;
  }
  return poseBetween(m, d, 0, 0, 0);
}

/** Meubles en 3D : le rectangle de profil, avec une profondeur. */
export function props3(m: Motion, d: Depth): { kind: string; min: V3; max: V3; back?: Prop["back"] }[] {
  return (m.props ?? []).map((p, i) => {
    const o = d.props?.[i];
    const w = o?.half ?? { bench: 24, chair: 21, sofa: 62, counter: 55, door: 44 }[p.kind];
    return { kind: o?.kind ?? p.kind, min: [p.x - 100 + (o?.dx ?? 0), 0, -w], max: [p.x + p.w - 100 + (o?.dx ?? 0), FLOOR - p.y + (o?.dy ?? 0), w], ...(p.back ? { back: p.back } : {}) };
  });
}

/** Le côté du corps qui travaille au premier côté d'un exercice unilatéral (l'autre côté se voit en miroir). */
export function worksOn(m: Motion, d: Depth): Side | undefined {
  if (!d.works) return undefined;
  const near: Side = d.near ?? ((d.supine ?? isSupine(m)) ? "L" : "R");
  return d.works === "near" ? near : near === "R" ? "L" : "R";
}
