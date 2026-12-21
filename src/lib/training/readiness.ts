// « Le bon moment » : pour aujourd'hui et demain, ce qui convient d'après ce qui a été fait (et pas un plan
// fixe) — courir ou pas, quel type de sortie et combien de temps, la kettlebell, la natation, et combien de repos
// encore. Règles de docs/course.md (§ 2.6 la sortie la plus longue des 30 jours, § 4.8 signaux, § 4.11 placement :
// pas deux jours de course de suite en reprise, pas de jambes chargées la veille d'une sortie longue, kettlebell
// jamais deux jours de suite), appliquées à l'historique (history.ts). L'IA explique ce conseil, elle ne le change
// pas. Module pur.
import type { HistoryItem } from "./history";

export type Status = "go" | "easy" | "rest";
export type RunKind = "footing" | "sortie_longue" | "reprise";

export interface ReadinessInput {
  today: string;
  items: HistoryItem[];
  /** Signaux du matin en cours (variabilité basse, FC au repos haute, sommeil court, fatigue) : textes. */
  signals?: string[];
  /** Douleur ≥ 3 notée dans les 7 derniers jours (le jour et l'endroit). */
  pain?: { date: string; level: number; where: string | null } | null;
  sick?: boolean;
  /** Le programme de renforcement : la prochaine séance (son nom), le mode sans matériel, les séances visées. */
  strength?: { name: string; away: boolean; perWeek: number } | null;
  /** Les séances du carnet qui ont chargé les jambes (squat, fente, charnière) : leurs ids. */
  legSessions?: string[];
}

export interface Advice {
  status: Status;
  title: string;
  why: string;
}

export interface DayAdvice {
  date: string;
  /** La phrase de tête : ce qui convient le mieux ce jour-là. */
  headline: string;
  run: Advice & { kind?: RunKind; minutes?: number };
  strength: Advice | null;
  swim: Advice;
  /** Demain : le conseil suppose que celui d'aujourd'hui est suivi (son titre), s'il n'est pas déjà fait. */
  assumes?: string | null;
}

export interface Readiness {
  today: DayAdvice;
  tomorrow: DayAdvice;
  /** Le prochain jour conseillé pour courir (aujourd'hui compris), et le repos qu'il reste d'ici là. */
  nextRun: { date: string; restDays: number } | null;
  facts: string[];
}

/** Choix de Mijote (docs/course.md) : une sortie « dure » demande deux nuits avant la suivante. */
export const READY = { longMin: 60, hardEffort: 7, longFactor: 1.3, maxLongFactor: 1.1, restartDays: 14, minFooting: 20, maxFooting: 45 } as const;

const day = (d: string) => Date.parse(`${d}T12:00:00Z`);
const addDays = (d: string, n: number) => new Date(day(d) + n * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((day(b) - day(a)) / 86_400_000);
const r5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long" });

/** Une sortie qui fatigue : longue, notée dure, ou bien plus longue que d'habitude. */
export function isHardRun(r: HistoryItem, usual: number): boolean {
  return (r.minutes ?? 0) >= READY.longMin || (r.effort ?? 0) >= READY.hardEffort || (usual > 0 && (r.minutes ?? 0) >= usual * READY.longFactor);
}

const legsDay = (items: HistoryItem[], d: string, legIds: Set<string>) => items.some((i) => i.date === d && i.guided && legIds.has(i.id));

function dayAdvice(x: ReadinessInput, d: string, done: HistoryItem[]): DayAdvice {
  const runs = done.filter((i) => i.sport === "course" && i.date < d).sort((a, b) => a.date.localeCompare(b.date));
  const recentRuns = runs.slice(-8);
  const usual = median(recentRuns.map((r) => r.minutes ?? 0).filter((m) => m > 0));
  const last = runs[runs.length - 1] ?? null;
  const since = last ? daysBetween(last.date, d) : null;
  const longest30 = Math.max(0, ...runs.filter((r) => daysBetween(r.date, d) <= 30).map((r) => r.minutes ?? 0));
  const week = runs.filter((r) => daysBetween(r.date, d) <= 7);
  const longThisWeek = week.some((r) => isHardRun(r, usual));
  const legsBefore = legsDay(done, addDays(d, -1), new Set(x.legSessions ?? []));
  const signals = x.signals ?? [];
  const painActive = x.pain && x.pain.level >= 3 && daysBetween(x.pain.date, d) <= 7;

  // ─── Course ───
  let run: DayAdvice["run"];
  if (x.sick) run = { status: "rest", title: "Pas de course", why: "Malade : repos, on reprend quand ça va mieux." };
  else if (painActive) run = { status: "rest", title: "Pas de course", why: `Douleur notée le ${new Date(`${x.pain!.date}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}${x.pain!.where ? ` (${x.pain!.where})` : ""} : on attend qu'elle passe. Si elle dure, l'avis d'un professionnel de santé.` };
  else if (since === 0) run = { status: "rest", title: "Déjà couru", why: "Une sortie par jour suffit." };
  else if (since === 1) run = { status: "rest", title: "Repos pour les jambes", why: "Tu as couru hier : pas deux jours de suite en reprise, les tendons s'adaptent moins vite que le cœur." };
  else if (last && since === 2 && isHardRun(last, usual) && legsBefore)
    run = { status: "easy", title: "Footing facile, ou attendre demain", why: "Sortie dure avant-hier et kettlebell hier : si tu cours, court et tranquille." };
  else if (!last || since! >= READY.restartDays) {
    const minutes = last ? r5(Math.min(30, Math.max(READY.minFooting, usual * 0.7))) : 25;
    run = { status: "go", kind: "reprise", minutes, title: `Footing de reprise, ${minutes} min`, why: last ? `Pas de course depuis ${since} jours : on reprend court et facile, en marchant au besoin.` : "Une première sortie courte et facile, en marchant au besoin." };
  } else {
    const easyOnly = signals.length > 0 || legsBefore || longThisWeek || week.length < 2 || (last && isHardRun(last, usual) && since! < 3);
    if (!easyOnly && longest30 > 0) {
      const minutes = r5(Math.min(longest30 * READY.maxLongFactor, longest30 + 10));
      run = { status: "go", kind: "sortie_longue", minutes, title: `Sortie longue, ${minutes} min`, why: `Deux sorties cette semaine, rien de long encore : un peu plus long que ta plus longue des 30 jours (${Math.round(longest30)} min), au rythme où tu peux parler.` };
    } else {
      const base = Math.max(READY.minFooting, Math.min(READY.maxFooting, usual || 30, longest30 || 30));
      const minutes = r5(signals.length ? Math.max(READY.minFooting, Math.min(30, base * 0.7)) : base);
      const reason = signals.length
        ? `${signals[0]} Court et facile.`
        : legsBefore
          ? "Kettlebell hier : facile aujourd'hui, pas de sortie longue."
          : last && isHardRun(last, usual) && since! < 3
            ? "Ta dernière sortie était longue ou dure : on récupère en facile."
            : `${since} jours depuis ta dernière sortie : bon moment, au rythme où tu peux parler.`;
      run = { status: signals.length ? "easy" : "go", kind: "footing", minutes, title: `Footing facile, ${minutes} min`, why: reason };
    }
  }

  // ─── Renforcement ───
  let strength: DayAdvice["strength"] = null;
  if (x.strength) {
    const lastKb = done.filter((i) => i.guided && i.date < d).sort((a, b) => b.date.localeCompare(a.date))[0];
    const kbSince = lastKb ? daysBetween(lastKb.date, d) : null;
    const kbWeek = done.filter((i) => i.guided && daysBetween(i.date, d) <= 7 && i.date < d).length;
    const what = x.strength.away ? `${x.strength.name} (poids du corps)` : x.strength.name;
    if (x.sick) strength = { status: "rest", title: "Pas de renforcement", why: "Malade : repos." };
    else if (done.some((i) => i.guided && i.date === d)) strength = { status: "rest", title: "Déjà fait", why: "Séance faite aujourd'hui." };
    else if (kbSince === 1) strength = { status: "rest", title: "Repos musculaire", why: "Séance hier : les muscles se construisent pendant le repos, jamais deux jours de suite." };
    else if (run.kind === "sortie_longue") strength = { status: "easy", title: `${what} après la course, ou demain`, why: "Pas de jambes chargées avant une sortie longue ; le même jour, la course d'abord, 3 h d'écart." };
    else strength = { status: "go", title: `${what}`, why: kbSince == null ? "Première séance : le programme est prêt." : kbWeek >= x.strength.perWeek ? `${kbWeek} séances cette semaine : semaine tenue, celle-ci est un bonus.` : `${kbSince} jours depuis la dernière séance.` };
  }

  // ─── Natation ───
  const swimDone = done.some((i) => i.sport === "natation" && i.date === d);
  const afterLong = last && since === 1 && isHardRun(last, usual);
  const swim: Advice = x.sick
    ? { status: "rest", title: "Pas de natation", why: "Malade : repos." }
    : swimDone
      ? { status: "rest", title: "Déjà nagé", why: "Séance faite aujourd'hui." }
      : afterLong
        ? { status: "go", title: "Natation tranquille", why: "Le lendemain d'une sortie longue : la meilleure récupération active, sans impact." }
        : { status: "go", title: "Natation", why: run.status === "rest" ? "Un jour sans course : bonne place pour nager." : "Compatible avec tout ; plutôt un jour sans course." };

  const headline =
    run.status === "go"
      ? `Bon jour pour courir : ${run.title.toLowerCase()}.`
      : strength?.status === "go"
        ? `Jour de renforcement : ${strength.title}${run.status === "easy" ? ` ; si tu cours, ${run.title.toLowerCase()}` : ""}.`
        : run.status === "easy"
          ? `${run.title}.`
          : swim.status === "go"
            ? `${run.title}${strength?.status === "rest" && run.title !== strength.title ? ` et ${strength.title.toLowerCase()}` : ""} : natation tranquille ou repos.`
            : "Repos.";
  return { date: d, headline, run, strength, swim };
}

/** Ce que le conseil du jour ajoute à l'historique s'il est suivi : la course conseillée, sinon la séance de renforcement. */
function followed(a: DayAdvice, done: HistoryItem[], d: string): HistoryItem[] {
  const base = { start: null, label: "", source: "manuel" as const, distanceM: null, kcal: null, hrAvg: null, hrMax: null, pace: null, effort: null, note: null, recordedAs: null, removable: false };
  if (a.run.status === "go" && a.run.minutes) return [{ ...base, id: `prevu:course:${d}`, date: d, sport: "course", minutes: a.run.minutes, guided: null }];
  if (a.strength?.status === "go" && !done.some((i) => i.guided && i.date === d))
    return [{ ...base, id: `prevu:renfo:${d}`, date: d, sport: "kettlebell", minutes: 40, guided: { programId: null, programName: null, type: "", exercises: [], volumeKg: null, workSec: null } }];
  return [];
}

export function readiness(x: ReadinessInput): Readiness {
  const done = x.items.filter((i) => i.date <= x.today && (i.sport !== "marche" || (i.minutes ?? 0) >= 20));
  const today = dayAdvice(x, x.today, done);
  // Demain : en suivant le conseil d'aujourd'hui (la course, sinon le renforcement), s'il n'est pas déjà fait.
  const planned = followed(today, done, x.today);
  const tomorrow = dayAdvice({ ...x, legSessions: [...(x.legSessions ?? []), ...planned.filter((i) => i.guided).map((i) => i.id)] }, addDays(x.today, 1), [...done, ...planned]);
  tomorrow.assumes = planned.length ? (planned[0].sport === "course" ? today.run.title : today.strength!.title) : null;
  let nextRun: Readiness["nextRun"] = null;
  for (let k = 0; k <= 7; k++) {
    const d = addDays(x.today, k);
    const a = k === 0 ? today : k === 1 ? tomorrow : dayAdvice(x, d, done);
    if (a.run.status !== "rest") {
      nextRun = { date: d, restDays: k };
      break;
    }
  }
  const runs = done.filter((i) => i.sport === "course");
  const lastRun = runs.sort((a, b) => b.date.localeCompare(a.date))[0];
  const facts = [
    lastRun ? `Dernière course : ${weekday(lastRun.date)} ${new Date(`${lastRun.date}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}, ${Math.round(lastRun.minutes ?? 0)} min${lastRun.distanceM ? `, ${(lastRun.distanceM / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km` : ""}.` : "Aucune course enregistrée.",
    `${runs.filter((r) => daysBetween(r.date, x.today) < 7).length} course(s) sur 7 jours, ${done.filter((i) => i.guided && daysBetween(i.date, x.today) < 7).length} séance(s) de renforcement, ${done.filter((i) => i.sport === "natation" && daysBetween(i.date, x.today) < 7).length} natation(s).`,
    ...(x.signals ?? []),
  ];
  return { today, tomorrow, nextRun, facts };
}

/** Le conseil en texte, pour l'assistant (il l'explique, ne le change pas). */
export function readinessText(r: Readiness): string {
  const line = (label: string, a: DayAdvice) =>
    `${label} (${a.date})${a.assumes ? ` [si le conseil d'aujourd'hui est suivi : ${a.assumes}]` : ""} : ${a.headline} Course : ${a.run.title} — ${a.run.why}${a.strength ? ` Renforcement : ${a.strength.title} — ${a.strength.why}` : ""} Natation : ${a.swim.title}.`;
  return [
    "Conseil du jour (calculé par l'appli d'après les séances faites ; tu l'expliques, tu ne le changes pas, tu ne donnes pas d'autres durées) :",
    line("Aujourd'hui", r.today),
    line("Demain", r.tomorrow),
    r.nextRun ? `Prochaine course conseillée : ${r.nextRun.date}${r.nextRun.restDays ? ` (dans ${r.nextRun.restDays} jour${r.nextRun.restDays > 1 ? "s" : ""})` : " (aujourd'hui)"}.` : "",
    ...r.facts,
  ]
    .filter(Boolean)
    .join("\n");
}
