"use server";

// Santé › Séances : noter une séance après coup, en supprimer une, le poids de la kettlebell.
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { getPerson } from "@/lib/health/store";
import { addManualSession, addProgramSession, HistoryError, removeHistoryItem, setKettlebellKg, type ManualSessionInput } from "@/lib/training/history-store";
import { programFor } from "@/lib/training/programs";

type Result = { ok: boolean; message: string };

const done = () => {
  revalidatePath("/sante/seances");
  revalidatePath("/sante/entrainement");
  revalidatePath("/sante");
};

const guard = (f: () => Result): Result => {
  try {
    return f();
  } catch (e) {
    return { ok: false, message: e instanceof HistoryError ? e.message : "Enregistrement impossible." };
  }
};

export async function addManualAction(personId: string, input: ManualSessionInput): Promise<Result> {
  if (!getPerson(db, personId)) return { ok: false, message: "Profil inconnu." };
  return guard(() => {
    addManualSession(db, personId, input);
    done();
    return { ok: true, message: "Séance notée." };
  });
}

export async function addProgramAction(personId: string, input: { type: string; date: string; minutes: number; effort?: number | null; note?: string; entries: { ex: string; sets: number[] }[] }): Promise<Result> {
  const program = getPerson(db, personId) ? programFor(db, personId) : null;
  if (!program) return { ok: false, message: "Pas de programme en cours." };
  return guard(() => {
    addProgramSession(db, personId, program, input);
    done();
    return { ok: true, message: "Séance notée dans le carnet." };
  });
}

export async function removeAction(personId: string, id: string): Promise<Result> {
  const ok = removeHistoryItem(db, personId, id);
  if (ok) done();
  return { ok, message: ok ? "Séance supprimée." : "Cette séance vient d’Apple Santé : elle se supprime dans l’app Santé." };
}

export async function kettlebellAction(personId: string, kg: number | null): Promise<Result> {
  const p = setKettlebellKg(db, personId, kg);
  if (!p) return { ok: false, message: "Pas de programme en cours." };
  done();
  return { ok: true, message: p.kettlebellKg ? `Kettlebell de ${p.kettlebellKg} kg notée.` : "Poids retiré." };
}
