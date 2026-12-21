// L'historique en base : le carnet (workouts), les séances d'Apple Santé et celles notées à la main
// (health_samples, `externalId` « manuel:<uuid> » : elles comptent partout comme celles de la montre — charge de
// course, vue d'ensemble, objectifs). Le calcul et la mise en forme sont dans history.ts (pur).
import { randomUUID } from "crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/open";
import { healthSamples, trainingPrograms, workouts } from "@/lib/db/schema";
import { todayParis } from "@/lib/health/store";
import { activityLabel } from "@/lib/health/ingest";
import { usesKettlebell } from "./library";
import { appleItem, guidedItem, MANUAL_ACTIVITIES, mergeHistory, type HistoryItem, type ProgramInfo } from "./history";
import type { Program } from "./program";
import { exerciseLookup, mainProgramFor } from "./programs";
import { listWorkouts, saveWorkout } from "./store";

const info = (p: Program): ProgramInfo => ({ id: p.id, name: p.name, short: p.short, away: !!p.away, kettlebellKg: p.kettlebellKg ?? null, exercises: p.exercises });

/** Toutes les séances de la personne, la plus récente d'abord. */
export function loadHistory(db: Db, personId: string): HistoryItem[] {
  const programs = new Map(
    db
      .select()
      .from(trainingPrograms)
      .where(eq(trainingPrograms.personId, personId))
      .all()
      .map((r) => [r.id, info({ ...r.program, id: r.id })]),
  );
  const main = mainProgramFor(db, personId);
  const findExercise = exerciseLookup(db, personId);
  const carnet = listWorkouts(db, personId).map((w) => guidedItem(w, (w.programId ? programs.get(w.programId) : null) ?? (main ? info(main) : null), findExercise, usesKettlebell));
  const apple = db
    .select()
    .from(healthSamples)
    .where(and(eq(healthSamples.personId, personId), eq(healthSamples.kind, "workout")))
    .all()
    .map((r) => appleItem({ id: r.id, start: r.start, date: todayParis(new Date(r.start)), minutes: r.value, meta: (r.meta ?? null) as Record<string, unknown> | null, externalId: r.externalId }));
  return mergeHistory(carnet, apple);
}

/** L'instant UTC d'une heure de Paris (`AAAA-MM-JJ`, `HH:MM`), changement d'heure compris. */
export function parisInstant(date: string, time: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const shown = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(guess);
  const part = (t: string) => Number(shown.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour") % 24, part("minute"));
  return new Date(guess.getTime() - (asUtc - guess.getTime()));
}

export const ManualSession = z.object({
  activity: z.enum(MANUAL_ACTIVITIES.map((a) => a.activity) as [string, ...string[]]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  minutes: z.number().min(1).max(600),
  distanceM: z.number().min(0).max(300_000).nullable().optional(),
  effort: z.number().int().min(1).max(10).nullable().optional(),
  note: z.string().max(500).optional(),
});
export type ManualSessionInput = z.input<typeof ManualSession>;

export class HistoryError extends Error {}

/** Note une séance que la montre n'a pas enregistrée (course, natation, vélo…). */
export function addManualSession(db: Db, personId: string, input: ManualSessionInput, today = todayParis()): string {
  const r = ManualSession.safeParse(input);
  if (!r.success) throw new HistoryError("Séance illisible : activité, date et durée (1 à 600 min) attendues.");
  const s = r.data;
  if (s.date > today) throw new HistoryError("Pas de séance dans le futur.");
  const start = parisInstant(s.date, s.time ?? "12:00");
  const end = new Date(start.getTime() + s.minutes * 60_000);
  const label = MANUAL_ACTIVITIES.find((a) => a.activity === s.activity)?.label ?? activityLabel(s.activity);
  const id = randomUUID();
  const uuid = randomUUID();
  db.insert(healthSamples)
    .values({
      id,
      personId,
      kind: "workout",
      start: start.toISOString(),
      end: end.toISOString(),
      value: Math.round(s.minutes * 10) / 10,
      unit: "min",
      externalId: `manuel:${uuid}`,
      meta: { type: label, activity: s.activity, manual: true, distanceM: s.distanceM || null, ...(s.effort ? { effort: s.effort } : {}), ...(s.note?.trim() ? { note: s.note.trim() } : {}) },
    })
    .run();
  return `apple:${id}`;
}

/** Note après coup une séance du programme (faite sans la séance guidée). */
export function addProgramSession(db: Db, personId: string, program: Program, input: { type: string; date: string; minutes: number; effort?: number | null; note?: string; entries: { ex: string; sets: number[] }[] }, today = todayParis()): string {
  if (!(input.type in program.sessions)) throw new HistoryError("Séance inconnue dans ce programme.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date > today) throw new HistoryError("Date illisible ou dans le futur.");
  const prior = listWorkouts(db, personId);
  const entries = input.entries
    .filter((e) => program.exercises[e.ex])
    .map((e) => {
      const last = prior.find((w) => w.entries.some((x) => x.ex === e.ex))?.entries.find((x) => x.ex === e.ex);
      return { ex: e.ex, sets: e.sets, level: last?.level ?? 0, kg: program.kettlebellKg && usesKettlebell(e.ex) ? program.kettlebellKg : null };
    });
  const id = saveWorkout(db, personId, { type: input.type, minutes: input.minutes, note: input.note ?? "", effort: input.effort ?? null, entries, programId: program.id, date: input.date }, new Date(`${input.date}T18:00:00Z`));
  if (!id) throw new HistoryError("Aucune série notée : rien à enregistrer.");
  return `carnet:${id}`;
}

/** Supprime une séance du carnet ou notée à la main (pas une séance d'Apple Santé : elle reviendrait au prochain envoi). */
export function removeHistoryItem(db: Db, personId: string, id: string): boolean {
  const [kind, raw] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
  if (kind === "carnet") return db.delete(workouts).where(and(eq(workouts.id, raw), eq(workouts.personId, personId))).run().changes > 0;
  if (kind === "apple") {
    const row = db.select({ ext: healthSamples.externalId }).from(healthSamples).where(and(eq(healthSamples.id, raw), eq(healthSamples.personId, personId))).get();
    if (!row?.ext.startsWith("manuel:")) return false;
    return db.delete(healthSamples).where(eq(healthSamples.id, raw)).run().changes > 0;
  }
  return false;
}

/** Le poids de la kettlebell du programme principal (noté avec chaque série qui en demande une). */
export function setKettlebellKg(db: Db, personId: string, kg: number | null): Program | null {
  const p = mainProgramFor(db, personId);
  if (!p) return null;
  const value = kg != null && Number.isFinite(kg) && kg >= 1 && kg <= 100 ? Math.round(kg * 2) / 2 : null;
  const { id: _id, people: _p, source: _s, ...rest } = p;
  db.update(trainingPrograms).set({ program: { ...rest, id: p.id, people: [personId], source: p.source, kettlebellKg: value } as Program }).where(eq(trainingPrograms.id, p.id)).run();
  return { ...p, kettlebellKg: value };
}
