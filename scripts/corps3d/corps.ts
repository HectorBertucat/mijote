// Le mannequin : maillage MakeHuman (CC0) ramené au squelette de rig3d.ts, tête sans visage, 27 os. Il donne la
// tête, les mains, les pieds et les poids d'articulation du corps anatomique (ecorche.ts).
import { BONES3, K3, REST3, type Bone, type Side } from "../../src/lib/training/rig3d";
import { add, cross, dot, frame, halfTwist, len, lerp3, mul, norm, orth, sub, type Basis, type V3 } from "../../src/lib/training/quat";
import { shaped, type Sex, type Source } from "./source";

const SCALE = 9.6; // décimètres de MakeHuman → unités des figures

export interface Body {
  pos: V3[];
  nor: V3[];
  /** 4 os et 4 poids par sommet. */
  skin: { b: number[]; w: number[] }[];
  /** Position de l'articulation de chaque os, et son repère, au repos. */
  joints: Record<Bone, V3>;
  binds: Record<Bone, Basis>;
}

/** L'os du squelette simple qui reprend un os de MakeHuman. */
export function boneOf(name: string): Bone {
  const side = name.endsWith(".R") ? "R" : name.endsWith(".L") ? "L" : null;
  const n = name.replace(/\.[RL]$/, "");
  const s = (b: string) => `${b}${side}` as Bone;
  if (n === "root" || n === "pelvis" || n === "spine05") return "pelvis";
  if (n === "spine04" || n === "spine03") return "spine";
  if (n === "spine02" || n === "spine01" || n === "breast") return "chest";
  if (/^neck/.test(n)) return "neck";
  if (side) {
    if (n === "clavicle" || n === "shoulder01") return s("clav");
    if (/^upperarm/.test(n)) return s("upper");
    if (n === "lowerarm01") return s("fore");
    if (n === "lowerarm02") return s("twist");
    if (n === "wrist" || /^metacarpal|^finger1/.test(n)) return s("hand");
    if (/^finger\d-1/.test(n)) return s("fingerA");
    if (/^finger\d-[23]/.test(n)) return s("fingerB");
    if (/^upperleg/.test(n)) return s("thigh");
    if (/^lowerleg/.test(n)) return s("shin");
    if (n === "foot") return s("foot");
    if (/^toe/.test(n)) return s("toe");
  }
  return "head";
}

const canon = (v: V3): V3 => [v[2] * SCALE, v[1] * SCALE, -v[0] * SCALE];

export async function buildBody(dir: string, src: Source, sex: Sex, muscle: number): Promise<Body> {
  const raw = (await shaped(dir, src, sex, muscle)).map(canon);
  const mid = (ids: number[]): V3 => mul(ids.reduce<V3>((a, i) => add(a, raw[i]), [0, 0, 0]), 1 / ids.length);
  const head = (b: string) => mid(src.joints[src.bones[b].head]);
  const tail = (b: string) => mid(src.joints[src.bones[b].tail]);
  const origin: V3 = mul(add(head("upperleg01.R"), head("upperleg01.L")), 0.5);
  const at = (v: V3) => sub(v, origin);
  for (let i = 0; i < raw.length; i++) raw[i] = at(raw[i]);

  // Buste : étiré en hauteur, élargi ou resserré entre les hanches et les épaules, pour tomber sur K3.
  const hip = head("upperleg01.R"), sho = head("upperarm01.R");
  const ky = K3.shoulderY / sho[1];
  const torso = (v: V3): V3 => {
    const u = Math.max(0, Math.min(1, v[1] / sho[1]));
    const e = u * u * (3 - 2 * u);
    const kz = K3.hipZ / hip[2] + (K3.shoulderZ / sho[2] - K3.hipZ / hip[2]) * e;
    return [v[0] + (K3.shoulderX - sho[0]) * e, v[1] > sho[1] ? K3.shoulderY + v[1] - sho[1] : v[1] * (v[1] > 0 ? ky : 1), v[2] * kz];
  };
  const J: Partial<Record<Bone, V3>> = { pelvis: [0, 0, 0], spine: torso(head("spine04")), chest: torso(head("spine02")), neck: torso(head("neck01")), head: torso(head("head")) };
  // Membres : même direction, longueur de K3.
  type Seg = { from: V3; to: V3; at: V3; k: number };
  const seg: Partial<Record<Bone, Seg>> = {};
  const chain = (bone: Bone, from: V3, to: V3, start: V3, target: number | null): V3 => {
    const l = len(sub(to, from));
    const k = target == null ? 1 : target / l;
    seg[bone] = { from, to, at: start, k };
    J[bone] = start;
    return add(start, mul(norm(sub(to, from)), l * k));
  };
  for (const s of ["R", "L"] as Side[]) {
    const S = (b: string) => head(`${b}.${s}`);
    J[`clav${s}`] = torso(S("clavicle"));
    const elbow = chain(`upper${s}`, S("upperarm01"), S("lowerarm01"), torso(S("upperarm01")), K3.upper);
    const wrist = chain(`fore${s}`, S("lowerarm01"), S("wrist"), elbow, K3.fore);
    seg[`twist${s}`] = { ...seg[`fore${s}`]! };
    J[`twist${s}`] = lerp3(elbow, wrist, 0.5);
    const kn = chain(`hand${s}`, S("wrist"), S("finger3-1"), wrist, null);
    const f1 = chain(`fingerA${s}`, S("finger3-1"), S("finger3-2"), kn, null);
    chain(`fingerB${s}`, S("finger3-2"), tail(`finger3-3.${s}`), f1, null);
    const knee = chain(`thigh${s}`, S("upperleg01"), S("lowerleg01"), torso(S("upperleg01")), K3.thigh);
    const ankle = chain(`shin${s}`, S("lowerleg01"), S("foot"), knee, K3.shin);
    const tb = chain(`foot${s}`, S("foot"), S("toe3-1"), ankle, null);
    chain(`toe${s}`, S("toe3-1"), tail(`toe3-3.${s}`), tb, null);
  }
  // Les pivots du buste ne bougent pas la peau au repos : les mêmes pour les deux silhouettes (rig3d.ts).
  for (const [b, v] of Object.entries(REST3)) J[b as Bone] = [...v] as V3;
  const joints = J as Record<Bone, V3>;

  // Poids, puis position de chaque sommet dans le squelette ramené à K3.
  const acc: Map<number, number>[] = raw.map(() => new Map());
  for (const [name, list] of Object.entries(src.weights)) {
    const b = BONES3.indexOf(boneOf(name));
    for (const [i, w] of list) if (i < acc.length) acc[i].set(b, (acc[i].get(b) ?? 0) + w);
  }
  const skin = acc.map((m) => {
    const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((a, x) => a + x[1], 0) || 1;
    while (top.length < 4) top.push([0, 0]);
    return { b: top.map((x) => x[0]), w: top.map((x) => x[1] / sum) };
  });
  const headShift = sub(joints.neck, head("neck01"));
  const place = (b: Bone, v: V3): V3 => {
    const s = seg[b];
    if (s) {
      const d = norm(sub(s.to, s.from)), r = sub(v, s.from), a = dot(r, d);
      // Étirement le long du segment seulement ; au-delà des bouts, à l'échelle 1.
      const l = len(sub(s.to, s.from)), stretched = a < 0 ? a : a > l ? l * s.k + a - l : a * s.k;
      return add(s.at, add(sub(r, mul(d, a)), mul(d, stretched)));
    }
    return b === "neck" || b === "head" ? add(v, headShift) : torso(v);
  };
  const pos = raw.map((v, i) => skin[i].b.reduce<V3>((a, b, k) => (skin[i].w[k] ? add(a, mul(place(BONES3[b], v), skin[i].w[k])) : a), [0, 0, 0]));

  // Tête de mannequin : devant, la peau suit un rayon moyenné tout autour (ni yeux, ni bouche, un nez à peine marqué).
  // Poitrine et bas du bassin : quelques passes de lissage.
  const near: Set<number>[] = pos.map(() => new Set());
  for (const f of src.faces) f.forEach(([v], i) => { const n = f[(i + 1) % f.length][0]; near[v].add(n); near[n].add(v); });
  const hc: V3 = [joints.head[0] + 1.5, joints.head[1] + 5.5, 0];
  const heads = pos.flatMap((p, i) => (near[i].size && skin[i].b.some((b, k) => BONES3[b] === "head" && skin[i].w[k] > 0.5) ? [i] : []));
  const dirs = heads.map((i) => { const d = sub(pos[i], hc); return { d: norm(d), r: len(d) }; });
  // Le rayon « dehors » dans une direction : les creux (orbites, bouche) pèsent moins que la peau autour.
  const radius = (d: V3) => {
    let sum = 0, tot = 0;
    for (const o of dirs) { const c = dot(d, o.d); if (c < 0.6) continue; const w = Math.exp((c - 1) * 34) * Math.pow(o.r / 11, 6); sum += w * o.r; tot += w; }
    return tot ? sum / tot : 9;
  };
  const smoothNormal = new Map<number, [V3, number]>();
  heads.forEach((i, k) => {
    const { d } = dirs[k];
    const front = Math.max(0, Math.min(1, (d[0] + 0.05) / 0.35)) * Math.max(0, Math.min(1, (d[1] + 0.95) / 0.3)) * (1 - Math.max(0, Math.min(1, (Math.abs(d[2]) - 0.72) / 0.12)));
    if (!front) return;
    const t1 = orth([0, 1, 0], d), t2 = cross(d, t1), e = 0.06;
    const at2 = (q: V3) => { const n = norm(q); return mul(n, radius(n)); };
    const n = norm(cross(sub(at2(add(d, mul(t1, e))), at2(sub(d, mul(t1, e)))), sub(at2(add(d, mul(t2, e))), at2(sub(d, mul(t2, e))))));
    smoothNormal.set(i, [dot(n, d) < 0 ? mul(n, -1) : n, front]);
    pos[i] = lerp3(pos[i], add(hc, mul(d, radius(d))), front);
  });
  const breast = new Set([...(src.weights["breast.R"] ?? []), ...(src.weights["breast.L"] ?? [])].filter(([, w]) => w > 0.05).map(([i]) => i));
  for (let k = 0; k < 14; k++) {
    const next = [...breast].filter((i) => near[i]?.size).map((i) => [i, lerp3(pos[i], mul([...near[i]].reduce<V3>((a, j) => add(a, pos[j]), [0, 0, 0]), 1 / near[i].size), 0.5)] as [number, V3]);
    for (const [i, p] of next) pos[i] = p;
  }

  // Normales.
  const nor: V3[] = pos.map(() => [0, 0, 0]);
  for (const f of src.faces)
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [f[0][0], f[i][0], f[i + 1][0]];
      const n = cross(sub(pos[b], pos[a]), sub(pos[c], pos[a]));
      for (const v of [a, b, c]) nor[v] = add(nor[v], n);
    }
  const normals = nor.map((n, i) => { const s = smoothNormal.get(i); return s ? norm(lerp3(norm(n), s[0], s[1])) : norm(n); });
  return { pos, nor: normals, skin, joints, binds: bindFrames(joints) };
}

/** Les repères des os au repos, avec les mêmes conventions que le solveur (pose3d.ts). */
export function bindFrames(j: Record<Bone, V3>, palmsForward = false): Record<Bone, Basis> {
  const up: Basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const out: Partial<Record<Bone, Basis>> = { pelvis: up, spine: up, chest: up, neck: up, head: up };
  for (const s of ["R", "L"] as Side[]) {
    const g = (b: string) => j[`${b}${s}` as Bone];
    const upper = sub(g("fore"), g("upper")), fore = sub(g("hand"), g("fore")), hand = sub(g("fingerA"), g("hand"));
    // Axe de flexion du coude ; bras tendu, paumes vers l'avant (position anatomique) : de travers.
    const sg = s === "R" ? 1 : -1;
    const hinge = palmsForward ? orth([0, 0, 1], norm(add(norm(upper), norm(fore)))) : norm(cross(upper, fore));
    out[`clav${s}`] = frame(sub(g("upper"), g("clav")), [1, 0, 0]);
    out[`upper${s}`] = frame(upper, cross(hinge, norm(upper)));
    out[`fore${s}`] = frame(fore, cross(hinge, norm(fore)));
    // Paume : au repos, elle regarde vers le corps et un peu vers le bas (du côté où se plient les doigts).
    const curl = sub(g("fingerB"), g("fingerA"));
    const palm = palmsForward ? orth([1, 0, -0.25 * sg], norm(hand)) : orth(curl, norm(hand));
    out[`hand${s}`] = frame(hand, palm);
    out[`twist${s}`] = halfTwist(out[`fore${s}`]!, out[`hand${s}`]!, s === "R" ? 1 : -1);
    out[`fingerA${s}`] = frame(curl, sub(mul(norm(hand), -dot(norm(curl), palm)), mul(palm, -dot(norm(curl), norm(hand)))));
    out[`fingerB${s}`] = out[`fingerA${s}`]!;
    out[`thigh${s}`] = frame(sub(g("shin"), g("thigh")), [1, 0, 0]);
    out[`shin${s}`] = frame(sub(g("foot"), g("shin")), [1, 0, 0]);
    const toe = sub(g("toe"), g("foot"));
    out[`foot${s}`] = frame([toe[0], 0, toe[2]], [0, 1, 0]);
    out[`toe${s}`] = out[`foot${s}`]!;
  }
  return out as Record<Bone, Basis>;
}
