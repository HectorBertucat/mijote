// Mode sans matériel (programme au poids du corps, retour automatique) et course enregistrée en marche.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "@/lib/db/open";
import { appApi, type AppRequest } from "@/lib/app-api/core";
import { ensureLink } from "@/lib/health/link";
import { recordedActivity } from "@/lib/health/activity";
import { ingestV2, parseV2 } from "@/lib/health/ingest-v2";
import { listSessions } from "@/lib/health/objectives";
import { healthSamples } from "@/lib/db/schema";
import { BODYWEIGHT_TEMPLATE } from "@/lib/training/bodyweight";
import { motionOf } from "@/lib/training/variants";
import { checkMotion } from "@/lib/training/motion-check";
import { META } from "@/lib/training/library";
import { EXERCISE_MUSCLES } from "@/lib/training/muscles";
import { KB_TEMPLATE, nextType } from "@/lib/training/program";
import { assignProgram, awayActive, awayOf, mainProgramFor, programFor, setAway, stopProgram } from "@/lib/training/programs";
import { listWorkouts, saveWorkout } from "@/lib/training/store";
import { seedTest } from "./helpers";

function setup() {
  const { db } = openDb(":memory:");
  seedTest(db);
  assignProgram(db, "alex", KB_TEMPLATE, "modele");
  return db;
}

test("sans matériel : chaque exercice a sa fiche, sa figure vérifiée, ses muscles, et ne demande ni kettlebell ni haltères", () => {
  const p = BODYWEIGHT_TEMPLATE;
  const used = new Set(Object.values(p.sessions).flatMap((s) => s.blocks.flatMap((b) => b.items)));
  assert.ok(used.size >= 8);
  for (const id of used) {
    assert.ok(p.exercises[id], `${id} : fiche`);
    const m = motionOf(p, id);
    assert.ok(m, `${id} : figure`);
    assert.deepEqual(checkMotion(m!), [], `${id} : figure vérifiée`);
    assert.ok(META[id], `${id} : bibliothèque`);
    assert.ok(!META[id].gear.some((g) => g === "kettlebell" || g === "halteres" || g === "bande" || g === "miniBande"), `${id} : matériel`);
    assert.ok(EXERCISE_MUSCLES[id], `${id} : muscles`);
  }
  // Les mêmes familles que la kettlebell : bas, tirage, poussée, épaules, gainage.
  const patterns = new Set([...used].map((id) => META[id].pattern));
  for (const f of ["squat", "fente", "charniere", "tirage", "poussee", "epaules", "gainage"] as const) assert.ok(patterns.has(f), f);
  for (const id of p.order) assert.ok(p.exercises[id], `ordre : ${id}`);
});

test("sans matériel : activé jusqu'à une date, le programme principal revient seul ; on peut l'arrêter avant", () => {
  const db = setup();
  const main = programFor(db, "alex", "2026-12-20")!;
  assert.equal(main.name, KB_TEMPLATE.name);
  setAway(db, "alex", { until: "2027-01-03" }, "2026-12-24");
  assert.equal(programFor(db, "alex", "2026-12-24")!.name, "Sans matériel");
  assert.equal(programFor(db, "alex", "2027-01-03")!.name, "Sans matériel");
  assert.equal(programFor(db, "alex", "2027-01-04")!.id, main.id, "retour automatique le lendemain de la date de fin");
  assert.equal(mainProgramFor(db, "alex")!.id, main.id);
  assert.equal(awayOf(db, "alex", "2027-01-04"), null);
  // Le programme sans matériel est gardé pour la fois suivante (ses crans restent) : le même id.
  const bw = programFor(db, "alex", "2026-12-25")!.id;
  setAway(db, "alex", null);
  assert.equal(programFor(db, "alex", "2026-12-25")!.id, main.id);
  setAway(db, "alex", { until: null }, "2027-02-01");
  assert.equal(programFor(db, "alex", "2027-06-01")!.id, bw);
  // Changer de programme principal ne touche pas au programme sans matériel, et inversement.
  const renfo = assignProgram(db, "alex", { ...KB_TEMPLATE, name: "Autre" }, "modele");
  assert.equal(mainProgramFor(db, "alex")!.id, renfo.id);
  assert.equal(programFor(db, "alex", "2027-06-01")!.id, bw);
  stopProgram(db, "alex");
  assert.equal(programFor(db, "alex", "2027-06-01")!.id, bw);
  assert.throws(() => setAway(db, "alex", { until: "2027-01-01" }, "2027-02-02"));
  assert.equal(awayActive({ since: "2026-12-24", until: "2027-01-03" }, "2026-12-23"), false);
});

test("sans matériel : la rotation A/B continue, le carnet garde le programme de chaque séance", () => {
  const db = setup();
  const kb = programFor(db, "alex")!;
  saveWorkout(db, "alex", { type: "B", minutes: 40, note: "", entries: [{ ex: "bulgare", sets: [8, 8, 8], level: 1 }], programId: kb.id }, new Date("2026-12-22T18:00:00Z"));
  setAway(db, "alex", { until: "2027-01-03" }, "2026-12-23");
  const bw = programFor(db, "alex", "2026-12-24")!;
  assert.equal(nextType(bw, listWorkouts(db, "alex")), "A", "après une B à la maison, la séance A au poids du corps");
  saveWorkout(db, "alex", { type: "A", minutes: 35, note: "", entries: [{ ex: "bwSquat", sets: [20, 20, 18], level: 0 }, { ex: "bwTableRow", sets: [10, 9, 9], level: 0 }], programId: bw.id }, new Date("2026-12-24T10:00:00Z"));
  const w = listWorkouts(db, "alex");
  assert.equal(w[0].programId, bw.id);
  assert.equal(w[0].entries.length, 2, "les exercices au poids du corps sont connus du carnet");
  assert.equal(nextType(bw, w), "B");
  // De retour : la kettlebell reprend après sa dernière séance à elle (B → A), sans compter celles au poids du corps.
  assert.equal(nextType(kb, w), "A");
  const labels = listSessions(db, "alex").filter((s) => s.source === "carnet").map((s) => s.label);
  assert.ok(labels.includes("Poids du corps A"));
});

test("api app : le mode sans matériel se lit et s'active", () => {
  const db = setup();
  const key = ensureLink(db, "alex").key;
  const call = (method: AppRequest["method"], path: string, body: unknown = null) => appApi(db, { method, path: path.split("/"), query: new URLSearchParams(), body, headers: new Headers({ "x-mijote-key": key }), now: Date.parse("2026-12-24T08:00:00Z") });
  const moi = call("GET", "moi").body as { features: string[] };
  assert.ok(moi.features.includes("materiel"));
  assert.equal((call("GET", "sport").body as { away?: unknown }).away, undefined, "absent hors du mode");
  assert.equal(call("POST", "sport/materiel", { on: true, until: "2026-12-01" }).status, 400);
  assert.equal(call("POST", "sport/materiel", { on: "oui" }).status, 400);
  const r = call("POST", "sport/materiel", { on: true, until: "2027-01-03" }).body as { away: { until: string; main: string } };
  assert.equal(r.away.until, "2027-01-03");
  assert.equal(r.away.main, KB_TEMPLATE.name);
  const s = call("GET", "sport").body as { program: { name: string; exercises: { id: string; hasFigure: boolean }[] }; away: { since: string } };
  assert.equal(s.program.name, "Sans matériel");
  assert.equal(s.away.since, "2026-12-24");
  assert.ok(s.program.exercises.every((e) => e.hasFigure));
  call("POST", "sport/materiel", { on: false });
  assert.equal((call("GET", "sport").body as { program: { name: string } }).program.name, KB_TEMPLATE.name);
});

test("course enregistrée en marche : rangée en course d'après l'allure ou la cadence", () => {
  assert.deepEqual(recordedActivity("walking", 40, 5200), { activity: "running", recordedAs: "walking" }); // 7,8 km/h
  assert.deepEqual(recordedActivity("walking", 45, 4500), { activity: "walking" }); // 6 km/h : marche rapide
  assert.deepEqual(recordedActivity("walking", 30, 3200, 158), { activity: "running", recordedAs: "walking" }); // 6,4 km/h mais 158 pas/min
  assert.deepEqual(recordedActivity("walking", 5, 800), { activity: "walking" }); // trop court pour juger
  assert.deepEqual(recordedActivity("hiking", 60, 8000), { activity: "hiking" });
  assert.deepEqual(recordedActivity("running", 30, 3000), { activity: "running" });

  const { db } = openDb(":memory:");
  seedTest(db);
  const parsed = parseV2({ version: 2, workouts: [
    { uuid: "w1", activity: "walking", start: "2026-12-10T17:00:00Z", end: "2026-12-10T17:42:00Z", durationMin: 42, distanceM: 5300, hrAvg: 148 },
    { uuid: "w2", activity: "walking", start: "2026-12-11T12:00:00Z", end: "2026-12-11T12:30:00Z", durationMin: 30, distanceM: 2600, hrAvg: 95 },
  ] }, new Date("2026-12-12T00:00:00Z"));
  assert.ok(!("error" in parsed));
  ingestV2(db, "alex", parsed as Exclude<typeof parsed, { error: string }>);
  const rows = db.select().from(healthSamples).all().filter((r) => r.kind === "workout").sort((a, b) => a.start.localeCompare(b.start));
  assert.equal(rows[0].meta!.activity, "running");
  assert.equal(rows[0].meta!.type, "Course");
  assert.equal(rows[0].meta!.recordedAs, "walking");
  assert.equal(rows[1].meta!.activity, "walking");
});
