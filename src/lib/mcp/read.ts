// Outils de lecture du serveur MCP : ce que lit la base, mis en forme compacte pour un client LLM. Chaque
// lecture passe par les mêmes fonctions que les pages (foyer, semaine, courses, journal, Santé, sport) ;
// comme une page, elle peut rafraîchir un calcul gardé (cible de la semaine, plan de course), jamais une
// donnée saisie. Unités dans les noms de champs ou dans `unit` ; dates AAAA-MM-JJ (Europe/Paris).
import { and, asc, desc, eq, gte, isNull, lte } from "drizzle-orm";
import type { Db } from "@/lib/db/open";
import { foodLog, people, recipeIngredients, recipes, recipeSteps, shoppingItems, shoppingLists, type HealthKind } from "@/lib/db/schema";
import { listDislikes, listHabits } from "@/lib/eaters/setup";
import { loadEaters } from "@/lib/eaters/store";
import { compactTastes } from "@/lib/feedback/read";
import { dailyWeights } from "@/lib/health/core";
import { lastReceived } from "@/lib/health/samples";
import { goalSummary } from "@/lib/health/objectives";
import { bucketRows, listActivities, sleepNights } from "@/lib/health/overview";
import { bucketOf, type Grain } from "@/lib/health/series";
import { GOAL_LABEL } from "@/lib/health/core";
import { getPerson, intakeDays, listPeople, listTargets, listWeighIns, todayParis, type Person } from "@/lib/health/store";
import { listStock } from "@/lib/boxes/store";
import { runContext } from "@/lib/running/store";
import { programFor } from "@/lib/training/programs";
import { listWorkouts } from "@/lib/training/store";
import { library, loadSelection, loadWeek, weekList } from "@/lib/week/store";
import { periodLabel } from "@/lib/week/period";
import { weekStartFor } from "@/lib/assistant/store";
import { dateRange, isDay, McpInputError, page, userText, addDays } from "./core";

const r1 = (x: number | null | undefined) => (x == null ? null : Math.round(x * 10) / 10);
const r0 = (x: number | null | undefined) => (x == null ? null : Math.round(x));

function personOf(db: Db, id: string): Person {
  const p = getPerson(db, id);
  if (!p) throw new McpInputError(`person_id inconnu : ${id} (voir l'outil household)`);
  return p;
}

// ─── Foyer et objectifs ───

export function household(db: Db, now = new Date()) {
  const eaters = new Map(loadEaters(db, now).map((e) => [e.id, e]));
  return {
    today: todayParis(now),
    people: listPeople(db).map((p) => {
      const e = eaters.get(p.id);
      const g = goalSummary(db, p);
      return {
        id: p.id,
        name: userText(p.name, 60),
        portion_units: p.portionUnits,
        goal: p.goal ? { key: p.goal, label: GOAL_LABEL[p.goal] } : null,
        rate_pct_per_week: r1(g.ratePct),
        protein_target: g.proteinText,
        target_weight_kg: g.targetWeightKg,
        target_date: g.targetDate,
        weight_trend_kg: g.trendKg,
        sport_plan: g.plan.map((s) => ({ sport: s.kind, per_week: s.perWeek, minutes: s.minutes })),
        constraints: userText(g.constraints),
        day_target: e?.dayTarget ? { kcal: r0(e.dayTarget.kcal), protein_g: r0(e.dayTarget.proteinG) } : null,
        meal_ref: e?.ref ? { kcal: [r0(e.ref.kcalMin), r0(e.ref.kcalMax)], protein_g: [r0(e.ref.proteinMin), r0(e.ref.proteinMax)], mode: e.refMode } : null,
        missing_for_target: e?.missing ?? [],
        habits: listHabits(db, p.id).map((h) => ({ id: h.id, label: userText(h.label, 80), meal: h.meal, weekdays: h.weekdays, kcal: r0(h.kcal), protein_g: r1(h.proteinG), shared: h.personId == null })),
        dislikes: listDislikes(db, p.id).map((d) => userText(d.text, 120)),
      };
    }),
    units: { weekdays: "0 = lundi … 6 = dimanche", portion_units: "unités de part (la part de base de la personne)" },
  };
}

// ─── Semaine ───

const MEAL_FR = { lunch: "midi", dinner: "soir" } as const;

export function week(db: Db, args: { start?: string }, now = new Date()) {
  if (args.start != null && !isDay(args.start)) throw new McpInputError("start : date AAAA-MM-JJ attendue (premier jour de la période)");
  const start = weekStartFor(db, args.start ?? null, now);
  const w = loadWeek(db, start);
  const sel = loadSelection(db, w.planId);
  const lib = library(db);
  const bySlug = new Map(lib.map((r) => [r.slug, r]));
  const slugById = new Map(lib.map((r) => [r.id, r.slug]));
  const list = weekList(db, w.planId, sel);
  const slots = [...w.slots].sort((a, b) => a.day - b.day || (a.meal === b.meal ? 0 : a.meal === "lunch" ? -1 : 1) || a.personId.localeCompare(b.personId));
  return {
    period: { start: w.start, end: addDays(w.start, w.days - 1), days: w.days, label: periodLabel(w.start, w.days) },
    recipes: sel.map((s) => {
      const r = bySlug.get(s.slug);
      return { slug: s.slug, name: userText(r?.name ?? s.slug, 120), factor: s.factor, kcal_per_unit: r0(r?.kcalUnit), protein_g_per_unit: r1(r?.proteinUnit) };
    }),
    meals: slots.map((s) => ({
      date: addDays(w.start, s.day),
      meal: MEAL_FR[s.meal],
      person_id: s.personId,
      place: s.place,
      recipe_slug: s.recipeId ? slugById.get(s.recipeId) ?? null : null,
      units: s.recipeId ? r1(s.portionUnits) : null,
    })),
    shopping_list: list ? { id: list.id, status: list.status, ordered: list.ordered, out_of_date: list.changed, created_at: list.createdAt } : null,
    units: { place: "home = à la maison, office = au bureau (boîte), away = ailleurs (pas de part)", units: "unités de part servies" },
  };
}

// ─── Frigo et congélo ───

export function fridge(db: Db, now = new Date()) {
  const today = todayParis(now);
  return {
    today,
    boxes: listStock(db, today).map((b) => ({ box_id: b.id, name: userText(b.name, 120), person_id: b.personId, place: b.place, eat_before: b.limit, freshness: b.freshness, kcal: r0(b.kcal), protein_g: r1(b.proteinG) })),
    units: { place: "fridge = frigo, freezer = congélo", freshness: "ok, soon = à manger vite, past = date passée" },
  };
}

// ─── Recettes ───

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function searchRecipes(db: Db, args: { query?: string; status?: "liked" | "to_try"; limit?: number; cursor?: string }) {
  const q = args.query ? norm(args.query.trim()) : "";
  const terms = q.split(/\s+/).filter(Boolean);
  const said = compactTastes(db);
  const all = library(db)
    .filter((r) => r.status !== "archived" && (!args.status || r.status === args.status))
    .filter((r) => {
      if (!terms.length) return true;
      const hay = norm(`${r.name} ${r.slug} ${r.description ?? ""} ${(r.tags ?? []).join(" ")}`);
      return terms.every((t) => hay.includes(t));
    });
  const p = page(all, args.cursor, Math.min(Math.max(args.limit ?? 10, 1), 25));
  return {
    ...p,
    items: p.items.map((r) => ({
      slug: r.slug,
      name: userText(r.name, 120),
      status: r.status,
      tags: (r.tags ?? []).slice(0, 8),
      kcal_per_unit: r0(r.kcalUnit),
      protein_g_per_unit: r1(r.proteinUnit),
      units_per_batch: r.servingsUnits,
      fridge_days: r.fridgeDays,
      freezer_ok: r.freezerOk,
      feedback: userText(said.get(r.slug) ?? null, 200),
    })),
  };
}

export function recipe(db: Db, args: { slug: string }) {
  const r = db.select().from(recipes).where(eq(recipes.slug, args.slug)).get();
  if (!r) throw new McpInputError(`recette inconnue : ${args.slug} (voir search_recipes)`);
  const ings = db.select().from(recipeIngredients).where(eq(recipeIngredients.recipeId, r.id)).orderBy(asc(recipeIngredients.position)).all();
  const steps = db.select().from(recipeSteps).where(eq(recipeSteps.recipeId, r.id)).orderBy(asc(recipeSteps.order)).all();
  return {
    slug: r.slug,
    name: userText(r.name, 120),
    description: userText(r.description),
    status: r.status,
    units_per_batch: r.servingsUnits,
    per_unit: { kcal: r0(r.kcalUnit), protein_g: r1(r.proteinUnit), carbs_g: r1(r.carbsUnit), fat_g: r1(r.fatUnit), fiber_g: r1(r.fiberUnit), coverage_pct: r.nutritionCoverage == null ? null : Math.round(r.nutritionCoverage * 100) },
    fridge_days: r.fridgeDays,
    freezer_ok: r.freezerOk,
    ingredients: ings.slice(0, 40).map((i) => ({ item: userText(i.item, 80), grams: r0(i.grams), units: i.units, optional: i.optional || undefined, pantry: i.pantry || undefined })),
    steps: steps.slice(0, 30).map((s) => ({ kind: s.kind, minutes: r0(s.durationMin), text: userText(s.text, 300) })),
  };
}

// ─── Courses ───

export function shoppingList(db: Db, args: { list_id?: string; limit?: number; cursor?: string }) {
  const lists = db.select().from(shoppingLists).where(isNull(shoppingLists.archivedAt)).orderBy(desc(shoppingLists.createdAt)).limit(5).all();
  const l = args.list_id ? db.select().from(shoppingLists).where(eq(shoppingLists.id, args.list_id)).get() : lists[0];
  if (!l && args.list_id) throw new McpInputError(`liste inconnue : ${args.list_id}`);
  if (!l) return { list: null, recent_lists: [], items: [], total: 0, next_cursor: null };
  const items = db.select().from(shoppingItems).where(eq(shoppingItems.listId, l.id)).orderBy(asc(shoppingItems.aisle), asc(shoppingItems.position)).all();
  const p = page(items, args.cursor, Math.min(Math.max(args.limit ?? 60, 1), 150));
  return {
    list: { id: l.id, title: userText(l.title, 120), status: l.status, created_at: l.createdAt, ordered_at: l.orderedAt, recipes: l.recipeSlugs },
    recent_lists: lists.map((x) => ({ id: x.id, created_at: x.createdAt, status: x.status })),
    ...p,
    items: p.items.map((i) => ({
      item: userText(i.item, 120),
      aisle: i.aisle,
      need_g: r0(i.needG),
      packs: i.packs,
      price_eur: i.totalPrice == null ? null : Math.round(i.totalPrice * 100) / 100,
      in_cart: i.inCartAt != null,
      pantry: i.pantry || undefined,
    })),
  };
}

// ─── Nutrition ───

export function nutrition(db: Db, args: { person_id: string; from?: string; to?: string; grain?: "day" | "week"; detail?: boolean }, now = new Date()) {
  const p = personOf(db, args.person_id);
  const grain = args.grain ?? "day";
  const range = dateRange(args.from, args.to, todayParis(now), grain === "day" ? 14 : 56, grain === "day" ? 62 : 366);
  const days = intakeDays(db, p.id, range.from).filter((d) => d.date <= range.to).sort((a, b) => a.date.localeCompare(b.date));
  const targets = listTargets(db, p.id).map((t) => ({ weekStart: t.weekStart, kcal: t.kcalTarget, proteinG: t.proteinG }));
  const targetOn = (date: string) => targets.find((t) => t.weekStart <= date) ?? null;
  const out: Record<string, unknown> = { person_id: p.id, from: range.from, to: range.to, grain, units: { kcal: "kcal", protein_g: "g" } };
  if (grain === "day") {
    out.days = days.map((d) => {
      const t = targetOn(d.date);
      return { date: d.date, kcal: r0(d.kcal), protein_g: r0(d.proteinG), complete: d.complete, target_kcal: r0(t?.kcal), target_protein_g: r0(t?.proteinG) };
    });
  } else {
    const by = new Map<string, typeof days>();
    for (const d of days) by.set(bucketOf(d.date, "week"), [...(by.get(bucketOf(d.date, "week")) ?? []), d]);
    out.weeks = [...by].map(([start, xs]) => {
      const done = xs.filter((x) => x.complete);
      const base = done.length ? done : xs;
      const t = targetOn(start);
      return { week_start: start, days_logged: xs.length, days_complete: done.length, mean_kcal: r0(base.reduce((s, x) => s + x.kcal, 0) / base.length), mean_protein_g: r0(base.reduce((s, x) => s + (x.proteinG ?? 0), 0) / base.length), target_kcal: r0(t?.kcal), target_protein_g: r0(t?.proteinG) };
    });
    out.note = "Moyennes sur les journées marquées complètes, sinon sur toutes les journées notées.";
  }
  if (args.detail) {
    if (range.days > 7) throw new McpInputError("detail : 7 jours au plus");
    out.entries = db
      .select()
      .from(foodLog)
      .where(and(eq(foodLog.personId, p.id), gte(foodLog.date, range.from), lte(foodLog.date, range.to)))
      .orderBy(asc(foodLog.date))
      .all()
      .map((e) => ({ date: e.date, meal: e.meal, label: userText(e.label, 120), kcal: r0(e.kcal), protein_g: r1(e.proteinG) }));
  }
  return out;
}

// ─── Santé (Apple Santé et pesées) ───

export const HEALTH_SERIES = {
  weight: { unit: "kg", agg: "moyenne des pesées" },
  steps: { unit: "pas/jour", agg: "moyenne par jour mesuré", kind: "steps" },
  active_kcal: { unit: "kcal/jour", agg: "moyenne par jour mesuré", kind: "active_kcal" },
  basal_kcal: { unit: "kcal/jour", agg: "moyenne par jour mesuré", kind: "basal_energy" },
  exercise_min: { unit: "min/jour", agg: "moyenne par jour mesuré", kind: "exercise_min" },
  walk_run_km: { unit: "km/jour", agg: "moyenne par jour mesuré", kind: "walk_run_m" },
  resting_hr: { unit: "bpm", agg: "moyenne", kind: "resting_hr" },
  hrv: { unit: "ms (SDNN)", agg: "moyenne", kind: "hrv_sdnn" },
  vo2max: { unit: "mL/kg/min", agg: "moyenne", kind: "vo2max" },
  body_fat: { unit: "%", agg: "moyenne", kind: "body_fat" },
  lean_mass: { unit: "kg", agg: "moyenne", kind: "lean_mass" },
  sleep: { unit: "min/nuit", agg: "moyenne par nuit (date du réveil)" },
} as const satisfies Record<string, { unit: string; agg: string; kind?: HealthKind }>;
export type HealthSeries = keyof typeof HEALTH_SERIES;
export const HEALTH_SERIES_KEYS = Object.keys(HEALTH_SERIES) as HealthSeries[];
const DEFAULT_SERIES: HealthSeries[] = ["weight", "steps", "active_kcal", "resting_hr", "hrv", "sleep"];

/** Plage maximale par regroupement (jours). */
const HEALTH_MAX: Record<Grain, number> = { day: 92, week: 371, month: 1100 };

function grouped(points: { date: string; value: number }[], grain: Grain): [string, number][] {
  const by = new Map<string, number[]>();
  for (const x of points) {
    const b = bucketOf(x.date, grain);
    by.set(b, [...(by.get(b) ?? []), x.value]);
  }
  return [...by].map(([d, xs]) => [d, xs.reduce((s, v) => s + v, 0) / xs.length]);
}

export function health(db: Db, args: { person_id: string; from?: string; to?: string; grain?: Grain; series?: HealthSeries[] }, now = new Date()) {
  const p = personOf(db, args.person_id);
  const grain = args.grain ?? "day";
  const range = dateRange(args.from, args.to, todayParis(now), grain === "day" ? 30 : grain === "week" ? 182 : 365, HEALTH_MAX[grain]);
  const wanted = args.series?.length ? [...new Set(args.series)] : DEFAULT_SERIES;
  const series: Record<string, { unit: string; agg: string; points: [string, number][] }> = {};
  for (const key of wanted) {
    const def = HEALTH_SERIES[key];
    let points: [string, number][];
    if (key === "weight") {
      const daily = dailyWeights(listWeighIns(db, p.id)).filter((w) => w.date >= range.from && w.date <= range.to);
      points = grouped(daily.map((w) => ({ date: w.date, value: w.kg })), grain).map(([d, v]) => [d, Math.round(v * 10) / 10]);
    } else if (key === "sleep") {
      const ns = sleepNights(db, p.id, range.from, range.to);
      points = grouped(ns.map((n) => ({ date: n.date, value: n.asleepMin })), grain).map(([d, v]) => [d, Math.round(v)]);
    } else {
      const kind = (def as { kind: HealthKind }).kind as Parameters<typeof bucketRows>[2];
      const scale = key === "walk_run_km" ? 0.001 : 1;
      points = bucketRows(db, p.id, kind, range.from, range.to, grain).map((r) => [r.bucket, Math.round((r.total / r.n) * scale * 10) / 10]);
    }
    series[key] = { unit: def.unit, agg: def.agg, points };
  }
  const last = lastReceived(db, p.id);
  return {
    person_id: p.id,
    from: range.from,
    to: range.to,
    grain,
    last_received: { weight: last.weight, sample: last.sample },
    series,
    format: "points : [date du paquet (jour, lundi de la semaine ou 1er du mois), valeur]",
  };
}

// ─── Sport ───

export function training(db: Db, args: { person_id: string; from?: string; to?: string; limit?: number; cursor?: string }, now = new Date()) {
  const p = personOf(db, args.person_id);
  const range = dateRange(args.from, args.to, todayParis(now), 28, 366);
  const prog = programFor(db, p.id);
  const exName = (id: string) => prog?.exercises[id]?.name ?? id;
  const guided = listWorkouts(db, p.id)
    .filter((w) => w.date >= range.from && w.date <= range.to)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((w) => ({ date: w.date, source: "seance_guidee", label: `${prog?.short ?? "Séance"} ${w.type}`, minutes: w.minutes ?? null, note: userText(w.note, 200), exercises: w.entries.map((e) => ({ name: userText(exName(e.ex), 60), sets: e.sets, level: e.level })) }));
  const apple = listActivities(db, p.id, range.from)
    .filter((a) => a.source === "apple" && a.date <= range.to)
    .map((a) => ({ date: a.date, source: "apple_sante", label: userText(a.label, 60), minutes: a.minutes, distance_km: a.distanceM == null ? null : Math.round(a.distanceM / 100) / 10, kcal: r0(a.kcal) }));
  const done = [...guided, ...apple].sort((a, b) => b.date.localeCompare(a.date));
  const pg = page(done, args.cursor, Math.min(Math.max(args.limit ?? 20, 1), 50));
  const run = runContext(db, p.id, now);
  return {
    person_id: p.id,
    program: prog
      ? {
          id: prog.id,
          name: userText(prog.name, 80),
          per_week: prog.perWeek,
          also_track: prog.alsoTrack ? { sport: prog.alsoTrack.sport, per_week: prog.alsoTrack.target } : null,
          sessions: Object.entries(prog.sessions).map(([key, s]) => ({ key, name: userText(s.name, 60), focus: userText(s.sub, 120), exercises: s.blocks.flatMap((b) => b.items.map(exName)) })),
          week_plan: prog.weekPlan,
        }
      : null,
    done: { from: range.from, to: range.to, ...pg },
    running: run
      ? {
          phase: run.phase,
          per_week: run.perWeek,
          upcoming: run.sessions.filter((s) => s.date >= run.today && (s.status === "prevue" || s.status === "programmee")).slice(0, 10).map((s) => ({ session_id: s.id, date: s.date, kind: s.kind, minutes: s.minutes, title: userText(s.title, 80) })),
          last_runs: run.lastRuns.slice(0, 5).map((r) => ({ date: r.date, minutes: r.minutes, km: r.km, effort: r.effort, pain: r.pain })),
        }
      : null,
    units: { sets: "répétitions par série (secondes pour un exercice tenu)", minutes: "min" },
  };
}

/** Les ids des personnes (pour les schémas et la vérification des entrées). */
export const personIds = (db: Db) => db.select({ id: people.id }).from(people).all().map((p) => p.id);

