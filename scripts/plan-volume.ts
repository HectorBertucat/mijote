// Chaque recette à une quantité donnée, vérifiée étape par étape : fournées assez nombreuses pour la
// charge de leur récipient, étape jamais annoncée plus courte que ses sous-étapes, récipients qui débordent.
//
// pnpm plan:volume                          → recettes du seed, cuisine de test, 14 portions de 5 unités
// pnpm plan:volume -- --db <fichier.db>     → les recettes et la cuisine d'une base (une copie, en lecture)
// options : --portions 14  --parts 5 (unités d'une portion)  --recette <slug>
// Sortie : une ligne par recette (durée, prep, actif, fournées), les alertes ; code 1 si une saisie
// dépasse la charge de son récipient ou si une étape est annoncée plus courte que ses sous-étapes.
import fs from "fs";
import { openDb } from "@/lib/db/open";
import { recipes } from "@/lib/db/schema";
import { searCapacityG } from "@/lib/session/batches";
import { planSession, type PlannerRecipe, type PlannerResources } from "@/lib/session/planner";
import { loadPlannerRecipes, loadResources } from "@/lib/session/store";
import { load, RES } from "../tests/helpers";

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const portions = Number(opt("portions") ?? 14);
const parts = Number(opt("parts") ?? 5);
const only = opt("recette");
const file = opt("db");

let res: PlannerResources = RES;
let list: { slug: string; units: number; get: (scale: number) => PlannerRecipe }[];
if (file) {
  const { db } = openDb(file);
  res = loadResources(db);
  list = db
    .select({ slug: recipes.slug, units: recipes.servingsUnits })
    .from(recipes)
    .all()
    .map((r) => ({ ...r, get: (scale: number) => loadPlannerRecipes(db, [r.slug], { [r.slug]: scale })[0] }));
} else {
  list = fs
    .readdirSync("src/seed/recipes")
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => {
      const r = load(f);
      const units = (JSON.parse(fs.readFileSync(`src/seed/recipes/${f}`, "utf8")) as { servingsUnits: number }).servingsUnits;
      return { slug: r.slug, units, get: (scale: number) => ({ ...r, scale }) };
    });
}
if (only) list = list.filter((r) => r.slug === only);

const eq = new Map(res.equipment.map((e) => [e.id, e]));
let failed = 0;
console.log(`${portions} portions de ${parts} unités\n`);
for (const r of list) {
  const scale = (portions * parts) / r.units;
  const plan = planSession([r.get(scale)], res, { mode: "solo" });
  const problems: string[] = [];
  const pans: string[] = [];
  for (const s of plan.steps) {
    const sum = (s.phases ?? []).reduce((x, p) => x + p.min, 0);
    // Une étape annoncée plus courte que ses sous-étapes : le temps manque au plan.
    if (s.phases?.length && sum > s.durationMin + 1 && !s.tasks) problems.push(`${s.id} : ${s.durationMin} min annoncées, ${Math.round(sum * 10) / 10} min de sous-étapes`);
    const n = Math.max(0, ...(s.phases ?? []).map((p) => p.batch ?? 0));
    if (!n || !s.equipmentId) continue;
    const cap = searCapacityG(eq.get(s.equipmentId));
    const seared = (s.ingredients ?? []).filter((i) => i.phase != null && (s.phases ?? [])[i.phase]?.batch).reduce((x, i) => x + (i.grams ?? 0), 0);
    pans.push(`${s.equipmentName ?? s.equipmentId} ${n}×${seared ? `${Math.round(seared / n)} g` : "?"} ${s.durationMin} min`);
    if (cap && seared / n > cap * 1.25) problems.push(`${s.id} : ${Math.round(seared / n)} g par fournée, plus que les ${cap} g ${s.equipmentName ?? s.equipmentId}`);
  }
  console.log(`${r.slug.padEnd(42)} ×${scale.toFixed(2).padStart(5)}  ${String(plan.totalMin).padStart(5)} min (prep ${plan.prep.minutes}, actif ${plan.activeMin})  ${pans.join(" · ")}`);
  for (const w of plan.warnings) console.log(`    ⚠ ${w}`);
  for (const p of problems) console.log(`    ✖ ${p}`);
  if (problems.length) failed++;
}
if (failed) {
  console.log(`\n${failed} recette(s) en défaut`);
  process.exit(1);
}
