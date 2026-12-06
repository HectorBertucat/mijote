// Vérifie chaque pack de recettes (packs/*.json des dossiers de recettes) dans une cuisine réelle :
// recettes présentes, au moins deux, portions visées atteintes, session planifiée sans erreur, sans
// récipient qui déborde ni surface de four qui manque, et les fournées remises à la quantité.
//
// pnpm plan:packs                        → la base de l'instance (MIJOTE_DATA_DIR), en lecture
// pnpm plan:packs -- --db <fichier.db>   → une autre base (une copie)
// options : --pack <slug>  --max <minutes> (durée de session à ne pas dépasser, 180 par défaut)
// Code 1 si un pack est en défaut.
import { openDb } from "@/lib/db/open";
import { listPacks, readPacks } from "@/lib/packs/store";
import { fmtMin } from "@/components/semaine/format";

const argv = process.argv.slice(2);
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const { db } = openDb(opt("db"));
const max = Number(opt("max") ?? 180);
const { errors } = readPacks();
for (const e of errors) console.log(`✖ fichier illisible : ${e}`);
let failed = errors.length;
const cards = listPacks(db).filter((c) => !opt("pack") || c.slug === opt("pack"));
if (!cards.length) console.log("Aucun pack.");
for (const c of cards) {
  const problems: string[] = [];
  if (c.missing.length) problems.push(`recettes absentes : ${c.missing.join(", ")}`);
  if (c.target && c.portions < c.target) problems.push(`${c.portions} portions pour ${c.target} visées`);
  if (c.plan) {
    problems.push(...c.plan.errors, ...c.plan.warnings);
    if (c.plan.totalMin > max) problems.push(`session de ${fmtMin(c.plan.totalMin)}, plus que ${fmtMin(max)}`);
  }
  console.log(`${problems.length ? "✖" : "✓"} ${c.name} (${c.slug}) : ${c.portions} portions${c.target ? `/${c.target}` : ""}${c.plan ? `, session ${fmtMin(c.plan.totalMin)} (actif ${fmtMin(c.plan.activeMin)})` : ""}`);
  for (const i of c.items) console.log(`    ${i.name} ×${i.factor} : ${i.units} unités, ≈ ${i.portions} portions`);
  for (const p of problems) console.log(`    ✖ ${p}`);
  if (problems.length) failed++;
}
if (failed) process.exit(1);
