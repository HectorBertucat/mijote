// Les packs : des combinaisons de recettes qui vont ensemble pour une même session, à leurs
// quantités, prêtes à prendre d'un geste dans la Semaine (pur, tests/packs.test.ts).
//
// Un pack est un fichier `packs/<slug>.json` d'un dossier de recettes (src/seed/recipes/packs, ou
// celui de l'instance, MIJOTE_RECIPES_DIR/packs) : au moins deux recettes (on ne mange pas la même
// chose toute la semaine), chacune à son multiplicateur. Les quantités sont celles du pack, vérifiées
// une fois (pnpm plan:packs : la session tient dans la cuisine, sans récipient qui déborde) ; la
// Semaine ne les recalcule pas, elle répartit les repas.
import { z } from "zod";

export const PackInput = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  description: z.string().nullish(),
  /** Portions visées (repas), pour le dire et le vérifier. */
  portions: z.number().int().positive().nullish(),
  recipes: z
    .array(z.object({ slug: z.string().min(1), factor: z.number().positive().max(10).default(1) }))
    .min(2, "Un pack réunit au moins deux recettes.")
    .refine((rs) => new Set(rs.map((r) => r.slug)).size === rs.length, "Une recette n'apparaît qu'une fois dans un pack."),
  /** Comment la session s'organise, en une phrase (« le colombo mijote pendant que le four enchaîne… »). */
  tips: z.string().nullish(),
});
export type PackInput = z.infer<typeof PackInput>;

export interface PackRecipe {
  slug: string;
  name: string;
  servingsUnits: number;
  kcalUnit: number | null;
  proteinUnit: number | null;
}

export interface PackItem {
  slug: string;
  name: string;
  factor: number;
  /** Unités cuites (servings_units × multiplicateur). */
  units: number;
  /** Portions de la part de base du foyer. */
  portions: number;
}

export interface PackView {
  slug: string;
  name: string;
  description: string | null;
  tips: string | null;
  items: PackItem[];
  /** Recettes du pack absentes de la bibliothèque : le pack ne se prend pas. */
  missing: string[];
  units: number;
  portions: number;
  target: number | null;
}

/**
 * Ce que donne un pack dans ce foyer : ses recettes, leurs unités et leurs portions à la part de base
 * (`baseUnits` : la part moyenne des mangeurs, people.portion_units).
 */
export function packView(pack: PackInput, lib: PackRecipe[], baseUnits: number): PackView {
  const bySlug = new Map(lib.map((r) => [r.slug, r]));
  const missing = pack.recipes.filter((x) => !bySlug.has(x.slug)).map((x) => x.slug);
  const per = baseUnits > 0 ? baseUnits : 1;
  const items = pack.recipes
    .filter((x) => bySlug.has(x.slug))
    .map((x) => {
      const r = bySlug.get(x.slug)!;
      const units = Math.round(r.servingsUnits * x.factor);
      return { slug: r.slug, name: r.name, factor: x.factor, units, portions: Math.round((units / per) * 10) / 10 };
    });
  const units = items.reduce((s, i) => s + i.units, 0);
  return { slug: pack.slug, name: pack.name, description: pack.description ?? null, tips: pack.tips ?? null, items, missing, units, portions: Math.floor(units / per + 0.25), target: pack.portions ?? null };
}

/** La part de base moyenne du foyer (unités d'une portion). */
export function baseUnitsOf(people: { portionUnits: number | null }[]): number {
  const u = people.map((p) => p.portionUnits ?? 0).filter((x) => x > 0);
  return u.length ? u.reduce((s, x) => s + x, 0) / u.length : 0;
}

/** Les packs lus, un même slug gardé une fois : le premier dossier (l'instance) gagne. */
export function mergePacks(byDir: { file: string; raw: unknown }[][]): { packs: PackInput[]; errors: string[] } {
  const seen = new Set<string>();
  const packs: PackInput[] = [];
  const errors: string[] = [];
  for (const dir of byDir)
    for (const { file, raw } of dir) {
      const p = PackInput.safeParse(raw);
      if (!p.success) {
        errors.push(`${file} : ${p.error.issues.map((i) => i.message).join(", ")}`);
        continue;
      }
      if (seen.has(p.data.slug)) continue;
      seen.add(p.data.slug);
      packs.push(p.data);
    }
  return { packs, errors };
}
