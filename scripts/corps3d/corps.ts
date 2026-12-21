// Le corps 3D des figures : maillage MakeHuman (CC0) ramené au squelette de rig3d.ts, tête de mannequin, 27 os,
// et une texture qui dit où est chaque muscle. Rend de quoi écrire le fichier de l'app (generer.ts) et les
// aperçus (apercu.ts). Déterministe : mêmes sources, même résultat.
import { MUSCLES_ALL } from "../../src/lib/training/muscles";
import { BONES3, K3, REST3, type Bone, type Side } from "../../src/lib/training/rig3d";
import { add, cross, dot, frame, halfTwist, len, lerp3, mul, norm, orth, sub, type Basis, type V3 } from "../../src/lib/training/quat";
import { inside, PATCHES, type Region } from "./muscles";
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
function bindFrames(j: Record<Bone, V3>): Record<Bone, Basis> {
  const up: Basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const out: Partial<Record<Bone, Basis>> = { pelvis: up, spine: up, chest: up, neck: up, head: up };
  for (const s of ["R", "L"] as Side[]) {
    const g = (b: string) => j[`${b}${s}` as Bone];
    const upper = sub(g("fore"), g("upper")), fore = sub(g("hand"), g("fore")), hand = sub(g("fingerA"), g("hand"));
    const hinge = norm(cross(upper, fore)); // axe de flexion du coude
    out[`clav${s}`] = frame(sub(g("upper"), g("clav")), [1, 0, 0]);
    out[`upper${s}`] = frame(upper, cross(hinge, norm(upper)));
    out[`fore${s}`] = frame(fore, cross(hinge, norm(fore)));
    // Paume : au repos, elle regarde vers le corps et un peu vers le bas (du côté où se plient les doigts).
    const curl = sub(g("fingerB"), g("fingerA"));
    const palm = orth(curl, norm(hand));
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

/** Texture des muscles (RVBA) : numéro du muscle × 8, relief, fibres, vêtement (short 255, haut 128). */
export function bakeMuscles(src: Source, body: Body, size: number): Uint8Array {
  const img = new Uint8Array(size * size * 4);
  const filled = new Uint8Array(size * size);
  const J = body.joints;
  const slices = torsoAxis(src, body);
  const regionOf = (b: Bone): Region[] => {
    const n = b.replace(/[RL]$/, "");
    if (b === "pelvis") return ["torso", "thigh"];
    if (b === "spine" || b === "chest" || b === "neck") return ["torso"];
    if (n === "clav") return ["torso", "upper"];
    if (n === "upper") return ["upper", "torso"];
    if (n === "fore" || n === "twist") return ["fore", "upper"];
    if (n === "thigh") return ["thigh", "torso"];
    if (n === "shin") return ["shin", "thigh"];
    return [];
  };
  const limb = (r: Region, s: Side): { o: V3; b: Basis; l: number } | null => {
    const ends = { thigh: ["thigh", "shin"], shin: ["shin", "foot"], upper: ["upper", "fore"], fore: ["fore", "hand"] }[r as "thigh"];
    if (!ends) return null;
    const o = J[`${ends[0]}${s}` as Bone];
    const d = sub(J[`${ends[1]}${s}` as Bone], o);
    return { o, b: body.binds[`${ends[0]}${s}` as Bone], l: len(d) };
  };
  const limbs = Object.fromEntries((["R", "L"] as Side[]).flatMap((s) => (["thigh", "shin", "upper", "fore"] as Region[]).map((r) => [r + s, limb(r, s)!])));

  const paint = (p: V3, bones: Set<Bone>, px: number) => {
    const s: Side = p[2] >= 0 ? "R" : "L";
    const regions = new Set([...bones].flatMap(regionOf));
    const co: Partial<Record<Region, { th: number; h: number; sx: number; sy: number }>> = {};
    for (const r of regions) {
      if (r === "torso") {
        const cx = slices(p[1]);
        const z = Math.abs(p[2]), x = p[0] - cx;
        co[r] = { th: (Math.atan2(z, x) * 180) / Math.PI, h: p[1], sx: (Math.PI / 180) * Math.max(6, Math.hypot(x, z)), sy: 1 };
      } else {
        const L = limbs[r + s], d = sub(p, L.o);
        const x = dot(d, L.b[0]), z = dot(d, L.b[2]) * (s === "R" ? 1 : -1);
        // z du repère d'un membre qui pend (y vers le bas) regarde vers l'intérieur : on le retourne.
        co[r] = { th: (Math.atan2(-z, x) * 180) / Math.PI, h: dot(d, L.b[1]) / L.l, sx: (Math.PI / 180) * Math.max(3, Math.hypot(x, z)), sy: L.l };
      }
    }
    let best = 0, id = 0, fib = 0;
    for (const t of PATCHES) {
      const c = co[t.r];
      if (!c) continue;
      const w = t.p.some((q) => q[0] > 190) && c.th < 90 ? c.th + 360 : t.p.some((q) => q[0] < -90) && c.th > 90 ? c.th - 360 : c.th;
      const d = inside(t.p, w, c.h, c.sx, c.sy);
      if (d <= best) continue;
      best = d;
      id = t.m ? MUSCLES_ALL.indexOf(t.m) + 1 : 0;
      const a = ((t.f ?? 0) * Math.PI) / 180;
      const u = w * c.sx * Math.cos(a) - c.h * c.sy * Math.sin(a);
      fib = 0.5 + 0.5 * Math.sin(u * 5.2);
    }
    const h = Math.min(1, best / 3.2);
    const o = px * 4;
    img[o] = id * 8;
    img[o + 1] = Math.round(255 * Math.sqrt(1 - (1 - h) * (1 - h)));
    img[o + 2] = Math.round(255 * fib * Math.min(1, best / 1.2));
    const thigh = limbs["thigh" + s];
    const tt = dot(sub(p, thigh.o), thigh.b[1]) / thigh.l;
    const legs = regions.has("thigh");
    // Le haut s'arrête à l'aisselle : le bras commence à un cinquième de sa longueur.
    const armL = limbs["upper" + s], da = sub(p, armL.o), ta = dot(da, armL.b[1]) / armL.l;
    const arm = [...bones].some((b) => /^(fore|twist|hand|finger)/.test(b)) || ([...bones].some((b) => /^upper/.test(b)) && ta > 0.14 && len(sub(da, mul(armL.b[1], ta * armL.l))) < 6.6);
    img[o + 3] = !arm && ((legs && p[1] < 9.5 && tt < 0.36) || (!legs && p[1] < 9.5 && p[1] > -14)) ? 255 : !arm && p[1] > 26 && p[1] < 41 ? 128 : 0;
    filled[px] = 1;
  };

  for (const f of src.faces)
    for (let i = 1; i + 1 < f.length; i++) {
      const tri = [f[0], f[i], f[i + 1]];
      const [a, b, c] = tri.map(([, t]) => [src.uvs[t][0] * size - 0.5, (1 - src.uvs[t][1]) * size - 0.5]);
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-9) continue;
      const bones = new Set(tri.flatMap(([v]) => body.skin[v].b.filter((_, k) => body.skin[v].w[k] > 0.05).map((k) => BONES3[k])));
      const pad = 0.7;
      for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) - pad)); y <= Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1]) + pad)); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) - pad)); x <= Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0]) + pad)); x++) {
          let u = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
          let v = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
          const w = 1 - u - v;
          if (u < -0.02 || v < -0.02 || w < -0.02) continue;
          u = Math.max(0, u); v = Math.max(0, v);
          const p = add(add(mul(body.pos[tri[0][0]], u), mul(body.pos[tri[1][0]], v)), mul(body.pos[tri[2][0]], Math.max(0, w)));
          paint(p, bones, y * size + x);
        }
    }
  dilate(img, filled, size, 6);
  return img;
}

/** Le milieu du buste (avant-arrière) à chaque hauteur. */
function torsoAxis(src: Source, body: Body): (y: number) => number {
  const lo = new Map<number, number>(), hi = new Map<number, number>();
  const used = new Set(src.faces.flatMap((f) => f.map(([v]) => v)));
  for (const i of used) {
    const p = body.pos[i];
    if (Math.abs(p[2]) > 7 || !["pelvis", "spine", "chest"].includes(BONES3[body.skin[i].b[0]])) continue;
    const k = Math.round(p[1] / 3);
    lo.set(k, Math.min(lo.get(k) ?? 1e9, p[0]));
    hi.set(k, Math.max(hi.get(k) ?? -1e9, p[0]));
  }
  const c = (k: number) => { const kk = Math.max(-1, Math.min(15, k)); return ((lo.get(kk) ?? -8) + (hi.get(kk) ?? 8)) / 2; };
  return (y) => { const f = y / 3, k = Math.floor(f); return c(k) + (c(k + 1) - c(k)) * (f - k); };
}

/** Les pixels hors de la peau reprennent leur voisin : pas de liseré aux coutures de la texture. */
function dilate(img: Uint8Array, filled: Uint8Array, n: number, times: number) {
  for (let k = 0; k < times; k++) {
    const add: [number, number][] = [];
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const i = y * n + x;
        if (filled[i]) continue;
        const j = [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, y > 0 ? i - n : -1, y < n - 1 ? i + n : -1].find((q) => q >= 0 && filled[q]);
        if (j != null) add.push([i, j]);
      }
    for (const [i, j] of add) { filled[i] = 1; for (let c = 0; c < 4; c++) img[i * 4 + c] = img[j * 4 + c]; }
  }
}
