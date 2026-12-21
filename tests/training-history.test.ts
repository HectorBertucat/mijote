// Historique des séances : carnet guidé + Apple Santé + notées à la main ; charge, volume, temps de travail, effort.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "@/lib/db/open";
import { appApi, type AppRequest } from "@/lib/app-api/core";
import { ensureLink } from "@/lib/health/link";
import { healthSamples } from "@/lib/db/schema";
import { act, entriesOf, startLive, workSeconds } from "@/lib/training/live";
import { mergeHistory, paceOf, sportOfActivity, weeklySummary, appleItem, isMinorWalk } from "@/lib/training/history";
import { addManualSession, addProgramSession, loadHistory, parisInstant, removeHistoryItem, setKettlebellKg } from "@/lib/training/history-store";
import { KB_TEMPLATE } from "@/lib/training/program";
import { assignProgram, programFor } from "@/lib/training/programs";
import { createLive, endLive, getLive, writeLive } from "@/lib/training/live-store";
import { listWorkouts } from "@/lib/training/store";
import { seedTest } from "./helpers";

function setup() {
  const { db } = openDb(":memory:");
  seedTest(db);
  assignProgram(db, "alex", KB_TEMPLATE, "modele");
  return db;
}

test("historique : allure, sport d'une activité, petites marches", () => {
  assert.deepEqual(paceOf("course", 30, 5000), { sec: 360, per: "km" });
  assert.deepEqual(paceOf("natation", 20, 1000), { sec: 120, per: "100m" });
  assert.equal(paceOf("velo", 30, 10000), null);
  assert.equal(sportOfActivity("traditional_strength_training"), "renfo");
  assert.equal(sportOfActivity("hiking"), "marche");
  assert.equal(sportOfActivity(null, "Kettlebell A"), "kettlebell");
  const walk = appleItem({ id: "w", start: "2026-12-01T10:00:00Z", date: "2026-12-01", minutes: 12, meta: { activity: "walking", type: "Marche" }, externalId: "hk:1" });
  assert.ok(isMinorWalk(walk));
});

test("historique : une séance de renforcement de la montre le jour d'une séance du carnet s'y fond", () => {
  const db = setup();
  db.insert(healthSamples).values({ id: "s1", personId: "alex", kind: "workout", start: "2026-10-19T17:00:00Z", value: 30, unit: "min", meta: { activity: "traditional_strength_training", type: "Musculation", kcal: 210, hrAvg: 118 }, externalId: "hk:s1" }).run();
  db.insert(healthSamples).values({ id: "s2", personId: "alex", kind: "workout", start: "2026-10-18T09:00:00Z", value: 40, unit: "min", meta: { activity: "swimming", type: "Natation", distanceM: 1500 }, externalId: "hk:s2" }).run();
  const h = loadHistory(db, "alex");
  const kb = h.find((i) => i.date === "2026-10-19")!;
  assert.equal(kb.source, "carnet");
  assert.equal(kb.kcal, 210);
  assert.equal(kb.hrAvg, 118);
  assert.equal(h.filter((i) => i.date === "2026-10-19").length, 1);
  const swim = h.find((i) => i.sport === "natation")!;
  assert.deepEqual(swim.pace, { sec: 160, per: "100m" });
  assert.equal(mergeHistory([], [swim])[0].id, swim.id);
});

test("historique : la kettlebell du programme donne la charge et le volume, estimés pour les séances d'avant", () => {
  const db = setup();
  let h = loadHistory(db, "alex");
  const before = h.find((i) => i.date === "2026-10-19")!.guided!;
  assert.equal(before.volumeKg, null, "sans poids connu, pas de volume");
  assert.equal(before.exercises.find((e) => e.id === "pushup")!.reps, 36);
  setKettlebellKg(db, "alex", 12);
  h = loadHistory(db, "alex");
  const g = h.find((i) => i.date === "2026-10-19")!.guided!;
  const goblet = g.exercises.find((e) => e.id === "goblet")!;
  assert.equal(goblet.kg, 12);
  assert.ok(goblet.kgEstimated);
  assert.equal(goblet.volumeKg, 54 * 12);
  const rdl = g.exercises.find((e) => e.id === "rdl")!;
  assert.equal(rdl.reps, 48, "un côté à la fois : les deux côtés comptent");
  assert.equal(g.exercises.find((e) => e.id === "pushup")!.kg, null, "pompes : poids du corps");
  assert.ok(g.volumeKg! > 0);
  assert.equal(weeklySummary(h).find((w) => w.week === "2026-10-19")!.bySport.kettlebell!.count, 1);
});

test("séance guidée : temps de travail par série, charge notée, effort à la fin", () => {
  const db = setup();
  setKettlebellKg(db, "alex", 12);
  const p = programFor(db, "alex")!;
  const t0 = Date.parse("2026-12-20T17:00:00Z");
  let l = startLive(p, "A", t0);
  l = act(p, l, { k: "go", at: 0, n: 1 }, t0 + 60_000); // échauffement → première série
  const ex = (l.steps[l.i] as { ex: string }).ex;
  l = act(p, l, { k: "guide", at: l.i, on: true, lead: 5 }, t0 + 70_000);
  assert.equal(workSeconds(l, t0 + 70_000), 10, "avant le départ du rythme : depuis l'arrivée sur l'étape");
  l = act(p, l, { k: "record", at: l.i, ex, set: 1, value: 15 }, t0 + 125_000);
  assert.deepEqual(l.spent![ex], [50], "du départ du rythme (5 s de mise en place) à la note");
  const e = entriesOf(l, (x) => (x === "goblet" ? 12 : null)).find((x) => x.ex === ex)!;
  assert.equal(e.sec, 50);
  assert.equal(e.kg, ex === "goblet" ? 12 : undefined);

  const row = createLive(db, "alex", p.id, "A", t0)!;
  assert.ok(writeLive(db, row.id, row.version, l).ok);
  const r = endLive(db, row.id, { note: "bien", effort: 7 }, t0 + 40 * 60_000);
  assert.ok(r.ok);
  const w = listWorkouts(db, "alex")[0];
  assert.equal(w.effort, 7);
  assert.equal(w.entries[0].sec, 50);
  assert.equal(w.entries[0].kg, 12);
  assert.equal(getLive(db, row.id)!.ended, true);
});

test("noter une séance : autre activité (comptée comme celle de la montre) ou séance du programme ; supprimer", () => {
  const db = setup();
  assert.equal(parisInstant("2026-12-20", "18:30").toISOString(), "2026-12-20T17:30:00.000Z");
  assert.equal(parisInstant("2026-07-14", "08:00").toISOString(), "2026-07-14T06:00:00.000Z");
  const id = addManualSession(db, "alex", { activity: "running", date: "2026-12-18", time: "18:30", minutes: 35, distanceM: 5000, effort: 5, note: "sans montre" }, "2026-12-20");
  assert.throws(() => addManualSession(db, "alex", { activity: "running", date: "2026-12-21", minutes: 30 }, "2026-12-20"));
  assert.throws(() => addManualSession(db, "alex", { activity: "parapente", date: "2026-12-19", minutes: 30 } as never, "2026-12-20"));
  const p = programFor(db, "alex")!;
  const kb = addProgramSession(db, "alex", p, { type: "B", date: "2026-12-19", minutes: 38, effort: 7, entries: [{ ex: "bulgare", sets: [9, 9, 8] }, { ex: "inconnu", sets: [3] }] }, "2026-12-20");
  const h = loadHistory(db, "alex");
  const run = h.find((i) => i.id === id)!;
  assert.equal(run.source, "manuel");
  assert.equal(run.sport, "course");
  assert.deepEqual(run.pace, { sec: 420, per: "km" });
  assert.equal(run.effort, 5);
  assert.equal(run.note, "sans montre");
  const b = h.find((i) => i.id === kb)!;
  assert.equal(b.date, "2026-12-19");
  assert.equal(b.guided!.exercises.length, 1);
  assert.equal(b.guided!.exercises[0].level, 1, "le cran de la dernière fois");
  assert.ok(removeHistoryItem(db, "alex", id));
  assert.ok(removeHistoryItem(db, "alex", kb));
  db.insert(healthSamples).values({ id: "hk", personId: "alex", kind: "workout", start: "2026-12-10T10:00:00Z", value: 30, unit: "min", meta: { activity: "running" }, externalId: "hk:x" }).run();
  assert.equal(removeHistoryItem(db, "alex", "apple:hk"), false, "une séance d'Apple Santé reste");
  assert.equal(removeHistoryItem(db, "sam", `carnet:${listWorkouts(db, "alex")[0].id}`), false, "pas celles d'un autre");
});

test("api app : historique, noter, supprimer, poids de la kettlebell, effort en fin de séance", () => {
  const db = setup();
  const key = ensureLink(db, "alex").key;
  const call = (method: AppRequest["method"], path: string, body: unknown = null) => {
    const [p, q] = path.split("?");
    return appApi(db, { method, path: p.split("/"), query: new URLSearchParams(q ?? ""), body, headers: new Headers({ "x-mijote-key": key }), now: Date.parse("2026-12-20T08:00:00Z") });
  };
  assert.ok((call("GET", "moi").body as { features: string[] }).features.includes("historique"));
  assert.equal(call("POST", "sport/historique/kettlebell", { kg: 12 }).status, 200);
  const added = call("POST", "sport/historique", { activity: "swimming", date: "2026-12-19", minutes: 25, distanceM: 1000 });
  assert.equal(added.status, 200);
  assert.equal(call("POST", "sport/historique", { activity: "swimming", date: "2026-12-25", minutes: 25 }).status, 400);
  const h = call("GET", "sport/historique?limit=3").body as { items: { id: string; sport: string; guided?: { volumeKg?: number } }[]; more: boolean; kettlebellKg: number; sports: { id: string }[] };
  assert.equal(h.items.length, 3);
  assert.ok(h.more);
  assert.equal(h.kettlebellKg, 12);
  assert.equal(h.items[0].sport, "natation");
  assert.ok(h.items.some((i) => (i.guided?.volumeKg ?? 0) > 0));
  const swims = call("GET", "sport/historique?sport=natation").body as { items: unknown[] };
  assert.equal(swims.items.length, 1);
  assert.equal(call("POST", "sport/historique/supprimer", { id: h.items[0].id }).status, 200);
  assert.equal(call("POST", "sport/historique/supprimer", { id: "apple:rien" }).status, 404);
  const live = (call("POST", "sport/seance", {}).body as { live: { id: string } }).live;
  assert.equal(call("POST", `sport/seance/${live.id}/fin`, { note: "", effort: 12 }).status, 400);
  assert.equal(call("POST", `sport/seance/${live.id}/fin`, { abandon: true }).status, 200);
});
