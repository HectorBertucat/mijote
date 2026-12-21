// L'historique de toutes les séances d'une personne, en une liste : le carnet guidé (kettlebell, poids du corps…),
// les séances d'Apple Santé (course, natation, marche…) et celles notées à la main. Pour chacune, ce que l'on sait :
// durée, distance, allure, cœur, effort ; pour une séance guidée, le détail par exercice (séries, charge, volume,
// temps de travail). Une séance de renforcement de la montre le même jour qu'une séance du carnet est la même :
// ses chiffres (énergie, cœur) s'ajoutent à celle du carnet. Module pur (history-store.ts lit la base).
import type { Exercise, Workout } from "./program";

export type HistorySport = "kettlebell" | "poids_du_corps" | "renfo" | "course" | "natation" | "marche" | "velo" | "autre";

export const SPORT_LABEL: Record<HistorySport, string> = {
  kettlebell: "Kettlebell",
  poids_du_corps: "Poids du corps",
  renfo: "Renforcement",
  course: "Course",
  natation: "Natation",
  marche: "Marche",
  velo: "Vélo",
  autre: "Autre",
};

/** Les activités qu'on peut noter à la main (celles de l'app Exercice, en snake_case) et leur sport. */
export const MANUAL_ACTIVITIES: { activity: string; label: string; sport: HistorySport }[] = [
  { activity: "running", label: "Course", sport: "course" },
  { activity: "swimming", label: "Natation", sport: "natation" },
  { activity: "walking", label: "Marche", sport: "marche" },
  { activity: "hiking", label: "Randonnée", sport: "marche" },
  { activity: "cycling", label: "Vélo", sport: "velo" },
  { activity: "traditional_strength_training", label: "Musculation", sport: "renfo" },
  { activity: "functional_strength_training", label: "Renforcement", sport: "renfo" },
  { activity: "pilates", label: "Pilates", sport: "renfo" },
  { activity: "yoga", label: "Yoga", sport: "autre" },
  { activity: "other", label: "Autre", sport: "autre" },
];

/** Le sport d'une séance d'Apple Santé (ou notée à la main) d'après son activité, sinon son libellé. */
export function sportOfActivity(activity: string | null | undefined, label = ""): HistorySport {
  const a = (activity ?? "").toLowerCase();
  if (a === "running") return "course";
  if (a === "swimming") return "natation";
  if (a === "walking" || a === "hiking") return "marche";
  if (a === "cycling") return "velo";
  if (/strength|core_training|high_intensity|pilates|cross_training|functional/.test(a)) return "renfo";
  const l = label.toLowerCase();
  if (/kettle/.test(l)) return "kettlebell";
  if (/course|run/.test(l)) return "course";
  if (/nata|swim/.test(l)) return "natation";
  if (/marche|walk|rando/.test(l)) return "marche";
  if (/v[ée]lo|cycl/.test(l)) return "velo";
  if (/renfo|muscu|strength|gainage|pilates/.test(l)) return "renfo";
  return "autre";
}

export interface HistoryExercise {
  id: string;
  name: string;
  /** Répétitions (ou secondes, `unit: "s"`) par série ; « par côté » si `uni`. */
  sets: number[];
  unit: "reps" | "s";
  uni: boolean;
  level: number;
  variant: string | null;
  /** Charge tenue (kg) : notée avec la séance, sinon la kettlebell du programme (`kgEstimated`). */
  kg: number | null;
  kgEstimated: boolean;
  /** Répétitions × charge (les deux côtés comptés), en kg ; null sans charge. */
  volumeKg: number | null;
  /** Répétitions au total (les deux côtés comptés) ; null pour une tenue. */
  reps: number | null;
  sec: number | null;
}

export interface HistoryItem {
  id: string;
  date: string;
  /** Heure de début (ISO) quand on la connaît. */
  start: string | null;
  sport: HistorySport;
  label: string;
  source: "carnet" | "apple" | "manuel";
  minutes: number | null;
  distanceM: number | null;
  kcal: number | null;
  hrAvg: number | null;
  hrMax: number | null;
  /** Course, marche : secondes par km ; natation : secondes par 100 m. */
  pace: { sec: number; per: "km" | "100m" } | null;
  effort: number | null;
  note: string | null;
  /** Enregistrée sous une autre activité sur la montre (une course notée « marche »). */
  recordedAs: string | null;
  /** Séance guidée : le programme, la séance (A, B…) et le détail. */
  guided: { programId: string | null; programName: string | null; type: string; exercises: HistoryExercise[]; volumeKg: number | null; workSec: number | null } | null;
  /** Peut être supprimée d'ici (carnet, notée à la main) ; une séance d'Apple Santé se supprime dans Santé. */
  removable: boolean;
}

export interface AppleWorkoutRow {
  id: string;
  start: string;
  date: string;
  minutes: number;
  meta: Record<string, unknown> | null;
  externalId: string;
}

export interface ProgramInfo {
  id: string;
  name: string;
  short: string;
  away: boolean;
  kettlebellKg: number | null;
  exercises: Record<string, Exercise>;
}

const num = (m: Record<string, unknown> | null, k: string) => (typeof m?.[k] === "number" && Number.isFinite(m[k] as number) ? (m[k] as number) : null);

/** Allure : secondes par km (par 100 m en natation) ; rien sous 100 m ou sans durée. */
export function paceOf(sport: HistorySport, minutes: number | null, distanceM: number | null): HistoryItem["pace"] {
  if (!minutes || !distanceM || distanceM < 100) return null;
  if (sport === "natation") return { sec: Math.round((minutes * 60) / (distanceM / 100)), per: "100m" };
  if (sport === "course" || sport === "marche") return { sec: Math.round((minutes * 60) / (distanceM / 1000)), per: "km" };
  return null;
}

/** Une séance du carnet, détaillée. `kgOfProgram` : la kettlebell du programme, pour les séances d'avant
 * (charge non notée) ; `usesKg` dit si l'exercice se fait avec elle. */
export function guidedItem(w: Workout, prog: ProgramInfo | null, findExercise: (id: string) => Exercise | null, usesKg: (id: string) => boolean): HistoryItem {
  const exercises: HistoryExercise[] = w.entries.map((e) => {
    const x = prog?.exercises[e.ex] ?? findExercise(e.ex);
    const uni = !!x?.uni;
    const hold = x?.unit === "s";
    const estimated = e.kg == null && usesKg(e.ex) && !!prog?.kettlebellKg;
    const kg = e.kg ?? (estimated ? prog!.kettlebellKg! : null);
    const reps = hold ? null : e.sets.reduce((a, b) => a + b, 0) * (uni ? 2 : 1);
    return {
      id: e.ex,
      name: x?.short ?? e.ex,
      sets: e.sets,
      unit: hold ? "s" : "reps",
      uni,
      level: e.level,
      variant: x?.ladder[e.level] ?? null,
      kg,
      kgEstimated: estimated,
      volumeKg: kg != null && reps != null ? Math.round(kg * reps) : null,
      reps,
      sec: e.sec ?? null,
    };
  });
  const vols = exercises.map((e) => e.volumeKg).filter((v): v is number => v != null);
  const secs = exercises.map((e) => e.sec).filter((v): v is number => v != null);
  const sport: HistorySport = prog?.away ? "poids_du_corps" : prog && !prog.kettlebellKg && !exercises.some((e) => usesKg(e.id)) ? "renfo" : "kettlebell";
  return {
    id: `carnet:${w.id}`,
    date: w.date,
    start: null,
    sport,
    label: `${prog?.short ?? SPORT_LABEL[sport]} · séance ${w.type}`,
    source: "carnet",
    minutes: w.minutes,
    distanceM: null,
    kcal: null,
    hrAvg: null,
    hrMax: null,
    pace: null,
    effort: w.effort ?? null,
    note: w.note,
    recordedAs: null,
    guided: { programId: w.programId ?? null, programName: prog?.name ?? null, type: w.type, exercises, volumeKg: vols.length ? vols.reduce((a, b) => a + b, 0) : null, workSec: secs.length ? secs.reduce((a, b) => a + b, 0) : null },
    removable: true,
  };
}

export function appleItem(r: AppleWorkoutRow): HistoryItem {
  const m = r.meta;
  const label = String(m?.type ?? "Séance");
  const sport = sportOfActivity(typeof m?.activity === "string" ? m.activity : null, label);
  const distanceM = num(m, "distanceM");
  const manual = r.externalId.startsWith("manuel:");
  return {
    id: `apple:${r.id}`,
    date: r.date,
    start: r.start,
    sport,
    label,
    source: manual ? "manuel" : "apple",
    minutes: r.minutes || null,
    distanceM,
    kcal: num(m, "kcal"),
    hrAvg: num(m, "hrAvg"),
    hrMax: num(m, "hrMax"),
    pace: paceOf(sport, r.minutes, distanceM),
    effort: num(m, "effort"),
    note: typeof m?.note === "string" ? m.note : null,
    recordedAs: typeof m?.recordedAs === "string" ? m.recordedAs : null,
    guided: null,
    removable: manual,
  };
}

/** Toutes les séances, la plus récente d'abord. Une séance de renforcement de la montre (ou « autre ») le même jour
 * qu'une séance du carnet s'y fond : énergie, cœur et heure passent à la séance du carnet. */
export function mergeHistory(carnet: HistoryItem[], apple: HistoryItem[]): HistoryItem[] {
  const byDay = new Map<string, HistoryItem>();
  for (const c of carnet) if (!byDay.has(c.date)) byDay.set(c.date, c);
  const merged = carnet.map((c) => ({ ...c }));
  const index = new Map(merged.map((c) => [c.id, c]));
  const rest: HistoryItem[] = [];
  for (const a of apple) {
    const c = a.source === "apple" && (a.sport === "renfo" || a.sport === "autre" || a.sport === "kettlebell") ? byDay.get(a.date) : undefined;
    if (c) {
      const t = index.get(c.id)!;
      t.kcal ??= a.kcal;
      t.hrAvg ??= a.hrAvg;
      t.hrMax ??= a.hrMax;
      t.start ??= a.start;
      byDay.delete(a.date); // une seule séance de la montre par séance du carnet
    } else rest.push(a);
  }
  return [...merged, ...rest].sort((x, y) => y.date.localeCompare(x.date) || (y.start ?? "").localeCompare(x.start ?? ""));
}

export interface WeekSummary {
  /** Lundi de la semaine. */
  week: string;
  count: number;
  minutes: number;
  bySport: Partial<Record<HistorySport, { count: number; minutes: number; distanceM: number }>>;
}

const mondayOf = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
};

/** Le total de chaque semaine (lundi → dimanche), la plus récente d'abord ; la marche ne compte qu'au-delà de 20 min. */
export function weeklySummary(items: HistoryItem[]): WeekSummary[] {
  const weeks = new Map<string, WeekSummary>();
  for (const i of items) {
    if (i.sport === "marche" && (i.minutes ?? 0) < 20) continue;
    const w = mondayOf(i.date);
    const s = weeks.get(w) ?? { week: w, count: 0, minutes: 0, bySport: {} };
    s.count++;
    s.minutes += Math.round(i.minutes ?? 0);
    const b = (s.bySport[i.sport] ??= { count: 0, minutes: 0, distanceM: 0 });
    b.count++;
    b.minutes += Math.round(i.minutes ?? 0);
    b.distanceM += i.distanceM ?? 0;
    weeks.set(w, s);
  }
  return [...weeks.values()].sort((a, b) => b.week.localeCompare(a.week));
}

/** Les petites marches (moins de 20 min) sont des déplacements : l'historique les cache par défaut. */
export const isMinorWalk = (i: HistoryItem) => i.sport === "marche" && i.source === "apple" && (i.minutes ?? 0) < 20;
