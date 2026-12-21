// Planche d'aperçu des figures 3D : pnpm corps3d:apercu [ids séparés par des virgules] [fichier.png] [--sombre]
// Une ligne par exercice (« bwDip:3 » : à ce cran) : le geste vu du point de vue de l'app, puis de profil, de face
// et de dos. « repos » : le corps debout. TAILLE=600 agrandit, VUES=1 ne garde que la position dure.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIBRARY } from "../../src/lib/training/library";
import { MOTIONS } from "../../src/lib/training/figures";
import { MUSCLES_ALL, musclesOf } from "../../src/lib/training/muscles";
import { poseBetween, props3, worksOn, type Pose3 } from "../../src/lib/training/pose3d";
import { add, apply, compose, fromQuat, lerp3, mul, norm, sub, transpose, type V3 } from "../../src/lib/training/quat";
import { BONES3, PARENT3 } from "../../src/lib/training/rig3d";
import { libraryFigure } from "../../src/lib/training/variants";
import { buildBody } from "./corps";
import { buildFigure, KIND, loadEcorche, type Figure3D } from "./ecorche";
import { box, kettlebell } from "./objets";
import { linear, png, render, sheet, type Mesh } from "./rendu";
import { loadSource } from "./source";

export const DIR = join(tmpdir(), "mijote-corps3d");

export async function figure(): Promise<Figure3D> {
  const src = await loadSource(DIR);
  return buildFigure(await loadEcorche(DIR), src, await buildBody(DIR, src, "male", 0.7));
}

const C = { muscle: linear(0xb9b4af), tendon: linear(0xdedad3), bone: linear(0xe6e1d7), skin: linear(0xc6c1bb), prime: linear(0xe23a22), help: linear(0xee8a4c), steady: linear(0xeec19a) };

export function posed(f: Figure3D, pose: Pose3 | null, load: Record<string, number>, effort: number, only?: "R" | "L"): Mesh {
  const R = pose ? pose.q.map((q, i) => compose(fromQuat(q), transpose(f.binds[BONES3[i]]))) : BONES3.map((): [V3, V3, V3] => [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  const at: V3[] = [];
  BONES3.forEach((b, i) => { const p = PARENT3[b]; at[i] = p ? add(at[BONES3.indexOf(p)], apply(R[BONES3.indexOf(p)], sub(f.joints[b], f.joints[p]))) : (pose?.root ?? [0, 86, 0]); });
  const move = (l: V3[], dir: boolean) => l.map((v, i) => f.skin[i].b.reduce<V3>((a, b, k) => (f.skin[i].w[k] ? add(a, mul(dir ? apply(R[b], v) : add(at[b], apply(R[b], sub(v, f.joints[BONES3[b]]))), f.skin[i].w[k])) : a), [0, 0, 0]));
  const charge = f.pos.map((p, i) => (f.id[i] && !(only && (p[2] >= 0 ? "R" : "L") !== only) ? (load[MUSCLES_ALL[f.id[i] - 1]] ?? 0) : 0));
  return {
    pos: move(f.pos, false), nor: move(f.nor, true).map(norm), tri: f.tri,
    surface: (a, b, c, p, q, s) => {
      const m = (l: ArrayLike<number>) => p * l[a] + q * l[b] + s * l[c];
      const t = m(f.tendon), ao = m(f.ao), kind = f.kind[a];
      let base = kind === KIND.skin ? C.skin : kind === KIND.bone ? C.bone : lerp3(C.muscle, C.tendon, t);
      const line = 0.5 + 0.5 * Math.sin(m(f.fibre) * 5.5);
      let glow = 0;
      if (kind === KIND.muscle) base = mul(base, 0.965 + 0.05 * line * (1 - t));
      const w = charge[a];
      if (w) {
        const hot = w >= 3 ? C.prime : w === 2 ? C.help : C.steady, on = (w >= 3 ? 0.55 + 0.45 * effort : w === 2 ? 0.5 + 0.4 * effort : 0.45 + 0.3 * effort) * (1 - 0.82 * t);
        base = lerp3(base, mul(hot, 0.86 + 0.2 * line), on);
        glow = w >= 3 ? 0.35 * effort * on : 0.1 * effort * on;
      }
      return { c: base, ao, gloss: kind === KIND.skin ? 0.10 : 0.16 + 0.12 * (w ? 1 : 0), glow };
    },
  };
}

async function main() {
  const args = process.argv.slice(2), dark = args.includes("--sombre");
  const [list, out = "corps3d.png"] = args.filter((a) => !a.startsWith("--"));
  const names = list ? list.split(",") : Object.keys(MOTIONS);
  const cache = join(DIR, "figure.json");
  let f: Figure3D;
  if (process.env.GARDE && existsSync(cache)) f = JSON.parse(readFileSync(cache, "utf8"));
  else { f = await figure(); writeFileSync(cache, JSON.stringify(f, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v as Uint8Array) : v))); }
  console.log(`${f.pos.length} sommets, ${f.tri.length / 3} triangles`);
  const W = Number(process.env.TAILLE ?? 300), H = W, tiles: Uint8Array[] = [], one = !!process.env.VUES;
  const shot = (meshes: Mesh[], c: V3, r: number, yaw: number, pitch: number) => {
    const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180, D = r / Math.sin((14 * Math.PI) / 180);
    return render(W, H, { eye: add(c, [Math.sin(a) * Math.cos(b) * D, Math.sin(b) * D, Math.cos(a) * Math.cos(b) * D]), at: c, fov: 28 }, meshes, { dark, ground: c, radius: r });
  };
  for (const name of names) {
    if (name.startsWith("zoom")) {
      // « zoom@hauteur@rayon@tour » : un détail du corps debout.
      const [, y, r, yaw] = name.split("@").map(Number);
      tiles.push(shot([posed(f, null, { quadriceps: 3, pectoraux: 3, epaules: 2, dorsaux: 3, fessiers: 3, biceps: 1, abdos: 2, ischios: 3 }, 0.9)], [0, y, 0], r, yaw, 6));
      continue;
    }
    if (name === "repos") {
      const m = [posed(f, null, { quadriceps: 3, pectoraux: 3, epaules: 2, dorsaux: 3, fessiers: 3, biceps: 1, abdos: 2 }, 0.9)], n = [posed(f, null, {}, 0)];
      tiles.push(shot(n, [0, 84, 0], 90, 60, 6), shot(m, [0, 84, 0], 90, 60, 6), shot(m, [0, 84, 0], 90, -125, 8));
      continue;
    }
    const [id, level] = name.split(":");
    const { motion: m, depth: d } = libraryFigure(id, Number(level ?? 0))!, v = d.view ?? [30, 10], last = m.keys.length - 1;
    const frames = [0, 0.5, 1].map((e) => poseBetween(m, d, 0, last, e));
    const pts = frames.flatMap((x) => [...Object.values(x.joints), ...(x.bell ? [x.bell.p] : [])]);
    const c = [0, 1, 2].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2) as V3;
    const r = Math.max(...pts.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]))) + 14, load = musclesOf(id, LIBRARY[id]);
    const view = (x: Pose3, yaw: number, pitch: number, effort: number) => shot([posed(f, x, load, effort, worksOn(m, d)), ...props3(m, d).map(box), ...(x.bell ? [kettlebell(x.bell)] : [])], c, r, yaw, pitch);
    if (one) tiles.push(view(frames[2], v[0], v[1], 0.9));
    else tiles.push(view(frames[0], v[0], v[1], 0.3), view(frames[1], v[0], v[1], 0.7), view(frames[2], v[0], v[1], 1), view(frames[2], 0, 4, 1), view(frames[2], 88, 6, 1), view(frames[2], -120, 14, 1));
  }
  const p = sheet(W, H, tiles, one ? Math.min(3, tiles.length) : names.includes("repos") ? 3 : 6);
  writeFileSync(out, png(p.w, p.h, p.data));
}
if (process.argv[1]?.endsWith("apercu.ts")) main();
