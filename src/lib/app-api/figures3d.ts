// Les figures en 3D pour l'app iPhone : l'orientation de chaque os le long de chaque trajet du geste. L'app les
// applique au corps qu'elle embarque (scripts/corps3d/), au tempo de `steps` ; elle n'a rien à calculer d'autre.
// Les poses ne dépendent pas des durées : deux crans qui ne changent que le tempo ont les mêmes trajets. Pur.
import { stepEfforts } from "@/lib/training/effort";
import { isSupine, poseBetween, props3, worksOn, type Pose3 } from "@/lib/training/pose3d";
import { BONES3 } from "@/lib/training/rig3d";
import { usesKettlebell } from "@/lib/training/library";
import type { Figure } from "@/lib/training/variants";

/** Échantillons par trajet, bouts compris : entre deux, l'app interpole les orientations. */
export const SAMPLES3 = 13;
const Q = 10_000; // quaternions en entiers (× 10 000)
const L = 100; // longueurs en centièmes d'unité

export const DRAWING3 = { bones: BONES3, samples: SAMPLES3, quat: Q, length: L };

const flat = (p: Pose3) => p.q.flatMap((q) => q.map((v) => Math.round(v * Q)));
const pt = (v: readonly number[]) => v.map((x) => Math.round(x * L));

export function figure3d(ex: string, { motion: m, depth: d }: Figure, kg: number | null) {
  const supine = d.supine ?? isSupine(m);
  // Les trajets entre deux poses, une seule fois chacun : le retour est l'aller à l'envers.
  const pairs = new Map<string, [number, number]>();
  let from = m.steps[m.steps.length - 1]?.to ?? 0;
  for (const s of m.steps) {
    if (s.to !== from) { const p: [number, number] = [Math.min(from, s.to), Math.max(from, s.to)]; pairs.set(p.join("-"), p); }
    from = s.to;
  }
  if (!pairs.size) pairs.set("0-0", [0, 0]);
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  const grow = (p: readonly number[], r: number) => { for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k] - r); max[k] = Math.max(max[k], p[k] + r); } };
  const paths = [...pairs.values()].map(([a, b]) => {
    const poses = Array.from({ length: a === b ? 1 : SAMPLES3 }, (_, i) => poseBetween(m, d, a, b, a === b ? 0 : i / (SAMPLES3 - 1), supine));
    for (const p of poses) {
      for (const [bone, j] of Object.entries(p.joints)) grow(j, bone === "head" ? 14 : /^(finger|hand|foot|toe)/.test(bone) ? 6 : 9);
      if (p.bell) grow(p.bell.p, 10);
    }
    return { from: a, to: b, root: poses.map((p) => pt(p.root)).flat(), q: poses.flatMap(flat), ...(poses[0].bell ? { bell: poses.flatMap((p) => [...pt(p.bell!.p), ...p.bell!.q.map((v) => Math.round(v * Q))]) } : {}) };
  });
  const center = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
  return {
    paths,
    efforts: stepEfforts(ex, m),
    props: props3(m, d).map((p) => ({ ...p, min: pt(p.min), max: pt(p.max) })),
    gear: m.gear ?? [],
    // De quoi cadrer : le milieu et la demi-taille de tout le geste, le meilleur point de vue (tour, hauteur).
    center: pt(center),
    half: pt([0, 1, 2].map((k) => (max[k] - min[k]) / 2)),
    view: d.view ?? [30, 10],
    works: worksOn(m, d) ?? null,
    alternate: !!d.alternate,
    kg: usesKettlebell(ex) ? kg : null,
  };
}
