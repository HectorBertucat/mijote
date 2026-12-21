// Planche d'aperçu des figures 3D : pnpm corps3d:apercu [ids séparés par des virgules] [fichier.png] [--femme]
// Une ligne par exercice (« bwDip:3 » : à ce cran) : ses poses clés, vues du point de vue de l'app, puis de profil, de face et de dos.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MUSCLES_ALL, musclesOf } from "../../src/lib/training/muscles";
import { MOTIONS } from "../../src/lib/training/figures";
import { libraryFigure } from "../../src/lib/training/variants";
import { LIBRARY } from "../../src/lib/training/library";
import { poseBetween, props3, worksOn, type Pose3 } from "../../src/lib/training/pose3d";
import { add, apply, compose, fromQuat, mul, sub, transpose, type V3 } from "../../src/lib/training/quat";
import { BONES3, PARENT3 } from "../../src/lib/training/rig3d";
import { bakeMuscles, buildBody, type Body } from "./corps";
import { box, kettlebell } from "./objets";
import { png, render, sheet, type Mesh } from "./rendu";
import { loadSource, type Source } from "./source";

const S = 1024;

export function posed(src: Source, body: Body, tex: Uint8Array, pose: Pose3, load: Record<string, number>, top: boolean, only?: "R" | "L"): Mesh {
  const R = pose.q.map((q, i) => compose(fromQuat(q), transpose(body.binds[BONES3[i]])));
  const at: V3[] = [];
  BONES3.forEach((b, i) => {
    const p = PARENT3[b];
    at[i] = p ? add(at[BONES3.indexOf(p)], apply(R[BONES3.indexOf(p)], sub(body.joints[b], body.joints[p]))) : pose.root;
  });
  const P = body.pos.map((v, i) => body.skin[i].b.reduce<V3>((a, b, k) => (body.skin[i].w[k] ? add(a, mul(add(at[b], apply(R[b], sub(v, body.joints[BONES3[b]]))), body.skin[i].w[k])) : a), [0, 0, 0]));
  const N = body.nor.map((v, i) => body.skin[i].b.reduce<V3>((a, b, k) => (body.skin[i].w[k] ? add(a, mul(apply(R[b], v), body.skin[i].w[k])) : a), [0, 0, 0]));
  const pos: V3[] = [], nor: V3[] = [], uv: [number, number][] = [], tri: number[] = [];
  for (const f of src.faces) {
    const o = pos.length;
    for (const [v, t] of f) { pos.push(P[v]); nor.push(N[v]); uv.push(src.uvs[t]); }
    for (let i = 1; i + 1 < f.length; i++) tri.push(o, o + i, o + i + 1);
  }
  const owner = src.faces.flatMap((f) => f.map(([v]) => v));
  const shade = (q: [number, number] | null, vertex: number): V3 => {
    const x = Math.min(S - 1, Math.floor(q![0] * S)), y = Math.min(S - 1, Math.floor((1 - q![1]) * S)), o = (y * S + x) * 4;
    const w = tex[o] ? (load[MUSCLES_ALL[tex[o] / 8 - 1]] ?? 0) : 0;
    const off = only && (body.pos[owner[vertex]][2] >= 0 ? "R" : "L") !== only;
    const h = tex[o + 1] / 255, m = Math.min(1, h * 2.2);
    const cloth = tex[o + 3] === 255 || (top && tex[o + 3] === 128);
    const base: V3 = cloth ? [96, 100, 116] : [226, 216, 204];
    const hot: V3 = off ? base : w === 3 ? [226, 74, 44] : w === 2 ? [236, 140, 84] : w === 1 ? [232, 186, 150] : base;
    const g = 0.78 + 0.22 * h;
    return [0, 1, 2].map((d) => (base[d] + (hot[d] - base[d]) * m) * g) as V3;
  };
  return { pos, nor, uv, tri, shade };
}

async function main() {
  const args = process.argv.slice(2);
  const female = args.includes("--femme");
  const [list, out = "corps3d.png"] = args.filter((a) => !a.startsWith("--"));
  const ids = list ? list.split(",") : Object.keys(MOTIONS);
  const dir = join(tmpdir(), "mijote-corps3d");
  const src = await loadSource(dir);
  const body = await buildBody(dir, src, female ? "female" : "male", female ? 0.5 : 0.7);
  const tex = bakeMuscles(src, body, S);
  const W = Number(process.env.TAILLE ?? 300), H = W, tiles: Uint8Array[] = [];
  // « bwDip:3 » : l'exercice au cran 3 de son échelle.
  for (const name of ids) {
    const [id, level] = name.split(":");
    const { motion: m, depth: d } = libraryFigure(id, Number(level ?? 0))!, v = d.view ?? [30, 10];
    const last = m.keys.length - 1;
    const frames = last ? [0, 0.5, 1].map((e) => poseBetween(m, d, 0, last, e)) : [poseBetween(m, d, 0, 0, 0)];
    while (frames.length < 3) frames.push(frames[0]);
    const pts = frames.flatMap((f) => [...Object.values(f.joints), ...(f.bell ? [f.bell.p] : [])]);
    const c = [0, 1, 2].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2) as V3;
    const r = Math.max(...pts.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]))) + 14;
    const load = musclesOf(id, LIBRARY[id]);
    const shot = (f: Pose3, yaw: number, pitch: number) => {
      const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180, D = r / Math.sin((17 * Math.PI) / 180);
      const meshes = [posed(src, body, tex, f, load, female, worksOn(m, d)), ...props3(m, d).map(box), box({ kind: "sol", min: [c[0] - r, -1, -r], max: [c[0] + r, 0, r] })];
      if (f.bell) meshes.push(kettlebell(f.bell));
      return render(W, H, { eye: add(c, [Math.sin(a) * Math.cos(b) * D, Math.sin(b) * D, Math.cos(a) * Math.cos(b) * D]), at: c, fov: 34 }, meshes);
    };
    tiles.push(shot(frames[0], v[0], v[1]), shot(frames[1], v[0], v[1]), shot(frames[2], v[0], v[1]), shot(frames[2], 0, 4), shot(frames[2], 88, 6), shot(frames[2], -120, 14));
    console.log(`${name} : ligne ${tiles.length / 6}`);
  }
  const p = sheet(W, H, tiles, 6);
  writeFileSync(out, png(p.w, p.h, p.data));
}
main();
