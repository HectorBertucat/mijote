"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { closeStock, eatPlate, saveRhythm, undoPlate, weighStock, type Rhythm } from "@/lib/components/store";

type Result = { ok: boolean; message: string };
const fail = (e: unknown): Result => ({ ok: false, message: e instanceof Error ? e.message : "Action impossible." });
const refresh = () => {
  revalidatePath("/assiette");
  revalidatePath("/composants");
  revalidatePath("/");
  revalidatePath("/sante", "layout");
};

/** « J'ai mangé ça » : les grammes de chaque composant, une ligne au journal de la personne. */
export async function eatPlateAction(personId: string, parts: { stockId: string; g: number }[]): Promise<Result & { plateId?: string }> {
  try {
    const r = eatPlate(db, personId, parts);
    refresh();
    return { ok: true, message: `Noté : ${r.kcal} kcal, ${r.protein} g de protéines.`, plateId: r.plateId };
  } catch (e) {
    return fail(e);
  }
}

export async function undoPlateAction(plateId: string): Promise<Result> {
  try {
    undoPlate(db, plateId);
    refresh();
    return { ok: true, message: "Assiette annulée : les grammes reviennent au frigo." };
  } catch (e) {
    return fail(e);
  }
}

export async function weighStockAction(stockId: string, grams: number): Promise<Result> {
  try {
    weighStock(db, stockId, grams);
    refresh();
    return { ok: true, message: "Pesée notée." };
  } catch (e) {
    return fail(e);
  }
}

export async function closeStockAction(stockId: string): Promise<Result> {
  try {
    closeStock(db, stockId);
    refresh();
    return { ok: true, message: "Retiré du frigo." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveRhythmAction(r: Rhythm): Promise<Result> {
  try {
    saveRhythm(db, r);
    refresh();
    return { ok: true, message: "Rythme enregistré." };
  } catch (e) {
    return fail(e);
  }
}
