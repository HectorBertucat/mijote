// Les composants en base : la bibliothèque (fiches avec `component`), les stocks au frigo (un par
// cuisson), les assiettes mangées (journal), la tournée à préparer. Le calcul est dans ./core (pur).
import { randomUUID } from "crypto";
import { and, asc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import type { Db } from "@/lib/db/open";
import { appSettings, componentStocks, componentTakes, recipeIngredients, recipes, recipeSteps } from "@/lib/db/schema";
import { gramsOfIngredient } from "@/lib/session/capacity";
import { DEFAULT_FRIDGE_DAYS, daysBetween, mealAt } from "@/lib/boxes/core";
import { todayParis } from "@/lib/health/store";
import { addEntry, deleteEntry, type LogMeal } from "@/lib/health/log";
import { loadEaters } from "@/lib/eaters/store";
import { addDays } from "@/lib/week/propose";
import { composePlate, pickRound, planRound, ROLES, roundSpans, type ComponentDecl, type ComponentRecipe, type Eating, type Plate, type PlateTarget, type Role, type Round, type StockLike } from "./core";

export class ComponentError extends Error {
  constructor(
    message: string,
    public status = 400
  ) {
    super(message);
  }
}

// ─── Bibliothèque ───

/** Les fiches-composants : grammes crus et cuits à ×1, macros par gramme cuit. */
export function componentLibrary(db: Db): ComponentRecipe[] {
  const rs = db.select().from(recipes).where(isNotNull(recipes.componentJson)).all().filter((r) => r.status !== "archived");
  if (!rs.length) return [];
  const ings = db.select().from(recipeIngredients).where(inArray(recipeIngredients.recipeId, rs.map((r) => r.id))).all();
  const steps = db.select({ recipeId: recipeSteps.recipeId, kind: recipeSteps.kind, durationMin: recipeSteps.durationMin, activeMin: recipeSteps.activeMin }).from(recipeSteps).where(inArray(recipeSteps.recipeId, rs.map((r) => r.id))).all();
  return rs.map((r) => {
    const st = steps.filter((x) => x.recipeId === r.id && x.kind !== "cool");
    const totalMin = st.reduce((s, x) => s + (x.durationMin ?? 0), 0);
    const activeMin = st.reduce((s, x) => s + (x.activeMin ?? x.durationMin ?? 0), 0);
    const decl = r.componentJson as ComponentDecl;
    const mine = ings.filter((i) => i.recipeId === r.id && !i.optional);
    const rawG = mine.reduce((s, i) => s + gramsOfIngredient(i), 0);
    const food = [...mine].sort((a, b) => gramsOfIngredient(b) - gramsOfIngredient(a))[0]?.foodId ?? null;
    const cookedG = rawG * decl.cookedYield;
    const kcal = r.kcalUnit != null ? r.kcalUnit * r.servingsUnits : null;
    const protein = r.proteinUnit != null ? r.proteinUnit * r.servingsUnits : null;
    return {
      slug: r.slug,
      name: r.name,
      role: decl.role,
      rawG,
      cookedG,
      kcalG: kcal != null && cookedG > 0 ? kcal / cookedG : null,
      proteinG: protein != null && cookedG > 0 ? protein / cookedG : null,
      portionG: decl.portionG ?? null,
      fridgeDays: r.fridgeDays ?? DEFAULT_FRIDGE_DAYS,
      freezerOk: r.freezerOk,
      pairs: decl.pairs ?? [],
      status: r.status,
      food,
      totalMin,
      activeMin,
    };
  });
}

export const isComponent = (r: { componentJson: unknown }) => r.componentJson != null;

// ─── Stocks ───

/** Un composant cuit dans une session (ou refait) : son stock, estimé d'après les grammes crus. */
export function addStock(db: Db, input: { slug: string; scale: number; cookedOn: string; sessionId?: string | null; grams?: number | null }, now = new Date()): string | null {
  const c = componentLibrary(db).find((x) => x.slug === input.slug);
  const r = db.select({ id: recipes.id }).from(recipes).where(eq(recipes.slug, input.slug)).get();
  if (!c || !r) return null;
  const g = input.grams != null && input.grams > 0 ? input.grams : Math.round(c.cookedG * input.scale);
  const id = randomUUID();
  const at = now.toISOString();
  db.insert(componentStocks)
    .values({ id, recipeId: r.id, slug: c.slug, role: c.role, label: c.name, sessionId: input.sessionId ?? null, cookedOn: input.cookedOn, fridgeDays: c.fridgeDays, freezerOk: c.freezerOk, cookedG: g, g, at, estimated: input.grams == null, kcalG: c.kcalG, proteinG: c.proteinG, portionG: c.portionG, createdAt: at, updatedAt: at })
    .run();
  return id;
}

export interface StockView extends StockLike {
  slug: string;
  cookedOn: string;
  fridgeDays: number;
  freezerOk: boolean;
  /** Jours restants au frigo (0 = à manger aujourd'hui, négatif = passé). */
  daysLeft: number;
  estimated: boolean;
  cookedG: number;
  food: string | null;
}

/** Ce qui reste au frigo, par rôle, le plus ancien d'abord. Un stock vide ou passé de plus de 2 jours se ferme. */
export function listStocks(db: Db, now = new Date()): StockView[] {
  const today = todayParis(now);
  const rows = db.select().from(componentStocks).where(eq(componentStocks.status, "open")).orderBy(asc(componentStocks.cookedOn)).all();
  if (!rows.length) return [];
  const foods = new Map(componentLibrary(db).map((c) => [c.slug, c.food ?? null]));
  const takes = db.select({ stockId: componentTakes.stockId, at: componentTakes.at, grams: componentTakes.grams }).from(componentTakes).where(inArray(componentTakes.stockId, rows.map((r) => r.id))).all();
  const out: StockView[] = [];
  const closing: string[] = [];
  for (const r of rows) {
    const leftG = Math.max(0, Math.round(r.g - takes.filter((t) => t.stockId === r.id && t.at >= r.at).reduce((s, t) => s + t.grams, 0)));
    const daysLeft = r.fridgeDays - daysBetween(r.cookedOn, today);
    if (leftG < 20 || daysLeft < -2) {
      closing.push(r.id);
      continue;
    }
    out.push({ id: r.id, slug: r.slug, role: r.role, label: r.label, leftG, kcalG: r.kcalG, proteinG: r.proteinG, portionG: r.portionG, cookedOn: r.cookedOn, fridgeDays: r.fridgeDays, freezerOk: r.freezerOk, daysLeft, estimated: r.estimated, cookedG: r.cookedG, food: foods.get(r.slug) ?? null });
  }
  if (closing.length) db.update(componentStocks).set({ status: "closed", closedAt: now.toISOString() }).where(inArray(componentStocks.id, closing)).run();
  return out;
}

/** Nouvelle pesée de ce qui reste. */
export function weighStock(db: Db, id: string, grams: number, now = new Date()) {
  if (!(grams >= 0 && grams < 20000)) throw new ComponentError("Poids hors de la plage attendue.");
  db.update(componentStocks).set({ g: grams, at: now.toISOString(), estimated: false, updatedAt: now.toISOString() }).where(eq(componentStocks.id, id)).run();
}

/** « C'est fini » (mangé, jeté ou congelé). */
export function closeStock(db: Db, id: string, now = new Date()) {
  db.update(componentStocks).set({ status: "closed", closedAt: now.toISOString() }).where(eq(componentStocks.id, id)).run();
}

// ─── Assiettes ───

/** Le repère d'un repas de chacun (Santé › Profil), pour composer son assiette. */
export function plateTargets(db: Db, now = new Date()): { id: string; name: string; target: PlateTarget }[] {
  return loadEaters(db, now).map((e) => ({
    id: e.id,
    name: e.name,
    target: e.ref ? { kcal: (e.ref.kcalMin + e.ref.kcalMax) / 2, kcalMax: e.ref.kcalMax, protein: (e.ref.proteinMin + e.ref.proteinMax) / 2, proteinMin: e.ref.proteinMin } : { kcal: e.baseUnits * 146, kcalMax: null, protein: null, proteinMin: null },
  }));
}

/** L'assiette proposée à une personne avec les composants choisis (ids de stocks). */
export function suggestPlate(db: Db, personId: string, stockIds: string[], now = new Date()): Plate {
  const stocks = listStocks(db, now).filter((s) => stockIds.includes(s.id));
  const picks: Partial<Record<Role, StockLike>> = {};
  for (const s of stocks) picks[s.role] ??= s;
  const t = plateTargets(db, now).find((p) => p.id === personId);
  if (!t) throw new ComponentError("Personne inconnue.", 404);
  return composePlate(picks, t.target);
}

/** « J'ai mangé ça » : les grammes de chaque composant sortent du stock, une ligne au journal. */
export function eatPlate(db: Db, personId: string, parts: { stockId: string; g: number }[], opts: { date?: string; meal?: LogMeal } = {}, now = new Date()): { plateId: string; kcal: number; protein: number } {
  const real = parts.filter((p) => p.g > 0);
  if (!real.length) throw new ComponentError("Rien de pris.");
  if (real.some((p) => !(p.g < 2000))) throw new ComponentError("Poids hors de la plage attendue.");
  return db.transaction((tx) => {
    const t = tx as unknown as Db;
    const rows = t.select().from(componentStocks).where(inArray(componentStocks.id, real.map((p) => p.stockId))).all();
    if (rows.length !== new Set(real.map((p) => p.stockId)).size) throw new ComponentError("Ce composant n'est plus au frigo.", 404);
    const plateId = randomUUID();
    const date = opts.date ?? todayParis(now);
    const meal = opts.meal ?? mealAt(Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "numeric", hour12: false }).format(now)));
    const lines = real.map((p) => {
      const r = rows.find((x) => x.id === p.stockId)!;
      return { r, g: Math.round(p.g), kcal: (r.kcalG ?? 0) * p.g, protein: (r.proteinG ?? 0) * p.g };
    });
    const kcal = Math.round(lines.reduce((s, l) => s + l.kcal, 0));
    const protein = Math.round(lines.reduce((s, l) => s + l.protein, 0));
    const entry = addEntry(t, { personId, date, meal, kind: "free", label: `Assiette : ${lines.map((l) => `${l.r.label.toLowerCase()} ${l.g} g`).join(", ")}`, kcal, proteinG: protein, source: "manual" });
    for (const l of lines) t.insert(componentTakes).values({ id: randomUUID(), stockId: l.r.id, plateId, personId, at: now.toISOString(), date, meal, grams: l.g, kcal: l.kcal, proteinG: l.protein, foodLogId: entry.id }).run();
    return { plateId, kcal, protein };
  });
}

/** Annule une assiette : sa ligne du journal part, ses grammes reviennent. */
export function undoPlate(db: Db, plateId: string) {
  db.transaction((tx) => {
    const t = tx as unknown as Db;
    const rows = t.select().from(componentTakes).where(eq(componentTakes.plateId, plateId)).all();
    if (!rows.length) throw new ComponentError("Assiette introuvable.", 404);
    if (rows[0].foodLogId) deleteEntry(t, rows[0].foodLogId);
    t.delete(componentTakes).where(eq(componentTakes.plateId, plateId)).run();
    t.update(componentStocks).set({ status: "open", closedAt: null }).where(inArray(componentStocks.id, rows.map((r) => r.stockId))).run();
  });
}

/** Les assiettes récentes d'une personne (pour annuler). */
export function recentPlates(db: Db, personId: string, now = new Date(), days = 2) {
  const since = addDays(todayParis(now), -days);
  const rows = db.select().from(componentTakes).where(and(eq(componentTakes.personId, personId), gte(componentTakes.date, since))).orderBy(asc(componentTakes.at)).all();
  const plates = new Map<string, { plateId: string; at: string; date: string; meal: string; kcal: number; protein: number; items: { stockId: string; g: number }[] }>();
  for (const r of rows) {
    const p = plates.get(r.plateId) ?? { plateId: r.plateId, at: r.at, date: r.date, meal: r.meal, kcal: 0, protein: 0, items: [] };
    p.kcal += r.kcal;
    p.protein += r.proteinG;
    p.items.push({ stockId: r.stockId, g: r.grams });
    plates.set(r.plateId, p);
  }
  return [...plates.values()].reverse();
}

// ─── Tournées ───

export interface Rhythm {
  /** Jours des tournées (0 = lundi … 6 = dimanche). */
  days: number[];
  /** Composants par tournée et par rôle. */
  perRole: Record<Role, number>;
  /** Repas par jour et par personne couverts par les composants. */
  mealsPerDay: number;
}

export const DEFAULT_RHYTHM: Rhythm = { days: [6, 2], perRole: { proteine: 2, feculent: 1, legume: 2, sauce: 2 }, mealsPerDay: 2 };
const RHYTHM_KEY = "components.rhythm";

export function loadRhythm(db: Db): Rhythm {
  const raw = db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, RHYTHM_KEY)).get()?.value;
  try {
    const r = raw ? (JSON.parse(raw) as Partial<Rhythm>) : {};
    return { ...DEFAULT_RHYTHM, ...r, perRole: { ...DEFAULT_RHYTHM.perRole, ...r.perRole } };
  } catch {
    return DEFAULT_RHYTHM;
  }
}

export function saveRhythm(db: Db, r: Rhythm) {
  const days = [...new Set(r.days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  if (!days.length) throw new ComponentError("Choisis au moins un jour.");
  const perRole = Object.fromEntries(ROLES.map((k) => [k, Math.max(0, Math.min(3, Math.round(r.perRole[k] ?? 0)))])) as Record<Role, number>;
  if (!perRole.proteine) throw new ComponentError("Au moins une protéine par tournée.");
  const value = JSON.stringify({ days, perRole, mealsPerDay: Math.max(1, Math.min(3, Math.round(r.mealsPerDay))) });
  db.insert(appSettings).values({ key: RHYTHM_KEY, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } }).run();
}

/** La prochaine tournée : son jour, ses jours couverts, ses composants et leurs quantités. */
export function nextRound(db: Db, opts: { previous?: string[]; exclude?: string[] } = {}, now = new Date()): { date: string; days: number; round: Round; lib: ComponentRecipe[] } | null {
  const lib = componentLibrary(db);
  if (!lib.length) return null;
  const rhythm = loadRhythm(db);
  const spans = roundSpans(rhythm.days);
  const today = todayParis(now);
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  // La tournée d'aujourd'hui, sinon la prochaine.
  const next = spans.map((s) => ({ ...s, wait: (s.day - dow + 7) % 7 })).sort((a, b) => a.wait - b.wait)[0];
  // Ce qui a été cuit à la dernière tournée : on varie.
  const previous =
    opts.previous ??
    db
      .select({ slug: componentStocks.slug, cookedOn: componentStocks.cookedOn })
      .from(componentStocks)
      .where(gte(componentStocks.cookedOn, addDays(today, -10)))
      .orderBy(asc(componentStocks.cookedOn))
      .all()
      .map((r) => r.slug);
  // Un braisé (long, sans surveillance) seulement le week-end.
  const date = addDays(today, next.wait);
  const seed = Number(date.replaceAll("-", ""));
  const chosen = pickRound(lib, rhythm.perRole, previous, { allowLong: next.day >= 5, seed, exclude: opts.exclude });
  const eating: Eating[] = plateTargets(db, now).map((p) => ({ personId: p.id, meals: rhythm.mealsPerDay * next.days, target: p.target }));
  return { date, days: next.days, round: planRound(chosen, eating, next.days), lib };
}

export type { Plate, Round, ComponentRecipe };
