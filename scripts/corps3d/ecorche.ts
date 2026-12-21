// Le corps anatomique des figures : les muscles, tendons et os visibles d'Écorché (données BodyParts3D et
// Z-Anatomy, CC BY-SA 4.0 ; le modèle n'est pas dans ce dépôt, il se télécharge), une tête, des mains et des pieds
// lisses de mannequin (MakeHuman, CC0), le tout ramené au squelette de rig3d.ts et attaché à ses 27 os.
// Déterministe : mêmes sources, même résultat.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MeshoptSimplifier } from "meshoptimizer";
import { MUSCLES_ALL } from "../../src/lib/training/muscles";
import { add, apply, compose, cross, dot, len, lerp3, mul, norm, sub, transpose, type V3 } from "../../src/lib/training/quat";
import { BONES3, K3, REST3, type Bone, type Side } from "../../src/lib/training/rig3d";
import { bindFrames, type Body } from "./corps";
import { readGlb, type Structure } from "./glb";
import { dropped, muscleOf } from "./muscles";
import type { Source } from "./source";

const URL = "https://raw.githubusercontent.com/Charleeh/ecorche/main/model/ecorche.glb";
export const CREDIT = "Écorché (github.com/Charleeh/ecorche), CC BY-SA 4.0. D'après BodyParts3D, © The Database Center for Life Science, CC BY 4.0, et Z-Anatomy de Gauthier Kervyn, CC BY-SA 4.0. Tête, mains et pieds : MakeHuman, CC0.";
const U = 0.0096; // dixièmes de millimètre → unités des figures

/** Ce qu'est un sommet : muscle (ou tendon), os, mannequin. */
export const KIND = { muscle: 0, bone: 1, skin: 2 } as const;

export interface Figure3D {
  pos: V3[];
  nor: V3[];
  /** Par sommet : numéro du muscle (0 : aucun), part de tendon, lumière ambiante, nature ; et position en travers des fibres. */
  id: Uint8Array;
  tendon: Float32Array;
  ao: Float32Array;
  kind: Uint8Array;
  fibre: Float32Array;
  skin: { b: number[]; w: number[] }[];
  tri: number[];
  /** Structure d'origine de chaque sommet (contrôles). */
  part: number[];
  names: string[];
  joints: Record<Bone, V3>;
  binds: Body["binds"];
}

interface Part { name: string; id: number; kind: number; bones: Set<Bone> | null; pos: V3[]; tendon: number[]; fibre: number[]; tri: number[]; skin?: Body["skin"]; side: Side | null }

export async function loadEcorche(dir: string): Promise<Structure[]> {
  const file = join(dir, "ecorche.glb");
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    const r = await fetch(URL);
    if (!r.ok) throw new Error(`${URL} : ${r.status}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return readGlb(readFileSync(file));
}

const canon = (p: Float32Array, i: number): V3 => [p[i * 3 + 2] * U, p[i * 3 + 1] * U, -p[i * 3] * U];
const mean = (l: V3[]): V3 => mul(l.reduce<V3>((a, p) => add(a, p), [0, 0, 0]), 1 / l.length);
const box = (l: V3[]): V3 => [0, 1, 2].map((k) => (Math.min(...l.map((p) => p[k])) + Math.max(...l.map((p) => p[k]))) / 2) as V3;

/** Les articulations, lues sur les os du modèle (côté droit, l'autre en miroir), hanches à l'origine. */
function jointsOf(S: Structure[]): { joints: Record<Bone, V3>; origin: V3; skull: V3[] } {
  const pts = (name: string) => { const s = S.find((x) => x.name === name); if (!s) throw new Error(`structure absente : ${name}`); return Array.from({ length: s.pos.length / 3 }, (_, i) => canon(s.pos, i)); };
  const femur = pts("Right femur"), humerus = pts("Right humerus"), tibia = pts("Right tibia");
  const head = femur.filter((p) => p[1] > 81.8 && p[2] < 9);
  const hip: V3 = [box(head)[0], Math.max(...head.map((p) => p[1])) - 2.35, Math.min(...head.map((p) => p[2])) + 2.35];
  const knee = box([...femur.filter((p) => p[1] < 46), ...tibia.filter((p) => p[1] > 41.5)]);
  const ankle = box(pts("Right talus").filter((p) => p[1] > 6));
  const toe = mean(["second", "third"].map((n) => { const m = pts(`Right ${n} metatarsal bone`), x = Math.max(...m.map((p) => p[0])); return box(m.filter((p) => p[0] > x - 1.2)); }));
  const h = humerus.filter((p) => p[1] > 131.5 && p[2] < 17.5);
  const shoulder: V3 = [box(h)[0], Math.max(...h.map((p) => p[1])) - 2.5, Math.min(...h.map((p) => p[2])) + 2.6];
  const elbow = box(humerus.filter((p) => p[1] < 108.3));
  const wrist = mean([box(pts("Right lunate")), box(pts("Right capitate"))]);
  const meta = pts("Right third metacarpal bone"), low = Math.min(...meta.map((p) => p[1]));
  const knuckle = box(meta.filter((p) => p[1] < low + 1.2));
  const ph = pts("Proximal phalanx of right middle finger"), pl = Math.min(...ph.map((p) => p[1]));
  const f1 = box(ph.filter((p) => p[1] < pl + 0.8));
  const clav = pts("Right clavicle"), cz = Math.min(...clav.map((p) => p[2]));
  const clavIn = box(clav.filter((p) => p[2] < cz + 1.5));
  const origin: V3 = [hip[0], hip[1], 0];
  const J: Partial<Record<Bone, V3>> = { pelvis: [0, 0, 0] };
  const put = (b: string, p: V3) => { const q = sub(p, origin); J[`${b}R` as Bone] = q; J[`${b}L` as Bone] = [q[0], q[1], -q[2]]; };
  put("clav", clavIn); put("upper", shoulder); put("fore", elbow); put("twist", lerp3(elbow, wrist, 0.5)); put("hand", wrist); put("fingerA", knuckle); put("fingerB", f1);
  put("thigh", hip); put("shin", knee); put("foot", ankle); put("toe", toe);
  // Le buste : les pivots communs, à la hauteur de ce modèle.
  const k = J.upperR![1] / K3.shoulderY;
  for (const b of ["spine", "chest", "neck", "head"] as const) { const r = REST3[b]!; J[b] = [r[0] * k, r[1] * k, 0]; }
  const skull = ["Right parietal bone", "Left parietal bone", "Occipital bone", "Frontal bone", "Mandible"].flatMap((n) => { const s = S.find((x) => x.name === n); return s ? Array.from({ length: s.pos.length / 3 }, (_, i) => sub(canon(s.pos, i), origin)) : []; });
  return { joints: J as Record<Bone, V3>, origin, skull };
}

const REGION: Record<string, string[]> = {
  arm: ["clav", "upper", "fore", "twist", "hand"],
  shoulder: ["chest", "clav", "upper"],
  trunk: ["pelvis", "spine", "chest", "neck", "clav", "thigh"],
  hip: ["pelvis", "spine", "thigh"],
  leg: ["pelvis", "thigh", "shin", "foot"],
};
const withSide = (names: string[], s: Side | null): Set<Bone> => new Set(BONES3.filter((b) => { const n = b.replace(/[RL]$/, ""); return names.includes(b) || (names.includes(n) && (!s || b.endsWith(s))); }));

function regionOf(name: string, m: string | null, c: V3, s: Side | null): Set<Bone> {
  const n = name.toLowerCase();
  if (/deltoid|infraspinatus|teres (major|minor)|supraspinatus|subscapularis|pectoralis|latissimus|coracobrachialis/.test(n)) return withSide([...REGION.shoulder, "spine"], s);
  if (/clavicle|scapula/.test(n)) return withSide(["chest", "clav"], s);
  if (/gluteus|\btensor|piriformis|obturator|gemellus|quadratus femoris|psoas|iliacus/.test(n)) return withSide(REGION.hip, s);
  if (m === "biceps" || m === "triceps" || m === "avantBras" || /humerus|radius|ulna/.test(n)) return withSide(REGION.arm, s);
  if (c[1] < -6 && !/hip bone/.test(n)) return withSide(REGION.leg, s);
  if (/sternocleido|splenius|scalenus|hyoid|capitis|cervicis|levator/.test(n)) return withSide(["chest", "neck", "head", "clav"], null);
  return withSide(REGION.trunk, null);
}

/** Orientation et place de chaque os d'une pose, appliquées à un maillage au repos (avec l'étirement des segments). */
function reposed(b: Body, target: Record<Bone, V3>, frames: Body["binds"]): V3[] {
  const next: Partial<Record<Bone, Bone>> = {};
  for (const s of ["R", "L"] as const) Object.assign(next, { [`upper${s}`]: `fore${s}`, [`fore${s}`]: `hand${s}`, [`twist${s}`]: `hand${s}`, [`thigh${s}`]: `shin${s}`, [`shin${s}`]: `foot${s}` });
  const R = BONES3.map((n) => compose(frames[n], transpose(b.binds[n])));
  const stretch = BONES3.map((n) => { const e = next[n]; return e ? len(sub(target[e], target[n])) / len(sub(b.joints[e], b.joints[n])) : 1; });
  const torso = target.upperR[1] / b.joints.upperR[1];
  return b.pos.map((v, i) => b.skin[i].b.reduce<V3>((a, k, q) => {
    const w = b.skin[i].w[q];
    if (!w) return a;
    const n = BONES3[k], d = b.binds[n][1], r = sub(v, b.joints[n]);
    const trunk = n === "pelvis" || n === "spine" || n === "chest";
    const l: V3 = trunk ? [r[0], r[1] * torso, r[2]] : add(r, mul(d, dot(r, d) * (stretch[k] - 1)));
    return add(a, mul(add(target[n], apply(R[k], l)), w));
  }, [0, 0, 0]));
}

/** Grille de recherche du plus proche voisin. */
class Grid {
  private cells = new Map<string, number[]>();
  constructor(private pts: V3[], private size: number, ids: number[]) { for (const i of ids) { const k = this.key(pts[i]); const c = this.cells.get(k); if (c) c.push(i); else this.cells.set(k, [i]); } }
  private key(p: V3) { return p.map((x) => Math.floor(x / this.size)).join(); }
  near(p: V3, n: number): [number, number][] {
    const c = p.map((x) => Math.floor(x / this.size));
    let found: [number, number][] = [];
    for (let r = 1; r < 9; r++) {
      found = [];
      for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) for (const i of this.cells.get([c[0] + x, c[1] + y, c[2] + z].join()) ?? []) found.push([i, len(sub(this.pts[i], p))]);
      if (found.filter((f) => f[1] < r * this.size).length >= n) break;
    }
    return found.sort((a, b) => a[1] - b[1]).slice(0, n);
  }
}

/** Le nombre de triangles gardés d'une structure : assez pour des contours lisses en gros plan, pas plus. */
const budget = (n: number, area: number) => Math.min(n, Math.max(200, Math.round(area * 2.4)));

export async function buildFigure(S: Structure[], src: Source, mh: Body): Promise<Figure3D> {
  await MeshoptSimplifier.ready;
  const { joints: J, origin, skull } = jointsOf(S);
  const frames = bindFrames(J, true);
  const posed = reposed(mh, J, frames);

  // ── Tête, mains et pieds du mannequin, posés sur ce squelette.
  const used = new Set(src.faces.flatMap((f) => f.map(([v]) => v)));
  const headIds = [...used].filter((i) => mh.skin[i].b.some((b, k) => BONES3[b] === "head" && mh.skin[i].w[k] > 0.6));
  const sizeOf = (l: V3[]) => [0, 1, 2].map((k) => Math.max(...l.map((p) => p[k])) - Math.min(...l.map((p) => p[k]))) as V3;
  const cap = headIds.map((i) => posed[i]).filter((p) => p[1] > J.head[1] + 4), bone = skull.filter((p) => p[1] > J.head[1] + 4);
  const fit = Math.min(1.12, Math.max(0.94, (sizeOf(bone)[0] + 1.2) / sizeOf(cap)[0]));
  const topShift = Math.max(...bone.map((p) => p[1])) + 0.6 - (J.head[1] + (Math.max(...cap.map((p) => p[1])) - J.head[1]) * fit);
  const frontShift = box(bone)[0] - (J.head[0] + (box(cap)[0] - J.head[0]) * fit);
  const keep = new Uint8Array(posed.length);
  for (const i of used) {
    const p = posed[i], wOf = (re: RegExp) => mh.skin[i].b.reduce((a, b, k) => a + (re.test(BONES3[b]) ? mh.skin[i].w[k] : 0), 0);
    if (p[1] > J.neck[1] - 4 && wOf(/^(head|neck)$/) > 0.5) {
      const near = Math.max(0, Math.min(1, (p[1] - J.head[1] + 6) / 7)); // le cou garde la place des muscles
      const scaled = add(J.head, mul(sub(p, J.head), fit));
      posed[i] = lerp3(add(p, [frontShift, 0, 0]), add(scaled, [frontShift, topShift, 0]), near);
      // Sous la mâchoire, la peau rentre sous les muscles du cou.
      const under = Math.max(0, Math.min(1, (J.head[1] - 3 - p[1]) / 5));
      posed[i] = [posed[i][0] * (1 - 0.28 * under) - 0.4 * under, posed[i][1], posed[i][2] * (1 - 0.3 * under)];
      keep[i] = 1;
    }
    for (const s of ["R", "L"] as const) {
      const h = dot(sub(p, J[`hand${s}`]), frames[`hand${s}`][1]);
      if (h > -5 && wOf(new RegExp(`^(twist|hand|fingerA|fingerB)${s}$`)) > 0.5) {
        const t = Math.max(0, Math.min(1, -h / 5)); // le poignet rentre sous les tendons
        const axis = add(J[`hand${s}`], mul(frames[`fore${s}`][1], h));
        posed[i] = lerp3(p, axis, 0.34 * t);
        keep[i] = 1;
      }
      if (p[1] < J[`foot${s}`][1] + 7 && wOf(new RegExp(`^(shin|foot|toe)${s}$`)) > 0.5) {
        const t = Math.max(0, Math.min(1, (p[1] - J[`foot${s}`][1] - 0.5) / 6));
        const axis: V3 = [J[`foot${s}`][0] - 0.6, p[1], J[`foot${s}`][2]];
        posed[i] = lerp3(p, axis, 0.42 * t);
        keep[i] = 1;
      }
    }
  }
  const parts: Part[] = [];
  {
    const at = new Map<number, number>(), part: Part = { name: "mannequin", id: 0, kind: KIND.skin, bones: null, pos: [], tendon: [], fibre: [], tri: [], skin: [], side: null };
    const vertex = (v: number): number => { let i = at.get(v); if (i == null) { i = part.pos.length; at.set(v, i); part.pos.push(posed[v]); part.tendon.push(0); part.fibre.push(0); part.skin!.push(mh.skin[v]); } return i; };
    // La tête : une surface lisse et fermée, tirée du rayon moyen du crâne et de la mâchoire autour de son centre.
    const headPts = headIds.filter((i) => posed[i][1] > J.head[1] - 1 || (posed[i][0] > J.head[0] + 1 && posed[i][1] > J.head[1] - 7.5)).map((i) => posed[i]);
    const hb = box(headPts), hc: V3 = [hb[0] - 0.4, hb[1] + 0.8, 0];
    const rays = headPts.map((p) => { const d = sub(p, hc), l = len(d); return { d: norm(d), l }; });
    const outer = (d: V3) => { let w = 0, s = 0; for (const o of rays) { const c = dot(d, o.d); if (c < 0.7) continue; const k = Math.exp((c - 1) * 60) * (o.l / 11) ** 4; w += k; s += k * o.l; } return w > 1e-9 ? s / w : 9; };
    const inHead = new Set(headIds.filter((i) => posed[i][1] > J.head[1] - 9));
    const nu = 40, nv = 56, first = part.pos.length, hb2 = BONES3.indexOf("head");
    for (let i = 0; i <= nu; i++) for (let j = 0; j < nv; j++) { const a = (i / nu) * Math.PI, b = (j / nv) * 2 * Math.PI, d: V3 = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; const q = mul(d, outer(d)), jaw = Math.max(0, Math.min(1, -q[1] / 11)); part.pos.push(add(hc, [q[0] * (1 - 0.04 * jaw), q[1], q[2] * (1 - 0.24 * jaw * jaw * (3 - 2 * jaw))])); part.tendon.push(0); part.fibre.push(0); part.skin!.push({ b: [hb2, 0, 0, 0], w: [1, 0, 0, 0] }); }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = first + i * nv + j, b = first + i * nv + ((j + 1) % nv), c = a + nv, d = b + nv; part.tri.push(a, b, d, a, d, c); }
    for (const f of src.faces) if (f.every(([v]) => keep[v] && posed[v][1] < J.neck[1] - 6) && !f.some(([v]) => inHead.has(v))) for (let i = 1; i + 1 < f.length; i++) part.tri.push(vertex(f[0][0]), vertex(f[i][0]), vertex(f[i + 1][0]));
    parts.push(part);
  }

  // ── Les structures anatomiques.
  const straight = S.filter((s) => /rectus abdominis|linea alba/i.test(s.name)).flatMap((s) => Array.from({ length: s.pos.length / 3 }, (_, i) => sub(canon(s.pos, i), origin)));
  const rectus = new Grid(straight, 1.5, straight.map((_, i) => i));
  for (const s of S) {
    if (dropped(s.name, s.layer)) continue;
    const muscle = s.layer === "skeleton" ? null : muscleOf(s.name);
    const all = Array.from({ length: s.pos.length / 3 }, (_, i) => sub(canon(s.pos, i), origin));
    const c = mean(all), side: Side | null = s.side === "right" ? "R" : s.side === "left" ? "L" : null;
    let area = 0;
    for (let t = 0; t < s.tri.length; t += 3) area += len(cross(sub(all[s.tri[t + 1]], all[s.tri[t]]), sub(all[s.tri[t + 2]], all[s.tri[t]]))) / 2;
    const flat = new Float32Array(all.flat());
    const want = budget(s.tri.length / 3, area) * 3;
    const across = fibres(all);
    const open = /external oblique/i.test(s.name) ? all.map((p) => p[0] > 0 && rectus.near(p, 1).some(([, d]) => d < 1.7)) : null;
    // La gaine blanche de l'oblique recouvre les abdominaux : on l'ouvre (avant de simplifier, pour un bord net).
    const whole = open ? Uint32Array.from(Array.from({ length: s.tri.length / 3 }, (_, t) => [s.tri[t * 3], s.tri[t * 3 + 1], s.tri[t * 3 + 2]]).filter((t) => !t.every((i) => open[i])).flat()) : s.tri;
    const tri = want < whole.length ? MeshoptSimplifier.simplify(whole, flat, 3, want, 0.0045, [])[0] : whole;
    // Au-delà du poignet et de la cheville, le mannequin prend le relais.
    const bones = regionOf(s.name, muscle, c, side), arm = bones.has("handR") || bones.has("handL");
    const cut = (p: V3) => (arm ? (["R", "L"] as const).some((q) => dot(sub(p, J[`hand${q}`]), frames[`hand${q}`][1]) > 0.6 && Math.sign(p[2]) === (q === "R" ? 1 : -1)) : p[1] < J.footR[1] - 0.8);
    const at = new Map<number, number>();
    const part: Part = { name: s.name, id: muscle ? MUSCLES_ALL.indexOf(muscle) + 1 : 0, kind: s.layer === "skeleton" ? KIND.bone : KIND.muscle, bones, pos: [], tendon: [], fibre: [], tri: [], side };
    for (let t = 0; t < tri.length; t += 3) {
      const ids = [tri[t], tri[t + 1], tri[t + 2]];
      if (ids.every((i) => cut(all[i]))) continue;
      for (const i of ids) {
        let k = at.get(i);
        if (k == null) {
          k = part.pos.length;
          at.set(i, k);
          part.pos.push(all[i]);
          part.tendon.push(s.layer === "skeleton" ? 1 : Math.max(0, Math.min(1, (s.col[i * 4 + 1] / Math.max(1, s.col[i * 4]) - 0.13) / 0.6)));
          part.fibre.push(across(all[i]));
        }
        part.tri.push(k);
      }
    }
    if (part.tri.length) parts.push(part);
  }

  // ── Lumière ambiante et visibilité : le corps vu de 90 directions. Ce qu'on ne voit jamais ne part pas.
  const seen = visibility(parts, 90);
  // ── Poids : ceux du mannequin au plus proche, parmi les os permis à la structure, adoucis le long du maillage.
  const byRegion = new Map<string, Grid>();
  for (const p of parts) if (p.bones) {
    const key = [...p.bones].join();
    if (!byRegion.has(key)) byRegion.set(key, new Grid(posed, 3, [...used].filter((i) => mh.skin[i].b.some((b, k) => mh.skin[i].w[k] > 0.3 && p.bones!.has(BONES3[b])))));
  }
  const out: Figure3D = { pos: [], nor: [], id: new Uint8Array(0), tendon: new Float32Array(0), ao: new Float32Array(0), kind: new Uint8Array(0), fibre: new Float32Array(0), skin: [], tri: [], part: [], names: parts.map((p) => p.name), joints: J, binds: frames };
  const id: number[] = [], tendon: number[] = [], ao: number[] = [], kind: number[] = [], fibre: number[] = [];
  parts.forEach((p, n) => {
    const vis = seen[n];
    // On garde les triangles vus, et leurs voisins : un membre qui bouge découvre un peu de ce qui est dessous.
    const near = new Uint8Array(p.pos.length);
    for (let k = 0; k < 2; k++) for (let t = 0; t < p.tri.length; t += 3) { const v = [p.tri[t], p.tri[t + 1], p.tri[t + 2]]; if (v.some((i) => vis[i] > 0.012 || (k && near[i] === 1))) for (const i of v) near[i] = Math.max(near[i], k + 1); }
    const tri: number[] = [];
    for (let t = 0; t < p.tri.length; t += 3) if (near[p.tri[t]] && near[p.tri[t + 1]] && near[p.tri[t + 2]]) tri.push(p.tri[t], p.tri[t + 1], p.tri[t + 2]);
    if (!tri.length) return;
    let W: Map<number, number>[];
    if (p.skin) W = p.skin.map((s) => new Map(s.b.map((b, k) => [b, s.w[k]] as [number, number]).filter((x) => x[1] > 0)));
    else {
      const g = byRegion.get([...p.bones!].join())!;
      W = p.pos.map((v, i) => {
        const m = new Map<number, number>();
        if (!near[i]) return m;
        for (const [j, d] of g.near(v, 6)) mh.skin[j].b.forEach((b, k) => { if (mh.skin[j].w[k] && p.bones!.has(BONES3[b])) m.set(b, (m.get(b) ?? 0) + mh.skin[j].w[k] / (d * d + 0.4)); });
        // Le dos et la poitrine ne suivent le bras qu'à leur attache, près de l'épaule, pas là où il pend contre eux.
        if (/latissimus|teres major|pectoralis/i.test(p.name)) for (const s of ["R", "L"] as const) {
          const b = BONES3.indexOf(`upper${s}`), w = m.get(b);
          if (!w) continue;
          const reach = Math.max(0, Math.min(1, (13 - len(sub(v, J[`upper${s}`]))) / 9));
          m.set(b, w * reach);
          m.set(BONES3.indexOf("chest"), (m.get(BONES3.indexOf("chest")) ?? 0) + w * (1 - reach));
        }
        // En haut des ischios et des adducteurs, la peau la plus proche hésite entre les deux jambes et le bassin : on
        // la remplace par un passage régulier de la cuisse au bassin, court, pour que rien ne se déchire hanche pliée.
        if (p.side && /adductor (longus|brevis|magnus|minimus)|gracilis|pectineus|biceps femoris|semitendinosus|semimembranosus/i.test(p.name)) {
          const top = Math.max(0, Math.min(1, (v[1] + 22) / 8));
          if (top > 0) {
            const u = Math.max(0, Math.min(1, (v[1] + 9) / 9)), hold = 0.55 * u * u * (3 - 2 * u), thigh = BONES3.indexOf(`thigh${p.side}`), pelvis = BONES3.indexOf("pelvis");
            normalized(m);
            m.forEach((w, b) => m.set(b, w * (1 - top)));
            m.set(thigh, (m.get(thigh) ?? 0) + top * (1 - hold));
            m.set(pelvis, (m.get(pelvis) ?? 0) + top * hold);
          }
        }
        return normalized(m);
      });
      if (p.kind === KIND.bone && !/rib|costal|vertebra|sternum/i.test(p.name)) {
        // Un os ne plie pas : un seul segment le porte.
        const sum = new Map<number, number>();
        W.forEach((m) => m.forEach((w, b) => sum.set(b, (sum.get(b) ?? 0) + w)));
        const n2 = p.name.toLowerCase(), s = p.side ?? "R";
        const forced = /patella/.test(n2) ? null : /femur/.test(n2) ? `thigh${s}` : /tibia|fibula/.test(n2) ? `shin${s}` : /humerus/.test(n2) ? `upper${s}` : /ulna/.test(n2) ? `fore${s}` : /scapula|clavicle/.test(n2) ? `clav${s}` : /hip bone|sacrum|coccyx/.test(n2) ? "pelvis" : null;
        const best = forced ? BONES3.indexOf(forced as Bone) : -1;
        if (best >= 0) W = W.map(() => new Map([[best, 1]]));
        else if (/patella/.test(n2)) W = W.map(() => new Map([[BONES3.indexOf(`thigh${s}` as Bone), 0.5], [BONES3.indexOf(`shin${s}` as Bone), 0.5]]));
      } else W = smoothed(W, tri, 5);
    }
    // Normales de la structure.
    const N: V3[] = p.pos.map(() => [0, 0, 0]);
    for (let t = 0; t < tri.length; t += 3) { const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]], f = cross(sub(p.pos[b], p.pos[a]), sub(p.pos[c], p.pos[a])); for (const v of [a, b, c]) N[v] = add(N[v], f); }
    const map = new Map<number, number>();
    for (const v of tri) {
      let k = map.get(v);
      if (k == null) {
        k = out.pos.length;
        map.set(v, k);
        out.pos.push(p.pos[v]); out.nor.push(norm(N[v]));
        out.part.push(n);
        id.push(p.id); kind.push(p.kind); tendon.push(p.tendon[v]); fibre.push(p.fibre[v]); ao.push(vis[v]);
        const top = [...W[v]].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, x) => a + x[1], 0) || 1;
        if (!top.length) top.push([0, 1]);
        while (top.length < 4) top.push([0, 0]);
        out.skin.push({ b: top.map((x) => x[0]), w: top.map((x) => x[1] / sum) });
      }
      out.tri.push(k);
    }
  });
  // La lumière ambiante, étalée de 0 à 1 et un peu lissée.
  const sorted = [...ao].sort((a, b) => a - b), hi = sorted[Math.floor(sorted.length * 0.97)];
  // Jamais tout noir : un creux qui s'ouvre quand le bras se lève reste de la même matière.
  let A = ao.map((x) => 0.22 + 0.78 * Math.min(1, x / hi));
  A = spread(A, out.tri, out.pos.length, 2);
  Object.assign(out, { id: Uint8Array.from(id), kind: Uint8Array.from(kind), tendon: Float32Array.from(tendon), fibre: Float32Array.from(fibre), ao: Float32Array.from(A) });
  return toRig(out);
}

/** En travers des fibres : l'angle autour du grand axe du muscle, en unités de surface. */
function fibres(p: V3[]): (v: V3) => number {
  const c = mean(p);
  let axis: V3 = [0.1, 1, 0.1];
  for (let k = 0; k < 24; k++) { let n: V3 = [0, 0, 0]; for (let i = 0; i < p.length; i += Math.max(1, Math.floor(p.length / 600))) { const d = sub(p[i], c); n = add(n, mul(d, dot(d, axis))); } axis = norm(n); }
  const u = norm(cross(axis, Math.abs(axis[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0])), w = cross(axis, u);
  const flat = p.reduce((a, v) => Math.max(a, Math.abs(dot(sub(v, c), u))), 0), flat2 = p.reduce((a, v) => Math.max(a, Math.abs(dot(sub(v, c), w))), 0);
  return (v) => { const d = sub(v, c); return (Math.atan2(dot(d, u) / flat, dot(d, w) / flat2) * (flat + flat2)) / 2; };
}

function normalized(m: Map<number, number>) { let s = 0; m.forEach((w) => (s += w)); if (s) m.forEach((w, b) => m.set(b, w / s)); return m; }
function neighbours(tri: number[], n: number) { const N: Set<number>[] = Array.from({ length: n }, () => new Set()); for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) { N[tri[t + k]].add(tri[t + ((k + 1) % 3)]); N[tri[t + ((k + 1) % 3)]].add(tri[t + k]); } return N; }
function smoothed(W: Map<number, number>[], tri: number[], times: number) {
  const N = neighbours(tri, W.length);
  for (let k = 0; k < times; k++) W = W.map((m, i) => { if (!N[i].size) return m; const o = new Map<number, number>(); m.forEach((w, b) => o.set(b, w * 0.5)); N[i].forEach((j) => W[j].forEach((w, b) => o.set(b, (o.get(b) ?? 0) + (0.5 * w) / N[i].size))); return normalized(o); });
  return W;
}
function spread(a: number[], tri: number[], n: number, times: number) { const N = neighbours(tri, n); for (let k = 0; k < times; k++) a = a.map((x, i) => { if (!N[i].size) return x; let s = 0; N[i].forEach((j) => (s += a[j])); return x * 0.5 + (0.5 * s) / N[i].size; }); return a; }

/** Pour chaque sommet, la part du ciel qu'il voit : des tampons de profondeur depuis des directions régulières. */
function visibility(parts: Part[], directions: number): Float32Array[] {
  const R = 760, scale = R / 200, out = parts.map((p) => new Float32Array(p.pos.length)), tot = parts.map((p) => new Float32Array(p.pos.length));
  const normals = parts.map((p) => { const N: V3[] = p.pos.map(() => [0, 0, 0]); for (let t = 0; t < p.tri.length; t += 3) { const [a, b, c] = [p.tri[t], p.tri[t + 1], p.tri[t + 2]], f = cross(sub(p.pos[b], p.pos[a]), sub(p.pos[c], p.pos[a])); for (const v of [a, b, c]) N[v] = add(N[v], f); } return N.map(norm); });
  const z = new Float32Array(R * R);
  for (let d = 0; d < directions; d++) {
    const y = 1 - (2 * (d + 0.5)) / directions, r = Math.sqrt(1 - y * y), a = d * 2.399963, dir: V3 = [Math.cos(a) * r, y, Math.sin(a) * r];
    const u = norm(cross(Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], dir)), v = cross(dir, u);
    z.fill(-1e9);
    const P = parts.map((p) => p.pos.map((q) => [dot(q, u) * scale + R / 2, dot(q, v) * scale + R / 2, dot(q, dir)] as V3));
    parts.forEach((p, n) => {
      const Q = P[n];
      for (let t = 0; t < p.tri.length; t += 3) {
        const A = Q[p.tri[t]], B = Q[p.tri[t + 1]], C = Q[p.tri[t + 2]], area = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
        if (Math.abs(area) < 1e-6) continue;
        const x0 = Math.max(0, Math.ceil(Math.min(A[0], B[0], C[0]))), x1 = Math.min(R - 1, Math.floor(Math.max(A[0], B[0], C[0]))), y0 = Math.max(0, Math.ceil(Math.min(A[1], B[1], C[1]))), y1 = Math.min(R - 1, Math.floor(Math.max(A[1], B[1], C[1])));
        for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) {
          const e = ((B[0] - xx) * (C[1] - yy) - (C[0] - xx) * (B[1] - yy)) / area, f = ((C[0] - xx) * (A[1] - yy) - (A[0] - xx) * (C[1] - yy)) / area, g = 1 - e - f;
          if (e < 0 || f < 0 || g < 0) continue;
          const h = e * A[2] + f * B[2] + g * C[2];
          if (h > z[yy * R + xx]) z[yy * R + xx] = h;
        }
      }
    });
    parts.forEach((_, n) => P[n].forEach((q, i) => {
      const c = dot(normals[n][i], dir);
      if (c <= 0.05) return;
      tot[n][i] += c;
      const x = Math.round(q[0]), yy = Math.round(q[1]);
      if (x >= 0 && yy >= 0 && x < R && yy < R && q[2] > z[yy * R + x] - 0.55) out[n][i] += c;
    }));
  }
  return out.map((o, n) => o.map((x, i) => (tot[n][i] ? x / tot[n][i] : 0)));
}

/** Ramène le corps aux longueurs communes de K3, pour que les appuis tombent juste. */
function toRig(f: Figure3D): Figure3D {
  const J = f.joints, T: Partial<Record<Bone, V3>> = {};
  const ky = K3.shoulderY / J.upperR[1], kx = K3.shoulderX - J.upperR[0];
  const torso = (v: V3): V3 => { const u = Math.max(0, Math.min(1, v[1] / J.upperR[1])), e = u * u * (3 - 2 * u), kz = K3.hipZ / J.thighR[2] + (K3.shoulderZ / J.upperR[2] - K3.hipZ / J.thighR[2]) * e; return [v[0] + kx * e, v[1] > J.upperR[1] ? K3.shoulderY + v[1] - J.upperR[1] : v[1] * (v[1] > 0 ? ky : 1), v[2] * (1 + (kz - 1) * 0.85)]; };
  for (const b of ["pelvis", "spine", "chest", "neck", "head"] as const) T[b] = b === "pelvis" ? [0, 0, 0] : ([...REST3[b]!] as V3);
  const next: Partial<Record<Bone, [Bone, number | null]>> = {};
  for (const s of ["R", "L"] as const) {
    const sg = s === "R" ? 1 : -1;
    T[`clav${s}`] = [...REST3[`clav${s}`]!] as V3;
    T[`upper${s}`] = [K3.shoulderX, K3.shoulderY, sg * K3.shoulderZ];
    T[`thigh${s}`] = [0, 0, sg * K3.hipZ];
    Object.assign(next, { [`upper${s}`]: [`fore${s}`, K3.upper], [`fore${s}`]: [`hand${s}`, K3.fore], [`hand${s}`]: [`fingerA${s}`, null], [`fingerA${s}`]: [`fingerB${s}`, null], [`thigh${s}`]: [`shin${s}`, K3.thigh], [`shin${s}`]: [`foot${s}`, K3.shin], [`foot${s}`]: [`toe${s}`, null] });
    for (const b of ["upper", "fore", "hand", "fingerA", "thigh", "shin", "foot"]) { const [e, l] = next[`${b}${s}` as Bone]!, d = sub(J[e], J[`${b}${s}` as Bone]); T[e] = add(T[`${b}${s}` as Bone]!, mul(norm(d), l ?? len(d))); }
    T[`twist${s}`] = lerp3(T[`fore${s}`]!, T[`hand${s}`]!, 0.5);
  }
  const place = (b: Bone, v: V3): V3 => {
    if (b === "pelvis" || b === "spine" || b === "chest" || /^clav/.test(b)) return torso(v);
    if (b === "neck" || b === "head") return add(v, sub(torso(J[b]), J[b]));
    const seg = /^twist/.test(b) ? (b.replace("twist", "fore") as Bone) : b, e = next[seg];
    const r = sub(v, J[seg]);
    if (!e || e[1] == null) return add(T[seg]!, r);
    const full = sub(J[e[0]], J[seg]), l = len(full), d = mul(full, 1 / l), a = dot(r, d), k = e[1] / l, s = a < 0 ? a : a > l ? l * k + a - l : a * k;
    return add(T[seg]!, add(sub(r, mul(d, a)), mul(d, s)));
  };
  const pos = f.pos.map((v, i) => f.skin[i].b.reduce<V3>((a, b, k) => (f.skin[i].w[k] ? add(a, mul(place(BONES3[b], v), f.skin[i].w[k])) : a), [0, 0, 0]));
  return { ...f, pos, joints: T as Record<Bone, V3> };
}
