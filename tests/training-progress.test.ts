// Bilan de progression et conseil du jour, sur des historiques fictifs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "@/lib/db/open";
import { appApi, type AppRequest } from "@/lib/app-api/core";
import { ensureLink } from "@/lib/health/link";
import type { HistoryItem } from "@/lib/training/history";
import { progress } from "@/lib/training/progress";
import { readiness, readinessText } from "@/lib/training/readiness";
import { sportContext } from "@/lib/training/history-store";
import { KB_TEMPLATE } from "@/lib/training/program";
import { assignProgram } from "@/lib/training/programs";
import { seedTest } from "./helpers";

const base = { start: null, source: "apple" as const, kcal: null, hrMax: null, effort: null, note: null, recordedAs: null, guided: null, removable: false };
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function swim(date: string, minutes: number, hr: number): HistoryItem {
  return { ...base, id: `s${date}`, date, sport: "natation", label: "Natation", minutes, distanceM: 1000, hrAvg: hr, pace: { sec: Math.round((minutes * 60) / 10), per: "100m" } };
}
function run(date: string, minutes: number, km: number, hr: number | null = 150, effort: number | null = null): HistoryItem {
  return { ...base, id: `r${date}`, date, sport: "course", label: "Course", minutes, distanceM: km * 1000, hrAvg: hr, effort, pace: { sec: Math.round((minutes * 60) / km), per: "km" } };
}
function kb(date: string, reps: number, level = 0, id = "goblet"): HistoryItem {
  return {
    ...base,
    id: `k${date}`,
    date,
    sport: "kettlebell",
    label: "Kettlebell",
    source: "carnet",
    minutes: 40,
    distanceM: null,
    hrAvg: null,
    pace: null,
    removable: true,
    guided: { programId: null, programName: null, type: "A", volumeKg: reps * 3 * 12, workSec: null, exercises: [{ id, name: "Goblet squat", sets: [reps, reps, reps], unit: "reps", uni: false, level, variant: `cran ${level}`, kg: 12, kgEstimated: false, volumeKg: reps * 3 * 12, reps: reps * 3, sec: null }] },
  };
}

test("progression : natation plus rapide mais cœur plus haut → à surveiller ; plus rapide à cœur égal → ça progresse", () => {
  const today = "2026-12-20";
  const harder = [20, 20, 20, 20, 19, 19, 19, 19].map((m, k) => swim(addDays(today, -7 * (8 - k)), m, k < 4 ? 155 : 168));
  const p = progress(harder, today).find((x) => x.sport === "natation")!;
  assert.ok(p.watch.some((w) => /le cœur monte/.test(w)), p.watch.join(" | "));
  assert.ok(p.watch.some((w) => /Toujours 1 000/.test(w)) || p.watch.some((w) => /Toujours/.test(w)));
  const easier = [20, 20, 20, 20, 19, 19, 19, 19].map((m, k) => swim(addDays(today, -7 * (8 - k)), m, 160));
  const q = progress(easier, today).find((x) => x.sport === "natation")!;
  assert.ok(q.good.some((g) => /à cœur égal/i.test(g)), q.good.join(" | "));
  assert.equal(q.metrics.find((m) => m.label === "Allure")!.value, "1:54 /100 m");
});

test("progression : renforcement — cran gagné, répétitions en hausse, régularité ; trop peu de séances : on ne juge pas", () => {
  const today = "2026-12-20";
  const items = [10, 10, 11, 12, 13, 14].map((r, k) => kb(addDays(today, -4 * (6 - k)), r));
  const p = progress(items, today, { forcePerWeek: 2 }).find((x) => x.sport === "force")!;
  assert.ok(p.good.some((g) => /Goblet squat : \+/.test(g)), p.good.join(" | "));
  assert.equal(p.metrics[0].label, "Séances par semaine");
  const level = [kb("2026-11-01", 12, 0), kb("2026-12-01", 8, 1)];
  assert.ok(progress(level, today).find((x) => x.sport === "force")!.good.some((g) => /passé au cran « cran 1 »/.test(g)));
  const few = progress([kb("2026-12-18", 12)], today).find((x) => x.sport === "force")!;
  assert.match(few.headline, /Pas encore assez/);
});

test("conseil : pas deux jours de course de suite, footing après une course, sortie longue bornée à 1,1 × la plus longue", () => {
  const today = "2026-12-20";
  // Couru hier : repos aujourd'hui ; demain, footing.
  let r = readiness({ today, items: [run("2026-12-13", 40, 6), run("2026-12-16", 40, 6), run("2026-12-19", 40, 6)] });
  assert.equal(r.today.run.status, "rest");
  assert.equal(r.nextRun!.date, "2026-12-21");
  // Deux sorties faciles cette semaine, rien de long : sortie longue ≤ 1,1 × 50 min.
  r = readiness({ today, items: [run("2026-12-01", 50, 7), run("2026-12-15", 35, 5), run("2026-12-17", 35, 5)] });
  assert.equal(r.today.run.kind, "sortie_longue");
  assert.equal(r.today.run.minutes, 55);
  // Signal du matin : footing court.
  r = readiness({ today, items: [run("2026-12-01", 50, 7), run("2026-12-15", 45, 6), run("2026-12-17", 45, 6)], signals: ["Sommeil court."] });
  assert.equal(r.today.run.status, "easy");
  assert.ok(r.today.run.minutes! <= 30);
  // Kettlebell hier : pas de sortie longue, et pas de kettlebell aujourd'hui.
  const k = kb("2026-12-19", 12);
  r = readiness({ today, items: [run("2026-12-01", 50, 7), run("2026-12-15", 35, 5), run("2026-12-17", 35, 5), k], legSessions: [k.id], strength: { name: "Kettlebell · Séance B", away: false, perWeek: 3 } });
  assert.equal(r.today.run.kind, "footing");
  assert.equal(r.today.strength!.status, "rest");
  // Douleur : pas de course.
  r = readiness({ today, items: [run("2026-12-15", 35, 5)], pain: { date: "2026-12-18", level: 4, where: "genou" } });
  assert.equal(r.today.run.status, "rest");
  assert.match(r.today.run.why, /genou/);
  // Longtemps sans courir : reprise courte.
  r = readiness({ today, items: [run("2026-10-01", 50, 7)] });
  assert.equal(r.today.run.kind, "reprise");
  assert.ok(r.today.run.minutes! <= 30);
  // Le lendemain d'une sortie longue, la natation est conseillée en récupération.
  r = readiness({ today, items: [run("2026-12-10", 45, 6), run("2026-12-19", 70, 9)] });
  assert.match(r.today.swim.why, /récupération/);
});

test("conseil : demain suppose le conseil d'aujourd'hui suivi ; texte pour l'assistant", () => {
  const today = "2026-12-20";
  const r = readiness({ today, items: [run("2026-12-15", 35, 5), run("2026-12-17", 35, 5)], strength: { name: "Kettlebell · Séance A", away: false, perWeek: 3 } });
  assert.equal(r.today.run.status, "go");
  assert.ok(r.tomorrow.assumes);
  assert.equal(r.tomorrow.run.status, "rest", "courir aujourd'hui : pas demain");
  assert.equal(r.tomorrow.strength!.status, "go");
  const t = readinessText(r);
  assert.match(t, /tu ne le changes pas/);
  assert.match(t, /Demain/);
});

test("assistant et api : le sport de la personne en texte ; GET sport/conseil", () => {
  const { db } = openDb(":memory:");
  seedTest(db);
  assignProgram(db, "alex", KB_TEMPLATE, "modele");
  const text = sportContext(db, "alex", "2026-10-20");
  assert.ok(text && /Conseil du jour/.test(text) && /Bilan de progression/.test(text));
  assert.equal(sportContext(db, "sam", "2026-10-20"), null);
  const key = ensureLink(db, "alex").key;
  const call = (method: AppRequest["method"], path: string) => appApi(db, { method, path: path.split("/"), query: new URLSearchParams(), body: null, headers: new Headers({ "x-mijote-key": key }), now: Date.parse("2026-10-20T08:00:00Z") });
  assert.ok((call("GET", "moi").body as { features: string[] }).features.includes("conseil"));
  const c = call("GET", "sport/conseil").body as { readiness: { today: { headline: string }; tomorrow: unknown }; progress: { sport: string }[] };
  assert.ok(c.readiness.today.headline);
  assert.ok(c.progress.some((p) => p.sport === "force"));
});
