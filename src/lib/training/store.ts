// Carnet d'entraînement : lecture et écriture des séances (table workouts).
import { randomUUID } from "crypto";
import { desc, eq } from "drizzle-orm";
import type { Db } from "@/lib/db/open";
import { workouts } from "@/lib/db/schema";
import { todayParis } from "@/lib/health/store";
import type { Workout } from "./program";
import { exerciseLookup } from "./programs";

export function listWorkouts(db: Db, personId: string): Workout[] {
  const findExercise = exerciseLookup(db, personId);
  return db
    .select()
    .from(workouts)
    .where(eq(workouts.personId, personId))
    .orderBy(desc(workouts.ts))
    .all()
    .map((w) => ({ id: w.id, date: w.date, ts: w.ts, type: w.type, minutes: w.minutes, note: w.note, programId: w.programId, effort: w.effort, entries: w.entries.filter((e) => findExercise(e.ex)) }));
}

export interface WorkoutInput {
  type: string;
  minutes: number;
  note: string;
  entries: { ex: string; sets: number[]; level: number; kg?: number | null; sec?: number | null }[];
  programId?: string | null;
  effort?: number | null;
  /** Le jour de la séance (saisie après coup) ; sinon celui de `now`. */
  date?: string;
}

const okNum = (n: unknown, lo: number, hi: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;

/** Enregistre une séance terminée (ou notée après coup) ; les entrées vides ou inconnues sont ignorées. */
export function saveWorkout(db: Db, personId: string, w: WorkoutInput, now = new Date()) {
  const findExercise = exerciseLookup(db, personId);
  const entries = w.entries
    .flatMap((e) => {
      const x = findExercise(e.ex);
      if (!x) return [];
      return [{
        ex: e.ex,
        sets: e.sets.filter((n) => Number.isFinite(n) && n >= 0).map((n) => Math.round(n)),
        level: Math.max(0, Math.min(x.ladder.length - 1, Math.round(e.level))),
        ...(okNum(e.kg, 0.5, 200) ? { kg: Math.round(e.kg * 10) / 10 } : {}),
        ...(okNum(e.sec, 1, 7200) ? { sec: Math.round(e.sec) } : {}),
      }];
    })
    .filter((e) => e.sets.length);
  if (!entries.length) return null;
  const id = randomUUID();
  db.insert(workouts)
    .values({ id, personId, date: w.date ?? todayParis(now), ts: now.getTime(), type: w.type, minutes: Math.max(0, Math.round(w.minutes)), note: w.note.trim() || null, entries, programId: w.programId ?? null, effort: okNum(w.effort, 1, 10) ? Math.round(w.effort) : null })
    .run();
  return id;
}

export const deleteWorkout = (db: Db, id: string) => db.delete(workouts).where(eq(workouts.id, id)).run();
