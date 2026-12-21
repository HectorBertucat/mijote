// API de l'app iPhone (Mijote Santé) : tout Santé et Sport en natif. Même clé que l'import (X-Mijote-Key,
// src/lib/health/import-api.ts), qui désigne la personne : l'app ne lit et n'écrit que ce qui est à elle.
// Les écritures passent par les mêmes fonctions que l'interface (journal, pesées, séance guidée) ; une
// séance se pilote par gestes (`act`, appliqué ici avec l'heure du serveur), jamais en écrivant l'état.
// Sans Next : la route (src/app/api/app/v1/[...path]/route.ts) passe base, en-têtes, chemin, requête et
// corps ; les tests aussi. Contrat : docs/api-app.md (additif : on ajoute, on ne retire rien).
import { z } from "zod";
import type { Db } from "@/lib/db/open";
import { byKey, type ApiReply } from "@/lib/health/import-api";
import { overview } from "@/lib/health/overview";
import { DEFAULT_PERIOD, isPeriod, lineGrainOf } from "@/lib/health/series";
import { addWeighIn, currentReview, getPerson, listPeople, listWaist, listWeighIns, todayParis, type Person } from "@/lib/health/store";
import { goalSummary } from "@/lib/health/objectives";
import { addEntry, addRecipeEntry, completeDay, dayCheck, deleteEntry, isComplete, listEntries, listTemplates, MEALS, pending, plannedMeals, setComplete, setEntryUnits, totals, type LogMeal } from "@/lib/health/log";
import { statusFor } from "@/lib/health/status-store";
import { recentWorkouts } from "@/lib/health/samples";
import { courseView } from "@/lib/running/page";
import { getRunProfile } from "@/lib/running/store";
import { act, clockOf, normOpts, optsOf, suggestedReps, type Live, type LiveAction } from "@/lib/training/live";
import { activeLive, createDuo, createLive, endLive, getLive, guideOpts, setGuideOpts, writeLive, type LiveRow } from "@/lib/training/live-store";
import { GEAR_LABEL, META, usesKettlebell } from "@/lib/training/library";
import { figureLevel, figureOf, guideFigureId, guideMotion, motionOf } from "@/lib/training/variants";
import { cycleDuration } from "@/lib/training/motion";
import { lastFor, levelFor, nextType, ready, type Program, type Workout } from "@/lib/training/program";
import { awayOf, mainProgramFor, programById, programFor, setAway } from "@/lib/training/programs";
import { isMinorWalk, MANUAL_ACTIVITIES, SPORT_LABEL, weeklySummary } from "@/lib/training/history";
import { addManualSession, HistoryError, loadHistory, readinessFor, removeHistoryItem, setKettlebellKg, type ManualSessionInput } from "@/lib/training/history-store";
import { progress } from "@/lib/training/progress";
import { listWorkouts } from "@/lib/training/store";
import { DRAWING, figureData, musclesData } from "./figures";
import { DRAWING3, figure3d } from "./figures3d";
import { ACTIONS, actionOf, clean, phaseOf } from "./state";
import { actionIdOf, findAction, saveAction } from "./actions";
import { adjustReserve, currentBatch, eatPortion, listDishes, recentServings, ReserveError, undoServing } from "@/lib/reserve/store";
import { closeBase, freezeList, listBases, remakeBase, weighBase } from "@/lib/reserve/bases-store";
import { healthSamples, reserves, tasteFeedback } from "@/lib/db/schema";
import { RATING_LABEL, RATINGS, TAG_LABEL, TASTE_TAGS, NOTE_MAX } from "@/lib/feedback/core";
import { FeedbackError, saveFeedback } from "@/lib/feedback/store";
import { and, eq, inArray } from "drizzle-orm";
import { addDays } from "@/lib/week/propose";

export const API_VERSION = 1;
/** Ce que sait faire ce Mijote : l'app n'affiche que ce qui est annoncé. */
export const FEATURES = ["sante", "series", "jour", "pesee", "plats", "bases", "course", "sorties", "sport", "seance", "actions", "attente", "figures", "muscles", "rythme", "statut", "terminer", "gouts", "materiel", "historique", "conseil", "figures3d", "crans"] as const;

export interface AppRequest {
  method: "GET" | "POST";
  path: string[];
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
  now?: number;
}

const fail = (error: string, status = 400): ApiReply => ({ status, body: { ok: false, error } });
const ok = (body: Record<string, unknown>): ApiReply => ({ status: 200, body: { ok: true, ...body } });
const isDate = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

// ─── Santé ───

function sante(db: Db, p: Person, q: URLSearchParams, today: string) {
  const periode = q.get("periode");
  const o = overview(db, p, isPeriod(periode) ? periode : DEFAULT_PERIOD, today);
  return ok({ overview: o, series: seriesOf(o), goals: goalSummary(db, p), review: currentReview(db, p), waist: listWaist(db, p.id).slice(-30), status: statut(db, p) });
}

/** « Où j'en suis » (src/lib/health/status.ts) : cible et source, ce qui manque, rythme, protéines, repère d'un repas. */
function statut(db: Db, p: Person, now = new Date()) {
  return statusFor(db, p, now);
}

/** Les courbes de la vue d'ensemble, à plat pour les graphiques de l'app : un point par paquet mesuré. */
function seriesOf(o: ReturnType<typeof overview>) {
  const grain = o.period.grain;
  const pts = (b: { start: string; value: number | null }[] | null) => (b ?? []).filter((x) => x.value != null).map((x) => ({ date: x.start, value: Math.round(x.value! * 10) / 10 }));
  const out: Record<string, { unit: string; grain: string; points: { date: string; value: number }[]; mode: "mean" | "sum"; extra?: unknown }> = {
    steps: { unit: "pas/jour", grain, mode: "mean", points: pts(o.bars.steps) },
    activeKcal: { unit: "kcal/jour", grain, mode: "mean", points: pts(o.bars.activeKcal) },
    exercise: { unit: "min", grain, mode: "sum", points: pts(o.bars.exercise) },
    restingHr: { unit: "bpm", grain: lineGrainOf(grain), mode: "mean", points: pts(o.lines.restingHr) },
    hrv: { unit: "ms", grain: lineGrainOf(grain), mode: "mean", points: pts(o.lines.hrv) },
    sleep: { unit: "min/nuit", grain, mode: "mean", points: pts(o.sleep) },
    weight: {
      unit: "kg",
      grain,
      mode: "mean",
      points: o.weight.filter((x) => x.kg != null).map((x) => ({ date: x.date, value: x.kg! })),
      // La tendance lissée et sa fourchette, un point par paquet.
      extra: { trend: o.weight.map((x) => ({ date: x.date, value: Math.round(x.trend * 100) / 100, ...(x.lo != null && x.hi != null ? { range: [x.lo, x.hi] } : {}) })) },
    },
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v.points.length || (v.extra as { trend?: unknown[] })?.trend?.length));
}

function jour(db: Db, p: Person, date: string) {
  const entries = listEntries(db, p.id, date);
  const templates = listTemplates(db, p.id);
  const todo = pending(plannedMeals(db, p.id, date), templates, entries, date);
  return {
    date,
    entries,
    totals: totals(entries),
    complete: isComplete(db, p.id, date),
    todo,
    check: dayCheck(todo, entries),
    review: currentReview(db, p),
  };
}

const Meal = z.enum(MEALS as [LogMeal, ...LogMeal[]]);
const JourAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("recette"), date: z.string(), meal: Meal, recipeId: z.string().max(80), units: z.number().positive().max(20), plan: z.boolean().optional() }),
  z.object({ action: z.literal("habitude"), date: z.string(), templateId: z.string().max(80) }),
  z.object({ action: z.literal("libre"), date: z.string(), meal: Meal, label: z.string().min(1).max(120), kcal: z.number().min(0).max(5000), proteinG: z.number().min(0).max(400), fatG: z.number().min(0).max(400).nullish(), carbsG: z.number().min(0).max(800).nullish() }),
  z.object({ action: z.literal("parts"), date: z.string(), id: z.string().max(80), units: z.number().positive().max(20) }),
  z.object({ action: z.literal("retirer"), date: z.string(), id: z.string().max(80) }),
  z.object({ action: z.literal("complete"), date: z.string(), complete: z.boolean() }),
  z.object({ action: z.literal("terminer"), date: z.string(), planned: z.array(z.string().max(120)).max(20).optional(), templates: z.array(z.string().max(80)).max(40).optional() }),
]);

function jourPost(db: Db, p: Person, body: unknown, today: string): ApiReply {
  const parsed = JourAction.safeParse(body);
  if (!parsed.success) return fail(parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; "));
  const a = parsed.data;
  if (!isDate(a.date) || a.date > today) return fail("date AAAA-MM-JJ attendue, pas dans le futur");
  // Une entrée à modifier doit être à la personne de la clé.
  const own = (id: string) => listEntries(db, p.id, a.date).some((e) => e.id === id);
  try {
    let message: string;
    switch (a.action) {
      case "recette": {
        const e = addRecipeEntry(db, p.id, a.date, a.meal, a.recipeId, a.units, a.plan ? "plan" : "manual");
        message = `${e.label} : ${e.kcal} kcal, ${Math.round(e.proteinG)} g de protéines.`;
        break;
      }
      case "habitude": {
        const t = listTemplates(db, p.id).find((x) => x.id === a.templateId);
        if (!t) return fail("habitude introuvable", 404);
        addEntry(db, { personId: p.id, date: a.date, meal: t.meal, kind: "template", templateId: t.id, label: t.label, kcal: t.kcal, proteinG: t.proteinG, fatG: t.fatG, carbsG: t.carbsG });
        message = `${t.label} noté.`;
        break;
      }
      case "libre":
        addEntry(db, { personId: p.id, date: a.date, meal: a.meal, kind: "free", label: a.label, kcal: a.kcal, proteinG: a.proteinG, fatG: a.fatG, carbsG: a.carbsG });
        message = `${a.label} noté.`;
        break;
      case "parts":
        if (!own(a.id)) return fail("entrée introuvable", 404);
        setEntryUnits(db, a.id, a.units);
        message = "Part mise à jour.";
        break;
      case "retirer":
        if (!own(a.id)) return fail("entrée introuvable", 404);
        deleteEntry(db, a.id);
        message = "Retiré du journal.";
        break;
      case "complete":
        setComplete(db, p.id, a.date, a.complete);
        message = a.complete ? "Journée complète : elle compte pour la cible." : "Journée marquée incomplète.";
        break;
      case "terminer": {
        // Sans liste, ce que propose `check` : les repas prévus et les habitudes du jour encore à cocher.
        const c = dayCheck(pending(plannedMeals(db, p.id, a.date), listTemplates(db, p.id), listEntries(db, p.id, a.date), a.date), listEntries(db, p.id, a.date));
        const n = completeDay(db, p.id, a.date, { planned: a.planned ?? c.planned, templates: a.templates ?? c.templates });
        message = `Journée complète${n ? ` (${n} ${n > 1 ? "lignes notées" : "ligne notée"})` : ""} : elle compte pour la cible.`;
        break;
      }
    }
    return ok({ message, jour: jour(db, p, a.date) });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "action impossible");
  }
}

function pesee(db: Db, p: Person, body: unknown, now: number): ApiReply {
  const parsed = z.object({ kg: z.number().min(25).max(350) }).safeParse(body);
  if (!parsed.success) return fail("kg entre 25 et 350 attendu");
  try {
    addWeighIn(db, p.id, parsed.data.kg, new Date(now));
  } catch (e) {
    return fail(e instanceof Error ? e.message : "pesée refusée");
  }
  return ok({ message: `${parsed.data.kg.toFixed(1).replace(".", ",")} kg noté.`, weighIns: listWeighIns(db, p.id).slice(-60) });
}

// ─── Plats (la réserve du batch) ───

/** Une portion mangée, sans la personne (c'est celle de la clé). */
const withoutPerson = <T extends { personId: string }>(s: T): Omit<T, "personId"> => {
  const out: Partial<T> = { ...s };
  delete out.personId;
  return out as Omit<T, "personId">;
};

/**
 * Les plats et les portions restantes de chacun, la personne de la clé d'abord ; ses portions des trois
 * derniers jours ; le batch du moment (son bilan : plats pesés ou estimés).
 */
function plats(db: Db, p: Person, now: number) {
  const at = new Date(now);
  const dishes = listDishes(db, p.id, at).map((d) => ({ ...d, people: d.people.map((s) => ({ ...s, me: s.personId === p.id })) }));
  const b = currentBatch(db, at);
  const eaten = recentServings(db, p.id, at);
  // Le retour de goût déjà donné pour chaque portion mangée (POST plats/avis).
  const avis = new Map(
    eaten.length
      ? db
          .select({ servingId: tasteFeedback.servingId, rating: tasteFeedback.rating, tags: tasteFeedback.tags })
          .from(tasteFeedback)
          .where(inArray(tasteFeedback.servingId, eaten.map((s) => s.id)))
          .all()
          .map((f) => [f.servingId!, { rating: f.rating, tags: f.tags }])
      : []
  );
  return {
    today: todayParis(at),
    person: { id: p.id, name: p.name },
    dishes,
    eaten: eaten.map((s) => ({ ...withoutPerson(s), avis: avis.get(s.id) ?? null })),
    avis: { ratings: RATINGS.map((id) => ({ id, label: RATING_LABEL[id] })), tags: TASTE_TAGS.map((id) => ({ id, label: TAG_LABEL[id] })) },
    batch: b ? { id: b.id, title: b.title, cookedOn: b.cookedOn, ...b.summary, items: b.dishes.map((d) => ({ dishId: d.reserveId, recipeId: d.recipeId, slug: d.slug, name: d.name, open: d.open, weigh: d.weigh })) } : null,
    bases: listBases(db, dishes, at),
    freeze: freezeList(db, dishes, at),
  };
}

const Grams = z.record(z.string().max(40), z.number().min(0).max(3000));
const MangerBody = z.object({ dishId: z.string().max(80), boxId: z.string().max(80).optional(), grams: Grams.optional(), date: z.string().optional(), meal: Meal.optional() });
const AvisBody = z.object({
  servingId: z.string().max(80).optional(),
  dishId: z.string().max(80).optional(),
  rating: z.enum(RATINGS),
  tags: z.array(z.enum(TASTE_TAGS)).max(TASTE_TAGS.length).optional(),
  note: z.string().max(NOTE_MAX).optional(),
});
const ReglageBody = z.object({ dishId: z.string().max(80), weights: z.record(z.string().max(40), z.number().min(0).max(50_000)).optional(), left: z.record(z.string().max(80), z.number().int().min(0).max(30)).optional() });

function platsPost(db: Db, p: Person, verb: string, body: unknown, now: number): ApiReply {
  const at = new Date(now);
  const today = todayParis(at);
  try {
    let message: string;
    let extra: Record<string, unknown> = {};
    if (verb === "manger") {
      const parsed = MangerBody.safeParse(body);
      if (!parsed.success) return fail(parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; "));
      const a = parsed.data;
      if (a.date != null && (!isDate(a.date) || a.date > today)) return fail("date AAAA-MM-JJ attendue, pas dans le futur");
      const serving = eatPortion(db, a.dishId, p.id, { boxId: a.boxId, grams: a.grams, date: a.date, meal: a.meal }, at);
      message = `${serving.name.split(",")[0]} : ${serving.kcal} kcal, ${serving.protein} g de protéines.`;
      extra = { serving: withoutPerson(serving) };
    } else if (verb === "annuler") {
      const parsed = z.object({ servingId: z.string().max(80) }).safeParse(body);
      if (!parsed.success) return fail("{ servingId } attendu");
      const r = undoServing(db, parsed.data.servingId, p.id);
      message = `Portion de ${r.name.split(",")[0]} annulée.`;
    } else if (verb === "avis") {
      const parsed = AvisBody.safeParse(body);
      if (!parsed.success) return fail(parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; "));
      const a = parsed.data;
      if (!a.servingId && !a.dishId) return fail("servingId ou dishId attendu");
      const recipeId = a.dishId ? (db.select({ recipeId: reserves.recipeId }).from(reserves).where(eq(reserves.id, a.dishId)).get()?.recipeId ?? null) : null;
      if (a.dishId && !recipeId) return fail("plat inconnu", 404);
      const f = saveFeedback(db, { recipeId, personId: p.id, servingId: a.servingId ?? null, rating: a.rating, tags: a.tags ?? [], note: a.note ?? null }, at);
      message = `Noté : ${RATING_LABEL[f.rating]}${f.tags.length ? ` (${f.tags.map((t) => TAG_LABEL[t]).join(", ")})` : ""}.`;
      extra = { avis: { id: f.id, recipeId: f.recipeId, rating: f.rating, tags: f.tags, note: f.note, at: f.at } };
    } else if (verb === "reglage") {
      const parsed = ReglageBody.safeParse(body);
      if (!parsed.success) return fail(parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; "));
      adjustReserve(db, parsed.data.dishId, { weights: parsed.data.weights, left: parsed.data.left }, at);
      message = "Réserve réajustée.";
    } else if (verb === "base-refaire") {
      const parsed = z.object({ family: z.string().max(40), rawG: z.number().min(0).max(20_000).optional(), grams: z.number().min(0).max(50_000).optional() }).safeParse(body);
      if (!parsed.success) return fail("{ family, rawG? | grams? } attendu");
      message = remakeBase(db, parsed.data.family, { rawG: parsed.data.rawG, grams: parsed.data.grams }, at).message;
    } else if (verb === "base-pesee") {
      const parsed = z.object({ baseId: z.string().max(80), grams: z.number().min(0).max(50_000) }).safeParse(body);
      if (!parsed.success) return fail("{ baseId, grams } attendu");
      message = `Pesée enregistrée : ${weighBase(db, parsed.data.baseId, parsed.data.grams, at).label}.`;
    } else if (verb === "base-fini") {
      const parsed = z.object({ baseId: z.string().max(80) }).safeParse(body);
      if (!parsed.success) return fail("{ baseId } attendu");
      message = `Récipient de ${closeBase(db, parsed.data.baseId, at).label} terminé.`;
    } else return fail("chemin inconnu", 404);
    return ok({ message, ...extra, plats: plats(db, p, now) });
  } catch (e) {
    if (e instanceof ReserveError || e instanceof FeedbackError) return fail(e.message, e.status);
    return fail(e instanceof Error ? e.message : "action impossible");
  }
}

// ─── Sport ───

/** Un exercice tel que l'app l'affiche : fiche, matériel, muscles, carnet. `at` : le cran choisi dans la séance
 * en cours ; sinon celui de la dernière fois. */
function exerciseView(p: Program, workouts: Workout[], id: string, at?: number) {
  const ex = p.exercises[id];
  const meta = META[id];
  const level = at ?? levelFor(workouts, id);
  return {
    id,
    ...ex,
    gear: (meta?.gear ?? []).map((g) => ({ id: g, label: GEAR_LABEL[g] })),
    pattern: meta?.pattern ?? null,
    muscles: musclesData(id, ex),
    level,
    last: lastFor(workouts, id),
    ready: ready(p, workouts, id),
    hasFigure: !!motionOf(p, id),
    // Durée d'une répétition au rythme guidé (secondes) : celle de la figure, ou de la planche sans figure.
    cycle: cycleDuration(guideMotion(p, id, level)),
    // Chaque cran de l'échelle : son nom, sa durée de répétition, la figure à demander (`GET sport/figures?ex=`).
    variants: (ex?.ladder ?? []).map((name, i) => ({ level: i, name, cycle: cycleDuration(guideMotion(p, id, i)), figure: `${id}:${i}` })),
    kg: usesKettlebell(id) ? (p.kettlebellKg ?? null) : null,
    // La figure qui rythme la série (courbe, mots de phase) : l'exercice lui-même, ou la planche s'il n'a pas la sienne.
    guideFigure: guideFigureId(p, id),
  };
}

function sport(db: Db, p: Person, today: string) {
  const program = programFor(db, p.id, today);
  const away = awayOf(db, p.id, today);
  const workouts = listWorkouts(db, p.id);
  const live = activeLive(db, p.id);
  const partner = listPeople(db)
    .filter((x) => x.id !== p.id)
    .map((x) => ({ id: x.id, name: x.name, program: programFor(db, x.id) }))
    .find((x) => x.program);
  return ok({
    today,
    program: program && {
      id: program.id,
      name: program.name,
      source: program.source ?? null,
      sessions: program.sessions,
      warmup: program.warmup,
      short: program.short,
      perWeek: program.perWeek,
      weekPlan: program.weekPlan,
      alsoTrack: program.alsoTrack,
      bonus: program.bonus,
      principles: program.principles,
      weekNote: program.weekNote,
      next: nextType(program, workouts),
      exercises: Object.keys(program.exercises).map((id) => exerciseView(program, workouts, id)),
      // Les figures dont chaque séance a besoin, à télécharger avant de partir.
      figureIds: Object.fromEntries(Object.entries(program.sessions).map(([k, def]) => [k, [...new Set([...def.blocks.flatMap((b) => b.items), ...(program.bonus?.items ?? [])].map((id) => guideFigureId(program, id)))]])),
    },
    workouts,
    apple: recentWorkouts(db, p.id, 20).map((w) => ({ start: w.start, type: String(w.meta?.type ?? "Séance"), minutes: w.value, distanceM: typeof w.meta?.distanceM === "number" ? w.meta.distanceM : null })),
    guide: guideOpts(db, p.id),
    live: live ? { id: live.id, type: live.live.type, pair: live.live.pair ?? null } : null,
    partner: partner ? { id: partner.id, name: partner.name, programId: partner.program!.id } : null,
    // Le mode sans matériel (annoncé par "materiel") : en cours ou null ; `main` : le programme habituel, qui revient après.
    away: away ? { since: away.since, until: away.until, main: mainProgramFor(db, p.id)?.name ?? null } : null,
  });
}

// ─── Historique des séances (src/lib/training/history.ts) ───

function historique(db: Db, p: Person, q: URLSearchParams, today: string): ApiReply {
  const sport = q.get("sport");
  const before = q.get("before");
  const limit = Math.max(1, Math.min(200, Number(q.get("limit")) || 40));
  const all = loadHistory(db, p.id).filter((i) => (q.get("toutes") ? true : !isMinorWalk(i)));
  const list = all.filter((i) => (!sport || i.sport === sport) && (!isDate(before) || i.date < before));
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7));
  const weeks = weeklySummary(all).filter((w) => w.week > addDays(monday, -7 * 12));
  const main = mainProgramFor(db, p.id);
  return ok({
    items: list.slice(0, limit),
    more: list.length > limit,
    weeks,
    sports: Object.entries(SPORT_LABEL).map(([id, label]) => ({ id, label, count: all.filter((i) => i.sport === id).length })).filter((s) => s.count > 0),
    activities: MANUAL_ACTIVITIES.map(({ activity, label }) => ({ activity, label })),
    kettlebellKg: main?.kettlebellKg ?? null,
  });
}

/** Le conseil d'aujourd'hui et de demain, et le bilan de progression par sport. */
function conseil(db: Db, p: Person, today: string): ApiReply {
  const items = loadHistory(db, p.id);
  const main = mainProgramFor(db, p.id);
  return ok({ readiness: readinessFor(db, p.id, today, items), progress: progress(items, today, { forcePerWeek: main?.perWeek ?? null }) });
}

function historiquePost(db: Db, p: Person, path: string[], body: unknown, today: string): ApiReply {
  try {
    if (path[2] === "supprimer") {
      const id = z.object({ id: z.string().max(80) }).safeParse(body);
      if (!id.success) return fail("{ id } attendu");
      return removeHistoryItem(db, p.id, id.data.id) ? ok({ message: "Séance supprimée." }) : fail("Séance introuvable, ou venue d'Apple Santé (elle se supprime dans l'app Santé).", 404);
    }
    if (path[2] === "kettlebell") {
      const kg = z.object({ kg: z.number().min(1).max(100).nullable() }).safeParse(body);
      if (!kg.success) return fail("{ kg } attendu (1 à 100, ou null)");
      const prog = setKettlebellKg(db, p.id, kg.data.kg);
      return prog ? ok({ message: "Poids de la kettlebell noté.", kettlebellKg: prog.kettlebellKg ?? null }) : fail("Pas de programme en cours.", 404);
    }
    const id = addManualSession(db, p.id, body as ManualSessionInput, today);
    return ok({ message: "Séance notée.", id });
  } catch (e) {
    if (e instanceof HistoryError) return fail(e.message);
    throw e;
  }
}

function materiel(db: Db, p: Person, body: unknown, today: string): ApiReply {
  const parsed = z.object({ on: z.boolean(), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).safeParse(body);
  if (!parsed.success) return fail("{ on, until? } attendu (until : AAAA-MM-JJ ou null)");
  if (parsed.data.on && parsed.data.until && parsed.data.until < today) return fail("La date de fin est déjà passée.");
  const away = setAway(db, p.id, parsed.data.on ? { until: parsed.data.until ?? null } : null, today);
  return ok({ message: away ? "Mode sans matériel activé : séances au poids du corps." : "Retour au programme habituel.", away: away ? { ...away, main: mainProgramFor(db, p.id)?.name ?? null } : null });
}

/** La figure « id » (au cran de la dernière fois) ou « id:cran » ; avec `d3`, sa version 3D en plus. */
function figureAt(db: Db, p: Person, program: Program | null, key: string, d3: boolean) {
  const [id, at] = key.split(":");
  const level = at != null && /^\d{1,2}$/.test(at) ? Number(at) : levelFor(listWorkouts(db, p.id), id);
  const f = figureOf(program, id, level);
  if (!f) return null;
  return { ...figureData(f.motion), level: figureLevel(program, id, level), muscles: musclesData(id, program?.exercises[id]), ...(d3 ? { d3: figure3d(id, f, program?.kettlebellKg ?? null) } : {}) };
}

function figure(db: Db, p: Person, id: string, q: URLSearchParams): ApiReply {
  const program = (q.get("programme") ? programById(db, q.get("programme")!) : null) ?? programFor(db, p.id);
  const f = figureAt(db, p, program, id, q.get("d3") === "1");
  return f ? ok({ id, ...f }) : fail("figure inconnue", 404);
}

function figures(db: Db, p: Person, q: URLSearchParams): ApiReply {
  const program = (q.get("programme") ? programById(db, q.get("programme")!) : null) ?? programFor(db, p.id);
  const ids = (q.get("ex") ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 60);
  const d3 = q.get("d3") === "1";
  // Sans liste : tous les exercices du programme, plus la figure de repli de ceux qui n'ont pas la leur.
  const list = ids.length ? ids : [...new Set(Object.keys(program?.exercises ?? {}).map((id) => [id, guideFigureId(program, id)]).flat())];
  const out: Record<string, unknown> = {};
  for (const id of list) {
    const f = figureAt(db, p, program, id, d3);
    if (f) out[id] = f;
  }
  return ok({ drawing: d3 ? { ...DRAWING, d3: DRAWING3 } : DRAWING, figures: out });
}

/** Ce qu'affiche l'app pour une séance : l'état, plus ce que le code calcule (objectif, suite, repos). */
export function liveView(db: Db, row: LiveRow, now: number) {
  const p = programById(db, row.live.program);
  const l = row.live;
  const workouts = listWorkouts(db, row.personId);
  const step = l.steps[l.i];
  const work = (s: Live["steps"][number] | undefined) => (s && (s.k === "ex" || s.k === "emom") ? s : null);
  const next = work(l.steps.slice(l.i + 1).find((s) => s.k === "ex" || s.k === "emom"));
  const cur = work(step);
  const ex = cur && p ? p.exercises[cur.ex] : null;
  // Le cran choisi pendant la séance compte tout de suite : la figure, le tempo et la durée de la série le suivent.
  const levelOf = (id: string) => l.levels[id] ?? levelFor(workouts, id);
  const reps = step?.k === "ex" && ex ? (l.cur.reps ?? suggestedReps(l, workouts, step.ex, step.set, ex.reps[0])) : null;
  return {
    ...row,
    now,
    opts: optsOf(l),
    state: phaseOf(l, row.ended, row.version, now, cur && ex && reps != null ? { ex, motion: guideMotion(p, cur.ex, levelOf(cur.ex)), reps } : null),
    figureIds: [...new Set(l.steps.flatMap((s) => (s.k === "ex" || s.k === "emom" ? [guideFigureId(p, s.ex)] : [])))],
    view: {
      step,
      exercise: cur && p ? exerciseView(p, workouts, cur.ex, levelOf(cur.ex)) : null,
      // Objectif de la série en cours : choisi sur un écran, sinon proposé comme sur le web.
      reps,
      restLeft: step?.k === "rest" && l.cur.restEnd != null ? Math.max(0, (l.cur.restEnd - clockOf(l, now)) / 1000) : null,
      next: next && p ? { step: next, exercise: exerciseView(p, workouts, next.ex, levelOf(next.ex)) } : null,
      paused: l.cur.paused != null,
    },
  };
}

const Geste = z.discriminatedUnion("k", [
  z.object({ k: z.literal("go"), at: z.number().int(), n: z.union([z.literal(1), z.literal(-1)]) }),
  z.object({ k: z.literal("record"), at: z.number().int(), ex: z.string().max(60), set: z.number().int().min(1).max(20), value: z.number().min(0).max(1000), level: z.number().int().min(0).max(20).optional() }),
  z.object({ k: z.literal("correct"), ex: z.string().max(60), set: z.number().int().min(1).max(20), value: z.number().min(0).max(1000) }),
  z.object({ k: z.literal("level"), ex: z.string().max(60), level: z.number().int().min(0).max(20) }),
  z.object({ k: z.literal("reps"), at: z.number().int(), reps: z.number().int().min(1).max(500) }),
  z.object({ k: z.literal("guide"), at: z.number().int(), on: z.boolean(), reps: z.number().int().min(1).max(500).optional(), lead: z.number().min(0).max(30).optional() }),
  z.object({ k: z.literal("pause"), at: z.number().int() }),
  z.object({ k: z.literal("resume"), at: z.number().int() }),
  z.object({ k: z.literal("lead+"), at: z.number().int(), sec: z.number().min(-3600).max(60) }),
  z.object({ k: z.literal("rest+"), at: z.number().int(), sec: z.number().min(-600).max(600) }),
  z.object({ k: z.literal("emom"), at: z.number().int() }),
  z.object({ k: z.literal("bonus"), at: z.number().int() }),
  z.object({ k: z.literal("opts"), opts: z.object({ auto: z.boolean().optional(), lead: z.number().optional(), change: z.number().optional() }) }),
]);

/** Applique un geste avec l'heure du serveur ; si un autre écran a écrit entre-temps, on rejoue sur son état. */
export function applyGeste(db: Db, row: LiveRow, a: LiveAction, now: number): LiveRow | null {
  const p = programById(db, row.live.program);
  if (!p) return null;
  let cur: LiveRow | null = row;
  for (let i = 0; i < 4 && cur && !cur.ended; i++) {
    const next = act(p, cur.live, a, now, listWorkouts(db, cur.personId));
    if (next === cur.live) return cur; // le geste ne s'applique plus (étape déjà passée)
    const w = writeLive(db, cur.id, cur.version, next, now);
    if (w.ok) return w.row;
    cur = w.row;
  }
  return cur;
}

function seance(db: Db, p: Person, req: AppRequest, now: number): ApiReply {
  const [, , id, verb] = req.path; // sport/seance/:id/:verb
  if (req.method === "GET" && !id) {
    const live = activeLive(db, p.id, now);
    return ok({ live: live ? liveView(db, live, now) : null });
  }
  if (req.method === "POST" && !id) {
    const parsed = z.object({ type: z.string().min(1).max(10).optional(), duo: z.boolean().optional() }).safeParse(req.body ?? {});
    if (!parsed.success) return fail("type de séance attendu");
    const program = programFor(db, p.id);
    if (!program) return fail("aucun programme en cours : choisis-en un dans Santé › Entraînement", 404);
    const type = parsed.data.type ?? nextType(program, listWorkouts(db, p.id));
    if (parsed.data.duo) {
      const other = listPeople(db).map((x) => ({ x, prog: programFor(db, x.id) })).find((o) => o.x.id !== p.id && o.prog);
      if (!other) return fail("personne d'autre n'a de programme", 404);
      const rows = createDuo(db, { personId: p.id, programId: program.id, type }, { personId: other.x.id, programId: other.prog!.id, type: nextType(other.prog!, listWorkouts(db, other.x.id)) }, now);
      if (!rows) return fail("séance impossible");
      return ok({ live: liveView(db, rows[0], now) });
    }
    const row = createLive(db, p.id, program.id, type, now);
    if (!row) return fail("séance inconnue pour ce programme");
    return ok({ live: liveView(db, row, now) });
  }
  const row = id ? getLive(db, id) : null;
  if (!row || row.personId !== p.id) return fail("séance inconnue", 404);
  if (req.method === "GET" && !verb) return ok({ live: liveView(db, row, now) });
  if (req.method === "POST" && verb === "geste") {
    const parsed = Geste.safeParse(req.body);
    if (!parsed.success) return fail(parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; "));
    if (row.ended) return fail("séance terminée", 409);
    const next = applyGeste(db, row, parsed.data as LiveAction, now);
    return next ? ok({ live: liveView(db, next, now) }) : fail("geste impossible");
  }
  if (req.method === "POST" && verb === "action") {
    const parsed = z.object({ action: z.enum(ACTIONS), revision: z.number().int().optional(), reps: z.number().min(0).max(1000).optional(), sec: z.number().min(-600).max(600).optional() }).passthrough().safeParse(req.body);
    if (!parsed.success) return fail(`action inconnue : ${ACTIONS.join(", ")}`);
    if (row.ended) return fail("séance terminée", 409);
    // Révision périmée : l'app recharge l'état (renvoyé avec le 409).
    if (parsed.data.revision != null && parsed.data.revision !== row.version) return { status: 409, body: { ok: false, error: "la séance a changé entre-temps : état rechargé", live: liveView(db, row, now) } };
    const step = row.live.steps[row.live.i];
    const v = liveView(db, row, now);
    const cur = step?.k === "ex" ? { ex: step.ex, set: step.set, reps: v.view.reps ?? 0, level: row.live.levels[step.ex] ?? levelFor(listWorkouts(db, row.personId), step.ex) } : null;
    const a = actionOf(row.live, parsed.data, cur);
    if (!a) return fail("rien à faire à cette étape");
    const next = applyGeste(db, row, a, now);
    return next ? ok({ live: liveView(db, next, now) }) : fail("geste impossible");
  }
  if (req.method === "POST" && verb === "fin") {
    const parsed = z.union([z.object({ note: z.string().max(2000), effort: z.number().int().min(1).max(10).nullable().optional() }), z.object({ abandon: z.literal(true) })]).safeParse(req.body);
    if (!parsed.success) return fail("{ note, effort? } ou { abandon: true } attendu");
    const r = endLive(db, row.id, "note" in parsed.data ? { note: parsed.data.note, effort: parsed.data.effort ?? null } : null, now);
    return r.ok ? ok({ message: r.message, workoutId: r.workoutId ?? null }) : fail(r.message);
  }
  return fail("chemin inconnu", 404);
}

/** Les sorties de course, de la plus récente à la plus ancienne, par pages ; avec l'uuid HealthKit de la séance. */
function sorties(db: Db, p: Person, q: URLSearchParams, now: number): ApiReply {
  const v = getRunProfile(db, p.id)?.enabled ? courseView(db, p.id, new Date(now)) : null;
  if (!v) return ok({ runs: [], more: false });
  const before = q.get("before");
  const limit = Math.max(1, Math.min(100, Number(q.get("limit")) || 20));
  const all = v.runs.filter((r) => !isDate(before) || r.date < before);
  const page = all.slice(0, limit);
  const ids = page.map((r) => r.sampleId);
  const ext = new Map(
    ids.length
      ? db
          .select({ id: healthSamples.id, ext: healthSamples.externalId })
          .from(healthSamples)
          .where(and(eq(healthSamples.personId, p.id), inArray(healthSamples.id, ids)))
          .all()
          .map((r) => [r.id, r.ext])
      : [],
  );
  const uuid = (id: string) => ext.get(id)?.replace(/^hk:/, "");
  return ok({ runs: page.map((r) => ({ ...r, ...(uuid(r.sampleId) ? { uuid: uuid(r.sampleId) } : {}) })), more: all.length > page.length });
}

function reglages(db: Db, p: Person, body: unknown): ApiReply {
  const parsed = z.object({ auto: z.boolean().optional(), lead: z.number().optional(), change: z.number().optional() }).safeParse(body);
  if (!parsed.success) return fail("{ auto, lead, change } attendu");
  const opts = setGuideOpts(db, p.id, parsed.data);
  // Une séance en cours prend les nouveaux réglages tout de suite.
  const live = activeLive(db, p.id);
  if (live) applyGeste(db, live, { k: "opts", opts: normOpts(opts) }, Date.now());
  return ok({ guide: opts });
}

// ─── Routeur ───

export function appApi(db: Db, req: AppRequest): ApiReply {
  const now = req.now ?? Date.now();
  const reply = (r: ApiReply): ApiReply => ({ status: r.status, body: { ...(clean(r.body) as Record<string, unknown>), generatedAt: new Date(now).toISOString() } });
  const k = byKey(db, req.headers);
  if (!k.link) return reply(k.error);
  const p = getPerson(db, k.link.personId);
  if (!p) return reply(fail("personne inconnue", 404));
  const actionId = req.method === "POST" ? actionIdOf(req.body) : null;
  if (!actionId) return reply(route(db, p, req, now));
  // Un geste à `actionId` : lu, fait et gardé dans une même transaction « immediate », pour qu'un renvoi
  // arrivé en même temps sur un autre processus attende la fin du premier au lieu de refaire le geste.
  const name = `${req.method} ${req.path.join("/")}`;
  return db.transaction(
    () => {
      const first = findAction(db, p.id, actionId);
      if (first) return first.route === name ? reply(replay(db, p, first.reply, now)) : reply(fail("actionId déjà utilisé pour une autre action", 409));
      const r = route(db, p, req, now);
      if (r.status === 200) saveAction(db, { personId: p.id, actionId, route: name, reply: clean(r.body) as Record<string, unknown> }, now);
      return reply(r);
    },
    { behavior: "immediate" },
  );
}

/** Un renvoi reconnu : le message (et la portion) du premier envoi, mais la réserve, le journal, la séance et
 * les pesées de maintenant : un autre geste a pu passer entre-temps (site, autre téléphone). */
function replay(db: Db, p: Person, first: Record<string, unknown>, now: number): ApiReply {
  const out: Record<string, unknown> = { ...first, replayed: true };
  const obj = (x: unknown) => (x && typeof x === "object" ? (x as Record<string, unknown>) : null);
  if ("plats" in out) out.plats = plats(db, p, now);
  const day = obj(out.jour)?.date;
  if (typeof day === "string") out.jour = jour(db, p, day);
  if ("weighIns" in out) out.weighIns = listWeighIns(db, p.id).slice(-60);
  const liveId = obj(out.live)?.id;
  const row = typeof liveId === "string" ? getLive(db, liveId) : null;
  if (row && row.personId === p.id) out.live = liveView(db, row, now);
  return { status: 200, body: out };
}

function route(db: Db, p: Person, req: AppRequest, now: number): ApiReply {
  const today = todayParis(new Date(now));
  const [a, b] = req.path;
  const route = `${req.method} ${a ?? ""}${b ? `/${b}` : ""}`;
  switch (route) {
    case "GET moi":
      return ok({ version: API_VERSION, features: FEATURES, person: { id: p.id, name: p.name }, today, running: !!getRunProfile(db, p.id)?.enabled });
    case "GET sante":
      return sante(db, p, req.query, today);
    case "GET statut":
      return ok({ status: statut(db, p, new Date(now)) });
    case "GET jour": {
      const d = req.query.get("date");
      return ok(jour(db, p, isDate(d) && d <= today ? d : today));
    }
    case "POST jour":
      return jourPost(db, p, req.body, today);
    case "POST pesee":
      return pesee(db, p, req.body, now);
    case "GET plats":
      return ok(plats(db, p, now));
    case "POST plats/manger":
    case "POST plats/annuler":
    case "POST plats/reglage":
    case "POST plats/base-refaire":
    case "POST plats/base-pesee":
    case "POST plats/base-fini":
    case "POST plats/avis":
      return platsPost(db, p, b, req.body, now);
    case "GET course": {
      const enabled = !!getRunProfile(db, p.id)?.enabled;
      return ok({ enabled, view: enabled ? courseView(db, p.id, new Date(now)) : null });
    }
    case "GET course/sorties":
      return sorties(db, p, req.query, now);
    case "GET sport":
      return sport(db, p, today);
    case "GET sport/figures":
      return req.path[2] ? figure(db, p, req.path[2], req.query) : figures(db, p, req.query);
    case "POST sport/reglages":
      return reglages(db, p, req.body);
    case "POST sport/materiel":
      return materiel(db, p, req.body, today);
    case "GET sport/historique":
      return historique(db, p, req.query, today);
    case "GET sport/conseil":
      return conseil(db, p, today);
    case "POST sport/historique": // et sport/historique/supprimer, sport/historique/kettlebell
      return historiquePost(db, p, req.path, req.body, today);
    case "GET sport/seance":
    case "POST sport/seance":
      return seance(db, p, req, now);
  }
  return fail("chemin inconnu", 404);
}
