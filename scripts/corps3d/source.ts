// Source du corps 3D : le maillage de base, le squelette et les cibles de MakeHuman, publiés en CC0
// (LICENSE.ASSETS.md de leur dépôt). Téléchargés à la demande dans un dossier de travail, jamais commités.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data";
const FILES = {
  obj: "3dobjs/base.obj",
  skel: "rigs/default.mhskel",
  weights: "rigs/default_weights.mhw",
} as const;

export type V3 = [number, number, number];
export type Sex = "male" | "female";

export interface Source {
  verts: V3[];
  uvs: [number, number][];
  /** Faces du corps : couples (sommet, coordonnée de texture). */
  faces: [number, number][][];
  /** Os → sommets et poids. */
  weights: Record<string, [number, number][]>;
  /** Tête et queue de chaque os, en listes de sommets dont on prend le milieu. */
  joints: Record<string, number[]>;
  bones: Record<string, { head: string; tail: string }>;
}

async function fetched(dir: string, path: string): Promise<string> {
  const file = join(dir, path.replaceAll("/", "_"));
  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    const r = await fetch(`${BASE}/${path}`);
    if (!r.ok) throw new Error(`${path} : ${r.status}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  return readFileSync(file, "utf8");
}

export async function loadSource(dir: string): Promise<Source> {
  const [obj, skel, weights] = await Promise.all([fetched(dir, FILES.obj), fetched(dir, FILES.skel), fetched(dir, FILES.weights)]);
  const verts: V3[] = [];
  const uvs: [number, number][] = [];
  const faces: [number, number][][] = [];
  let group = "";
  for (const l of obj.split("\n")) {
    const a = l.trim().split(/\s+/);
    if (a[0] === "v") verts.push([+a[1], +a[2], +a[3]]);
    else if (a[0] === "vt") uvs.push([+a[1], +a[2]]);
    else if (a[0] === "g") group = a[1];
    else if (a[0] === "f" && group === "body")
      faces.push(a.slice(1).map((x) => { const [v, t] = x.split("/"); return [+v - 1, +t - 1] as [number, number]; }));
  }
  const s = JSON.parse(skel) as { joints: Source["joints"]; bones: Source["bones"] };
  return { verts, uvs, faces, weights: (JSON.parse(weights) as { weights: Source["weights"] }).weights, joints: s.joints, bones: s.bones };
}

/** Les sommets d'une silhouette : la base plus les cibles (jeune adulte, musclé, trois origines à parts égales). */
export async function shaped(dir: string, src: Source, sex: Sex, muscle: number): Promise<V3[]> {
  const T = "targets/macrodetails";
  const list: [string, number][] = [
    [`${T}/caucasian-${sex}-young.target`, 1 / 3],
    [`${T}/african-${sex}-young.target`, 1 / 3],
    [`${T}/asian-${sex}-young.target`, 1 / 3],
    [`${T}/universal-${sex}-young-maxmuscle-averageweight.target`, muscle],
  ];
  const out = src.verts.map((v) => [...v] as V3);
  for (const [path, w] of list) {
    for (const l of (await fetched(dir, path)).split("\n")) {
      if (!l || l[0] === "#") continue;
      const [i, x, y, z] = l.trim().split(/\s+/).map(Number);
      if (!out[i]) continue;
      out[i][0] += x * w;
      out[i][1] += y * w;
      out[i][2] += z * w;
    }
  }
  return out;
}
