// « Est-ce que je progresse ? » : un bilan par sport (renforcement, course, natation) tiré de l'historique
// (history.ts). Ce qui va, ce qui va moins bien, quelques chiffres et leur évolution. Tout est calculé ici, en
// comparant les dernières séances aux précédentes ; les phrases sont écrites par le code (l'IA peut les reprendre,
// jamais les chiffres). Choix de Mijote, prudents : il faut au moins 3 séances de chaque côté pour parler d'une
// évolution, un écart de moins de 3 % est « stable ». Module pur.
import type { HistoryItem } from "./history";

export type ProgressSport = "force" | "course" | "natation";
export type Tone = "ok" | "warn" | "idle";

export interface Metric {
  label: string;
  value: string;
  /** L'évolution, en mots (« +6 % », « 8 s plus vite ») ; absente sans assez de séances. */
  delta?: string;
  tone: Tone;
}

export interface SportProgress {
  sport: ProgressSport;
  title: string;
  /** Une phrase : où l'on en est. */
  headline: string;
  good: string[];
  watch: string[];
  metrics: Metric[];
  /** La courbe du chiffre principal (volume par séance, allure…), la plus ancienne d'abord. */
  series: { date: string; value: number }[];
  seriesLabel: string;
  sessions: number;
}

export const PROGRESS = { minEach: 3, stablePct: 3, window: 84, longGapDays: 10 } as const;

const NB = " ";
const day = (d: string) => Date.parse(`${d}T12:00:00Z`);
const daysBetween = (a: string, b: string) => Math.round((day(b) - day(a)) / 86_400_000);
const addDays = (d: string, n: number) => new Date(day(d) + n * 86_400_000).toISOString().slice(0, 10);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0);
const fr = (n: number, d = 0) => n.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
const signed = (n: number, d = 0) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fr(Math.abs(n), d)}`;
const paceText = (sec: number, per: "km" | "100m") => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}${NB}/${per === "km" ? "km" : `100${NB}m`}`;
const dateText = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

/** Les dernières `n` et les `n` d'avant (ordre chronologique). */
function halves<T>(xs: T[], n = PROGRESS.minEach): { before: T[]; after: T[] } | null {
  if (xs.length < 2 * n) return null;
  const k = Math.min(Math.floor(xs.length / 2), 4);
  return { before: xs.slice(-2 * k, -k), after: xs.slice(-k) };
}

/** Séances par semaine sur les 4 dernières semaines pleines. */
const perWeek = (items: HistoryItem[], today: string) => items.filter((i) => i.date > addDays(today, -28) && i.date <= today).length / 4;

// ─── Renforcement ───

function force(items: HistoryItem[], today: string, target: number | null): SportProgress | null {
  const all = items.filter((i) => i.guided).sort((a, b) => a.date.localeCompare(b.date));
  if (!all.length) return null;
  const recent = all.filter((i) => i.date > addDays(today, -PROGRESS.window));
  const good: string[] = [];
  const watch: string[] = [];
  const metrics: Metric[] = [];

  const pw = perWeek(all, today);
  metrics.push({ label: "Séances par semaine", value: fr(pw, 1), delta: target ? `visé${NB}: ${target}` : undefined, tone: target ? (pw >= target - 0.5 ? "ok" : "warn") : "idle" });
  if (target && pw >= target - 0.5) good.push(`Régulier : ${fr(pw, 1)} séance${pw >= 2 ? "s" : ""} par semaine sur le dernier mois.`);
  else if (target && pw < target - 0.5) watch.push(`${fr(pw, 1)} séance${pw >= 2 ? "s" : ""} par semaine sur le dernier mois, pour ${target} visées : la régularité fait plus que l'intensité.`);

  // Par exercice : répétitions par séance (un côté) et cran, dernières séances contre les précédentes.
  const byEx = new Map<string, { date: string; reps: number; level: number; name: string; variant: string | null; sets: number[]; hold: boolean }[]>();
  for (const i of recent)
    for (const e of i.guided!.exercises) {
      const list = byEx.get(e.id) ?? [];
      list.push({ date: i.date, reps: e.sets.reduce((a, b) => a + b, 0), level: e.level, name: e.name, variant: e.variant, sets: e.sets, hold: e.unit === "s" });
      byEx.set(e.id, list);
    }
  let up = 0;
  let flat = 0;
  for (const list of byEx.values()) {
    const first = list[0];
    const last = list[list.length - 1];
    const name = last.name;
    if (last.level > first.level) {
      good.push(`${name} : passé au cran « ${last.variant ?? `n° ${last.level + 1}`} » depuis le ${dateText(first.date)}.`);
      up++;
      continue;
    }
    const h = halves(list);
    if (!h) continue;
    const a = mean(h.before.map((x) => x.reps));
    const b = mean(h.after.map((x) => x.reps));
    const d = pct(b, a);
    if (d >= PROGRESS.stablePct) {
      good.push(`${name} : ${signed(b - a)} ${last.hold ? "secondes" : "répétitions"} par séance (${fr(d)}${NB}%).`);
      up++;
    } else if (d <= -8) {
      watch.push(`${name} : ${signed(b - a)} ${last.hold ? "secondes" : "répétitions"} par séance sur les dernières fois. Fatigue, sommeil, repas ? Si ça dure, reprends le cran d'avant.`);
    } else {
      const same = list.slice(-4);
      if (same.length >= 4 && same.every((x) => Math.abs(x.reps - same[0].reps) <= 1)) flat++;
    }
  }
  if (flat > 0)
    watch.push(
      `${flat} exercice${flat > 1 ? "s" : ""} au même nombre de répétitions depuis 4 séances. Finir fatigué, c'est le signe que la charge est juste ; pour relancer, une répétition de plus sur la dernière série, ou une descente plus lente.`,
    );

  // Volume par séance (kg) quand la charge est connue.
  const vols = all.filter((i) => i.guided!.volumeKg).map((i) => ({ date: i.date, value: i.guided!.volumeKg! }));
  const hv = halves(vols.filter((v) => v.date > addDays(today, -PROGRESS.window)));
  if (vols.length) {
    const last = vols[vols.length - 1].value;
    const d = hv ? pct(mean(hv.after.map((v) => v.value)), mean(hv.before.map((v) => v.value))) : null;
    metrics.push({ label: "Volume par séance", value: `${fr(last)}${NB}kg`, delta: d == null ? undefined : Math.abs(d) < PROGRESS.stablePct ? "stable" : `${signed(d)}${NB}%`, tone: d == null ? "idle" : d >= PROGRESS.stablePct ? "ok" : d <= -8 ? "warn" : "idle" });
    if (d != null && d >= PROGRESS.stablePct) good.push(`Volume soulevé par séance en hausse de ${fr(d)}${NB}% (dernières séances contre les précédentes).`);
  }
  const reps = all.map((i) => ({ date: i.date, value: i.guided!.exercises.reduce((a, e) => a + (e.reps ?? 0), 0) }));
  metrics.push({ label: "Exercices en progrès", value: `${up}${NB}/${NB}${byEx.size}`, tone: up > 0 ? "ok" : "idle" });

  const last = all[all.length - 1];
  const gap = daysBetween(last.date, today);
  if (gap > PROGRESS.longGapDays) watch.push(`Dernière séance il y a ${gap} jours : reprends au cran d'avant, la force revient vite.`);
  const headline =
    up > 0 && !watch.length
      ? `Ça progresse : ${up} exercice${up > 1 ? "s" : ""} en hausse sur les ${Math.round(PROGRESS.window / 7)} dernières semaines.`
      : up > 0
        ? `Ça progresse sur ${up} exercice${up > 1 ? "s" : ""}, avec des points à surveiller.`
        : flat > 0
          ? "Stable : les répétitions tiennent, la charge est juste."
          : "Pas encore assez de séances pour juger : il en faut au moins 6 par exercice.";
  return {
    sport: "force",
    title: "Renforcement",
    headline,
    good,
    watch,
    metrics,
    series: vols.length >= 2 ? vols : reps,
    seriesLabel: vols.length >= 2 ? "Volume soulevé par séance (kg)" : "Répétitions par séance",
    sessions: all.length,
  };
}

// ─── Course et natation : allure, cœur, régularité ───

/** Vitesse par battement : plus haut = plus efficace (même allure à cœur plus bas). */
const efficiency = (i: HistoryItem) => (i.pace && i.hrAvg ? 1 / i.pace.sec / i.hrAvg : null);

function endurance(items: HistoryItem[], today: string, sport: "course" | "natation"): SportProgress | null {
  const per = sport === "natation" ? "100m" : "km";
  const all = items.filter((i) => i.sport === sport && i.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!all.length) return null;
  const recent = all.filter((i) => i.date > addDays(today, -PROGRESS.window * 2));
  const paced = recent.filter((i) => i.pace && (i.minutes ?? 0) >= (sport === "course" ? 15 : 10));
  const good: string[] = [];
  const watch: string[] = [];
  const metrics: Metric[] = [];

  const pw = perWeek(all, today);
  metrics.push({ label: "Par semaine", value: fr(pw, 1), tone: pw >= 1.5 ? "ok" : pw > 0 ? "idle" : "warn" });

  const h = halves(paced);
  if (h) {
    const a = median(h.before.map((i) => i.pace!.sec));
    const b = median(h.after.map((i) => i.pace!.sec));
    const faster = a - b; // secondes gagnées par km (ou 100 m)
    metrics.push({ label: "Allure", value: paceText(b, per), delta: Math.abs(faster) >= 1 ? `${fr(Math.abs(faster))}${NB}s ${faster > 0 ? "plus vite" : "plus lent"}` : "stable", tone: faster >= 2 ? "ok" : faster <= -5 ? "warn" : "idle" });
    const hrA = h.before.map((i) => i.hrAvg).filter((x): x is number => x != null);
    const hrB = h.after.map((i) => i.hrAvg).filter((x): x is number => x != null);
    if (hrA.length >= 2 && hrB.length >= 2) {
      const dHr = median(hrB) - median(hrA);
      metrics.push({ label: "Cœur moyen", value: `${fr(median(hrB))}${NB}bpm`, delta: `${signed(dHr)}${NB}bpm`, tone: "idle" });
      const effA = mean(h.before.map(efficiency).filter((x): x is number => x != null));
      const effB = mean(h.after.map(efficiency).filter((x): x is number => x != null));
      const dEff = pct(effB, effA);
      if (faster >= 2 && dEff >= PROGRESS.stablePct) good.push(`Plus rapide à cœur égal : ${fr(faster)}${NB}s gagnées ${per === "km" ? "au km" : "aux 100 m"}, et le cœur suit (${signed(dHr)}${NB}bpm). C'est l'endurance qui progresse.`);
      else if (faster >= 2 && dHr >= 4)
        watch.push(
          `Plus rapide (${fr(faster)}${NB}s ${per === "km" ? "au km" : "aux 100 m"}), mais le cœur monte aussi (${signed(dHr)}${NB}bpm) : tu ${sport === "natation" ? "nages" : "cours"} plus fort, pas encore plus facilement. Des séances plus tranquilles, où tu peux parler, construisent l'endurance.`,
        );
      else if (dEff >= PROGRESS.stablePct) good.push(`À cœur égal, tu vas plus vite qu'avant (${signed(dEff)}${NB}% d'allure par battement).`);
      else if (dEff <= -PROGRESS.stablePct * 2) watch.push(`À cœur égal, tu vas moins vite que les fois d'avant : fatigue, chaleur, ou moins de séances.`);
      else if (faster >= 2) good.push(`Plus rapide : ${fr(faster)}${NB}s gagnées ${per === "km" ? "au km" : "aux 100 m"}.`);
    } else if (faster >= 2) good.push(`Plus rapide : ${fr(faster)}${NB}s gagnées ${per === "km" ? "au km" : "aux 100 m"}.`);
  }

  const dist = recent.map((i) => i.distanceM ?? 0);
  const longest = Math.max(0, ...all.filter((i) => i.date > addDays(today, -30)).map((i) => i.distanceM ?? 0));
  if (sport === "course" && longest > 0) metrics.push({ label: "La plus longue (30 j)", value: `${fr(longest / 1000, 1)}${NB}km`, tone: "idle" });
  if (sport === "natation" && dist.length >= 4) {
    const same = dist.slice(-6);
    if (same.length >= 4 && same.every((d) => d === same[0])) watch.push(`Toujours ${fr(same[0])}${NB}m : pour progresser en endurance, allonge une séance par semaine de 200 à 300${NB}m, plus lentement.`);
  }
  const gap = daysBetween(all[all.length - 1].date, today);
  if (gap > PROGRESS.longGapDays) watch.push(`Dernière ${sport === "natation" ? "séance" : "sortie"} il y a ${gap} jours.`);
  else if (pw >= 1.5) good.push(`Régulier : ${fr(pw, 1)} ${sport === "natation" ? "séance" : "sortie"}${pw >= 2 ? "s" : ""} par semaine sur le dernier mois.`);
  const recorded = recent.filter((i) => i.recordedAs && i.date > addDays(today, -PROGRESS.window)).length;
  if (recorded) good.push(`${recorded} sortie${recorded > 1 ? "s" : ""} enregistrée${recorded > 1 ? "s" : ""} en marche, comptée${recorded > 1 ? "s" : ""} en course.`);

  const headline = !h
    ? `Pas encore assez de ${sport === "natation" ? "séances" : "sorties"} récentes pour juger de l'allure : il en faut 6.`
    : good.length && !watch.length
      ? "Ça progresse."
      : good.length
        ? "Des progrès, et un point à surveiller."
        : watch.length
          ? "À surveiller."
          : "Stable.";
  return {
    sport,
    title: sport === "natation" ? "Natation" : "Course",
    headline,
    good,
    watch,
    metrics,
    series: paced.map((i) => ({ date: i.date, value: i.pace!.sec })),
    seriesLabel: sport === "natation" ? "Allure aux 100 m (s, plus bas = plus vite)" : "Allure au km (s, plus bas = plus vite)",
    sessions: all.length,
  };
}

/** Le bilan de chaque sport pratiqué (renforcement, course, natation), le plus fourni d'abord. */
export function progress(items: HistoryItem[], today: string, opts: { forcePerWeek?: number | null } = {}): SportProgress[] {
  return [force(items, today, opts.forcePerWeek ?? null), endurance(items, today, "course"), endurance(items, today, "natation")]
    .filter((p): p is SportProgress => !!p && p.sessions > 0 && p.series.length + p.good.length + p.watch.length > 0)
    .filter((p) => p.sport === "force" || items.some((i) => i.sport === p.sport && i.date > addDays(today, -PROGRESS.window * 2)));
}
