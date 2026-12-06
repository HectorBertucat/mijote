// Les packs de recettes en base et sur disque : lecture des fichiers, vue pour la Semaine (avec la
// durée de session planifiée, gardée en mémoire), prise d'un pack.
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { inArray } from "drizzle-orm";
import type { Db } from "@/lib/db/open";
import { people, recipes } from "@/lib/db/schema";
import { recipesDirs } from "@/seed/bootstrap";
import { planSession } from "@/lib/session/planner";
import { loadPlannerRecipes, loadResources } from "@/lib/session/store";
import { setSelection } from "@/lib/week/store";
import { baseUnitsOf, mergePacks, packView, type PackInput, type PackView } from "./core";

/** Les packs des dossiers de recettes (`packs/*.json`), l'instance d'abord. */
export function readPacks(dirs: string[] = recipesDirs()): { packs: PackInput[]; errors: string[] } {
  const byDir = dirs.map((d) => {
    const dir = path.join(d, "packs");
    if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".json") && !f.startsWith("."))
      .sort()
      .flatMap((f) => {
        try {
          return [{ file: f, raw: JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) as unknown }];
        } catch {
          return [{ file: f, raw: null }];
        }
      });
  });
  return mergePacks(byDir);
}

export interface PackPlan {
  totalMin: number;
  activeMin: number;
  /** Ce qui ne tient pas (récipient trop petit, surface du four), en clair. */
  warnings: string[];
  errors: string[];
}

export type PackCard = PackView & { plan: PackPlan | null };

const g = globalThis as unknown as { __mijotePackPlans?: Map<string, PackPlan> };
const plans = (g.__mijotePackPlans ??= new Map());

/** La session d'un pack, planifiée avec la cuisine réelle (gardée tant que pack, fiches et cuisine ne changent pas). */
export function packPlan(db: Db, pack: PackInput): PackPlan | null {
  const slugs = pack.recipes.map((r) => r.slug);
  const rows = db.select({ slug: recipes.slug, hash: recipes.fixtureHash, updatedAt: recipes.updatedAt }).from(recipes).where(inArray(recipes.slug, slugs)).all();
  if (rows.length !== slugs.length) return null;
  const res = loadResources(db);
  const key = crypto.createHash("sha256").update(JSON.stringify([pack, rows, res])).digest("hex");
  const hit = plans.get(key);
  if (hit) return hit;
  const scales = Object.fromEntries(pack.recipes.map((r) => [r.slug, r.factor]));
  const p = planSession(loadPlannerRecipes(db, slugs, scales), res, { mode: "solo" });
  const out: PackPlan = {
    totalMin: p.totalMin,
    activeMin: p.activeMin,
    warnings: p.warnings.filter((w) => /qui n'en prend que|cm²|il manque/i.test(w)),
    errors: p.errors.map((e) => e.message),
  };
  if (plans.size > 200) plans.clear();
  plans.set(key, out);
  return out;
}

/** Les packs que la bibliothèque permet, avec leurs portions dans ce foyer et la durée de session. */
export function listPacks(db: Db, opts: { plan?: boolean } = {}): PackCard[] {
  const { packs } = readPacks();
  if (!packs.length) return [];
  const lib = db.select({ slug: recipes.slug, name: recipes.name, servingsUnits: recipes.servingsUnits, kcalUnit: recipes.kcalUnit, proteinUnit: recipes.proteinUnit }).from(recipes).all();
  const base = baseUnitsOf(db.select({ portionUnits: people.portionUnits }).from(people).all());
  return packs.map((p) => {
    const v = packView(p, lib, base);
    return { ...v, plan: opts.plan !== false && !v.missing.length ? packPlan(db, p) : null };
  });
}

export class PackError extends Error {}

/** Prend un pack pour la semaine : ses recettes remplacent la sélection, à ses quantités. */
export function takePack(db: Db, weekStart: string, slug: string): PackView {
  const pack = readPacks().packs.find((p) => p.slug === slug);
  if (!pack) throw new PackError("Pack introuvable.");
  const card = listPacks(db, { plan: false }).find((p) => p.slug === slug)!;
  if (card.missing.length) throw new PackError(`Recettes absentes de la bibliothèque : ${card.missing.join(", ")}.`);
  setSelection(db, weekStart, pack.recipes.map((r) => ({ slug: r.slug, factor: r.factor })));
  return card;
}
