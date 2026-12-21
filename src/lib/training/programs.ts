// Registre des programmes : qui suit quel programme (table training_programs). Un programme part
// d'un modèle (KB_TEMPLATE, RENFO_TEMPLATE), du générateur (generate.ts) ou de l'IA (ai.ts) ; une
// fois choisi, c'est une copie à la personne, qu'on peut remplacer (l'ancien est archivé, le carnet reste).
import { randomUUID } from "crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/lib/db/open";
import { people, trainingPrograms } from "@/lib/db/schema";
import { todayParis } from "@/lib/health/store";
import { BODYWEIGHT_TEMPLATE } from "./bodyweight";
import { LIBRARY } from "./library";
import { KB_TEMPLATE, type Exercise, type Program } from "./program";
import { RENFO_TEMPLATE } from "./renfo";

export const TEMPLATES: Program[] = [RENFO_TEMPLATE, KB_TEMPLATE, BODYWEIGHT_TEMPLATE].map((p) => ({ ...p, source: "modele" as const }));
export const templateById = (id: string) => TEMPLATES.find((p) => p.id === id) ?? null;

type Kind = "principal" | "sans_materiel";
const asProgram = (row: { id: string; personId: string; program: Program; source: Program["source"] }): Program => ({ ...row.program, id: row.id, people: [row.personId], source: row.source });

function current(db: Db, personId: string, kind: Kind): Program | null {
  const row = db
    .select()
    .from(trainingPrograms)
    .where(and(eq(trainingPrograms.personId, personId), eq(trainingPrograms.kind, kind), isNull(trainingPrograms.archivedAt)))
    .orderBy(desc(trainingPrograms.createdAt))
    .get();
  return row ? asProgram(row) : null;
}

// ─── Mode sans matériel ───

export interface Away {
  since: string;
  /** Dernier jour inclus ; null = jusqu'à ce qu'on l'arrête. */
  until: string | null;
}

/** Le mode sans matériel est-il en cours ce jour-là ? (pur) */
export const awayActive = (a: Away | null | undefined, today: string): a is Away => !!a && a.since <= today && (a.until == null || today <= a.until);

/** Le mode sans matériel de la personne, s'il est en cours aujourd'hui (passé la date de fin, il ne compte plus). */
export function awayOf(db: Db, personId: string, today = todayParis()): Away | null {
  const a = db.select({ a: people.trainingAway }).from(people).where(eq(people.id, personId)).get()?.a ?? null;
  return awayActive(a, today) ? a : null;
}

/** Active le mode sans matériel (`until` inclus, ou null), ou l'arrête (`null`). Le programme sans matériel
 * de la personne est créé au premier passage (copie du modèle) et gardé pour la fois suivante : ses crans restent. */
export function setAway(db: Db, personId: string, away: { until: string | null } | null, today = todayParis()): Away | null {
  if (!away) {
    db.update(people).set({ trainingAway: null }).where(eq(people.id, personId)).run();
    return null;
  }
  if (away.until != null && away.until < today) throw new Error("La date de fin est déjà passée.");
  const next: Away = { since: today, until: away.until };
  db.transaction((tx) => {
    if (!current(tx as unknown as Db, personId, "sans_materiel")) {
      const id = randomUUID();
      tx.insert(trainingPrograms).values({ id, personId, kind: "sans_materiel", source: "modele", program: { ...BODYWEIGHT_TEMPLATE, id, people: [personId], source: "modele" } }).run();
    }
    tx.update(people).set({ trainingAway: next }).where(eq(people.id, personId)).run();
  });
  return next;
}

/** Le programme principal de la personne (celui de tous les jours), qu'elle soit en mode sans matériel ou non. */
export const mainProgramFor = (db: Db, personId: string) => current(db, personId, "principal");

/** Le programme en cours d'une personne : le programme sans matériel pendant ce mode, sinon le principal ;
 * null si elle n'en suit pas. */
export function programFor(db: Db, personId: string, today = todayParis()): Program | null {
  if (awayOf(db, personId, today)) return current(db, personId, "sans_materiel") ?? mainProgramFor(db, personId);
  return mainProgramFor(db, personId);
}

/** Un programme par id (même archivé : une séance commencée le garde jusqu'au bout). */
export function programById(db: Db, id: string): Program | null {
  const row = db.select().from(trainingPrograms).where(eq(trainingPrograms.id, id)).get();
  return row ? asProgram(row) : templateById(id);
}

/** Donne un programme à une personne : il devient son programme principal, le précédent est archivé (le mode
 * sans matériel garde le sien). */
export function assignProgram(db: Db, personId: string, program: Program, source: NonNullable<Program["source"]>, request: unknown = null, id: string = randomUUID()): Program {
  db.transaction((tx) => {
    tx.update(trainingPrograms).set({ archivedAt: new Date().toISOString() }).where(and(eq(trainingPrograms.personId, personId), eq(trainingPrograms.kind, "principal"), isNull(trainingPrograms.archivedAt))).run();
    tx.insert(trainingPrograms).values({ id, personId, program: { ...program, id, people: [personId], source }, source, request }).run();
  });
  return { ...program, id, people: [personId], source };
}

/** Arrête le programme principal (le carnet reste). */
export function stopProgram(db: Db, personId: string) {
  db.update(trainingPrograms).set({ archivedAt: new Date().toISOString() }).where(and(eq(trainingPrograms.personId, personId), eq(trainingPrograms.kind, "principal"), isNull(trainingPrograms.archivedAt))).run();
}

/** Exercices connus (bibliothèque et exercices inventés des programmes de la personne) : le carnet garde les ids. */
export function exerciseLookup(db: Db, personId?: string): (id: string) => Exercise | null {
  const extra: Record<string, Exercise> = {};
  const rows = db.select({ program: trainingPrograms.program }).from(trainingPrograms).where(personId ? eq(trainingPrograms.personId, personId) : undefined).all();
  for (const r of rows) Object.assign(extra, r.program.exercises);
  return (id) => (Object.hasOwn(LIBRARY, id) ? LIBRARY[id] : Object.hasOwn(extra, id) ? extra[id] : null);
}
