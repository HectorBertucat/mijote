// Les composants : on cuisine à part des protéines, des féculents, des légumes et des sauces, en
// petites quantités, deux ou trois fois par semaine ; au repas, chacun compose son assiette avec ce
// qui est au frigo, et le code donne les grammes qui tiennent son repère. Module pur
// (tests/composants.test.ts), docs/composants.md.
//
// Assiette (composePlate) :
// - le légume et la sauce ont une portion fixe (celle du composant, sinon 150 g et 60 g : 40 à 60 g de sauce font le plat), bornée par
//   ce qui reste ;
// - la protéine porte les protéines : ses grammes visent le bas du repère plus un quart de l'écart, moins ce
//   qu'apportent les autres ; au moins une demi-portion (80 g cuits), au plus ce qui reste ;
// - le féculent remplit les kcal qui manquent jusqu'à la cible ; au plus 320 g cuits ;
// - trop de kcal (sauce riche, protéine grasse) : moins de féculent, puis moins de protéine, jamais
//   sous le bas du repère de protéines ;
// - tout est arrondi à 5 g.
//
// Rythme (planRound) : pour une tournée (les repas jusqu'à la tournée suivante), autant de chaque rôle
// que les assiettes types en demandent, partagé entre les composants choisis, plus une marge de 10 %.
import { z } from "zod";

export const ROLES = ["proteine", "feculent", "legume", "sauce"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = { proteine: "Protéine", feculent: "Féculent", legume: "Légume", sauce: "Sauce" };
export const ROLE_PLURAL: Record<Role, string> = { proteine: "Protéines", feculent: "Féculents", legume: "Légumes", sauce: "Sauces" };

/** Déclaration d'une fiche-composant (`component` dans le fichier de la recette). */
export const ComponentDecl = z.object({
  role: z.enum(ROLES),
  /** Poids cuit ÷ poids cru de tous les ingrédients pesés de la fiche (poulet rôti ≈ 0,75, riz ≈ 2,5). */
  cookedYield: z.number().positive().max(4),
  /** Portion fixe d'une assiette, en grammes cuits (légumes, sauces) ; sinon la règle du rôle. */
  portionG: z.number().positive().max(600).nullish(),
  /** Familles de goût (« curry », « tomate », « asiatique », « moutarde »…) : ce qui va avec quoi. */
  pairs: z.array(z.string()).default([]),
});
export type ComponentDecl = z.infer<typeof ComponentDecl>;

export const DEFAULT_PORTION: Record<Role, number> = { proteine: 150, feculent: 200, legume: 150, sauce: 60 };
export const PROTEIN_MIN_G = 80;
export const STARCH_MAX_G = 320;
export const MARGIN = 1.1;
const STEP = 5;
const r5 = (g: number) => Math.max(0, Math.round(g / STEP) * STEP);

/** Ce qu'il reste d'un composant cuit, et ce qu'il apporte par gramme. */
export interface StockLike {
  id: string;
  role: Role;
  label: string;
  leftG: number;
  kcalG: number | null;
  proteinG: number | null;
  portionG?: number | null;
}

export interface PlateTarget {
  kcal: number | null;
  kcalMax?: number | null;
  protein?: number | null;
  proteinMin?: number | null;
}

export interface PlatePart {
  stockId: string;
  role: Role;
  label: string;
  g: number;
  kcal: number | null;
  protein: number | null;
}

export interface Plate {
  parts: PlatePart[];
  kcal: number | null;
  protein: number | null;
  /** « ok » : dans le repère ; « court » : il manque (le frigo ne suffit pas) ; « riche » : au-dessus. */
  fit: "ok" | "court" | "riche" | "inconnu";
}

const kc = (s: StockLike, g: number) => (s.kcalG != null ? s.kcalG * g : null);
const pr = (s: StockLike, g: number) => (s.proteinG != null ? s.proteinG * g : null);

/** Les grammes de chaque composant choisi pour tenir le repère d'une personne. */
export function composePlate(picks: Partial<Record<Role, StockLike>>, t: PlateTarget): Plate {
  const g: Partial<Record<Role, number>> = {};
  const cap = (role: Role, x: number) => Math.min(r5(x), r5(picks[role]!.leftG));
  for (const role of ["legume", "sauce"] as const) if (picks[role]) g[role] = cap(role, picks[role]!.portionG ?? DEFAULT_PORTION[role]);
  const fixedProt = (["legume", "sauce"] as const).reduce((s, role) => s + (picks[role] ? (pr(picks[role]!, g[role]!) ?? 0) : 0), 0);
  const p = picks.proteine;
  const f = picks.feculent;
  // On vise le bas du repère de protéines plus un quart de l'écart : assez, sans manger toute la place du féculent.
  const protTarget = t.proteinMin != null && t.protein != null ? t.proteinMin + (t.protein - t.proteinMin) / 2 : (t.protein ?? t.proteinMin ?? null);
  if (p) {
    const want = protTarget != null && p.proteinG ? (protTarget - fixedProt) / p.proteinG : (p.portionG ?? DEFAULT_PORTION.proteine);
    g.proteine = cap("proteine", Math.max(PROTEIN_MIN_G, want));
  }
  const kcalOf = () => ROLES.reduce((s, role) => s + (picks[role] && g[role] != null ? (kc(picks[role]!, g[role]!) ?? 0) : 0), 0);
  if (f) {
    if (t.kcal != null && f.kcalG) {
      // Le féculent apporte aussi un peu de protéines : on vise les kcal, il compte avec.
      const rest = t.kcal - kcalOf();
      g.feculent = cap("feculent", Math.min(STARCH_MAX_G, Math.max(0, rest / f.kcalG)));
    } else g.feculent = cap("feculent", f.portionG ?? DEFAULT_PORTION.feculent);
  }
  // Trop riche : moins de féculent, puis moins de protéine (jamais sous le bas du repère).
  const max = t.kcalMax ?? (t.kcal != null ? t.kcal * 1.08 : null);
  if (max != null && kcalOf() > max) {
    if (f && f.kcalG && g.feculent) g.feculent = r5(Math.max(0, g.feculent - (kcalOf() - max) / f.kcalG));
    if (p && p.kcalG && kcalOf() > max) {
      const floor = t.proteinMin != null && p.proteinG ? Math.max(PROTEIN_MIN_G, (t.proteinMin - fixedProt) / p.proteinG) : PROTEIN_MIN_G;
      g.proteine = Math.max(r5(floor), r5(g.proteine! - (kcalOf() - max) / p.kcalG));
    }
  }
  const parts: PlatePart[] = ROLES.filter((role) => picks[role] && g[role] != null).map((role) => {
    const s = picks[role]!;
    return { stockId: s.id, role, label: s.label, g: g[role]!, kcal: kc(s, g[role]!), protein: pr(s, g[role]!) };
  });
  const known = parts.length > 0 && parts.every((x) => x.kcal != null);
  const kcal = known ? Math.round(parts.reduce((s, x) => s + x.kcal!, 0)) : null;
  const protein = known ? Math.round(parts.reduce((s, x) => s + (x.protein ?? 0), 0)) : null;
  let fit: Plate["fit"] = "inconnu";
  if (kcal != null && t.kcal != null) {
    if (max != null && kcal > max + 1) fit = "riche";
    else if (kcal < t.kcal * 0.88 || (t.proteinMin != null && protein != null && protein < t.proteinMin - 1)) fit = "court";
    else fit = "ok";
  }
  return { parts, kcal, protein, fit };
}

// ─── Rythme : ce qu'une tournée cuisine ───

/** Un composant de la bibliothèque : sa fiche, ce qu'elle donne cuit, ses macros par gramme cuit. */
export interface ComponentRecipe {
  slug: string;
  name: string;
  role: Role;
  /** Grammes crus pesés de la fiche à ×1, et cuits (× cookedYield). */
  rawG: number;
  cookedG: number;
  kcalG: number | null;
  proteinG: number | null;
  portionG: number | null;
  fridgeDays: number;
  freezerOk: boolean;
  pairs: string[];
  status?: string;
  /** L'aliment principal (le plus lourd) : son dessin. */
  food?: string | null;
  /** Durée de la fiche (min) et temps aux mains, prep comprise, à ×1. */
  totalMin?: number;
  activeMin?: number;
}

/** Au-delà, un composant est « long » (un braisé) : un seul par tournée, et seulement le week-end. */
export const LONG_MIN = 70;
/** Temps aux mains visé pour une tournée (somme des fiches) ; au-delà, on choisit plus court. */
export const HANDS_BUDGET_MIN = 60;

export interface Eating {
  personId: string;
  /** Repas à couvrir pendant la tournée. */
  meals: number;
  target: PlateTarget;
}

export interface RoundItem {
  slug: string;
  name: string;
  role: Role;
  cookedG: number;
  /** Multiplicateur de la fiche (au 0,05 près). */
  scale: number;
}

export interface Round {
  items: RoundItem[];
  /** Ce qu'une assiette type donne à chacun (pour le dire). */
  plates: { personId: string; plate: Plate }[];
  /** La tournée couvre plus de jours que ne tient un composant au frigo. */
  tooLong: { slug: string; name: string; fridgeDays: number }[];
}

const asStock = (c: ComponentRecipe): StockLike => ({ id: c.slug, role: c.role, label: c.name, leftG: 1e9, kcalG: c.kcalG, proteinG: c.proteinG, portionG: c.portionG });

const avgStock = (role: Role, list: ComponentRecipe[]): StockLike | undefined => {
  if (!list.length) return undefined;
  const mean = (f: (c: ComponentRecipe) => number | null) => {
    const v = list.map(f).filter((x): x is number => x != null);
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
  };
  return { id: role, role, label: role, leftG: 1e9, kcalG: mean((c) => c.kcalG), proteinG: mean((c) => c.proteinG), portionG: mean((c) => c.portionG) };
};

/**
 * Les quantités d'une tournée : les repas de chacun jusqu'à la tournée suivante se partagent à parts
 * égales entre les composants d'un même rôle ; pour chacun, les grammes d'une assiette où il est choisi
 * (les autres rôles à leur moyenne), plus 10 % de marge.
 */
export function planRound(chosen: ComponentRecipe[], eating: Eating[], days: number): Round {
  const byRole = (role: Role) => chosen.filter((c) => c.role === role);
  const typical: Partial<Record<Role, StockLike>> = {};
  for (const role of ROLES) {
    const s = avgStock(role, byRole(role));
    if (s) typical[role] = s;
  }
  const items: RoundItem[] = [];
  for (const role of ROLES) {
    const list = byRole(role);
    for (const c of list) {
      let cooked = 0;
      for (const e of eating) {
        const plate = composePlate({ ...typical, [role]: asStock(c) }, e.target);
        cooked += (plate.parts.find((p) => p.role === role)?.g ?? 0) * (e.meals / list.length);
      }
      cooked *= MARGIN;
      if (cooked <= 0 || c.cookedG <= 0) continue;
      const scale = Math.max(0.25, Math.ceil((cooked / c.cookedG) * 20) / 20);
      items.push({ slug: c.slug, name: c.name, role, cookedG: Math.round(c.cookedG * scale), scale });
    }
  }
  const plates = eating.map((e) => ({ personId: e.personId, plate: composePlate(typical, e.target) }));
  const tooLong = chosen.filter((c) => c.fridgeDays < days).map((c) => ({ slug: c.slug, name: c.name, fridgeDays: c.fridgeDays }));
  return { items, plates, tooLong };
}

/** La viande d'une protéine (poulet, porc, bœuf, poisson…), d'après son aliment principal : deux protéines d'une tournée n'ont pas la même. */
export function meatOf(c: Pick<ComponentRecipe, "food" | "slug">): string {
  const t = `${c.food ?? ""} ${c.slug}`;
  if (/poulet|dinde|volaille/.test(t)) return "volaille";
  if (/porc|saucisse|chorizo|merguez|echine/.test(t)) return "porc";
  if (/boeuf|paleron|hache|veau/.test(t)) return "boeuf";
  if (/saumon|thon|poisson|cabillaud|lieu/.test(t)) return "poisson";
  if (/oeuf/.test(t)) return "oeuf";
  return c.slug;
}

/** Petit hachage stable (départager sans suivre l'alphabet : l'ordre change avec la graine). */
const mix = (s: string, seed: number) => {
  let h = seed | 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x5bd1e995) >>> 0;
  return h / 2 ** 32;
};

/**
 * Choisit les composants d'une tournée : `perRole` de chaque rôle, en évitant ceux des tournées d'avant
 * (on ne mange pas deux fois de suite la même chose), en préférant les recettes aimées et des sauces qui
 * vont avec les protéines (familles de goût communes). Deux protéines d'une tournée sont de viandes
 * différentes. À égalité, l'ordre change avec `seed` (le jour de la tournée), pas l'alphabet. Au plus un
 * composant long (braisé), seulement si `allowLong` ; le temps aux mains reste sous HANDS_BUDGET_MIN quand
 * c'est possible. `exclude` : écartés à la main (« Autre »).
 */
export function pickRound(lib: ComponentRecipe[], perRole: Record<Role, number>, previous: string[] = [], opts: { allowLong?: boolean; seed?: number; exclude?: string[] } = {}): ComponentRecipe[] {
  const prev = new Map<string, number>();
  previous.forEach((slug, i) => prev.set(slug, Math.max(prev.get(slug) ?? 0, i + 1)));
  const excluded = new Set(opts.exclude ?? []);
  const seed = opts.seed ?? 0;
  // Le plus récent coûte le plus : on fait tourner toute la bibliothèque.
  const score = (c: ComponentRecipe) => (prev.has(c.slug) ? 10 + prev.get(c.slug)! : 0) + (c.status === "liked" ? -1 : 0) + mix(c.slug, seed);
  const out: ComponentRecipe[] = [];
  let longs = 0;
  let hands = 0;
  for (const role of ["proteine", "feculent", "legume", "sauce"] as const) {
    const all = lib.filter((c) => c.role === role);
    let list = all.filter((c) => !excluded.has(c.slug));
    if (list.length < perRole[role]) list = [...list, ...all.filter((c) => excluded.has(c.slug))];
    const tastes = new Set(out.filter((c) => c.role === "proteine").flatMap((c) => c.pairs));
    const pairBonus = (c: ComponentRecipe) => (role === "sauce" && c.pairs.some((x) => tastes.has(x)) ? -5 : 0);
    list = [...list].sort((a, b) => score(a) + pairBonus(a) - (score(b) + pairBonus(b)));
    const taken: ComponentRecipe[] = [];
    const ok = (c: ComponentRecipe, strict: boolean) => {
      if (taken.includes(c)) return false;
      if ((c.totalMin ?? 0) > LONG_MIN && (!opts.allowLong || longs >= 1)) return false;
      // Deux protéines : deux viandes ; deux sauces : deux familles de goût.
      if (role === "proteine" && taken.some((x) => meatOf(x) === meatOf(c))) return false;
      if (strict && role === "sauce" && taken.some((x) => x.pairs.some((p) => c.pairs.includes(p)))) return false;
      if (strict && hands + (c.activeMin ?? 0) > HANDS_BUDGET_MIN && list.some((x) => !taken.includes(x) && x !== c && (x.activeMin ?? 0) < (c.activeMin ?? 0) && score(x) < 10)) return false;
      return true;
    };
    const take = (c: ComponentRecipe) => {
      taken.push(c);
      hands += c.activeMin ?? 0;
      if ((c.totalMin ?? 0) > LONG_MIN) longs++;
    };
    for (const c of list) if (taken.length < perRole[role] && ok(c, true)) take(c);
    // Rien ne convient tout à fait : le plus court d'abord, toujours sans doubler une viande.
    for (const c of [...list].sort((a, b) => (a.activeMin ?? 0) - (b.activeMin ?? 0))) if (taken.length < perRole[role] && ok(c, false)) take(c);
    out.push(...taken);
  }
  return out;
}

/** Jours d'une tournée : de son jour jusqu'à la suivante (la semaine boucle). `sessionDays` : 0 = lundi … 6 = dimanche. */
export function roundSpans(sessionDays: number[]): { day: number; days: number }[] {
  const d = [...new Set(sessionDays)].filter((x) => x >= 0 && x <= 6).sort((a, b) => a - b);
  if (!d.length) return [];
  return d.map((day, i) => ({ day, days: ((d[(i + 1) % d.length] - day + 7) % 7) || 7 }));
}
