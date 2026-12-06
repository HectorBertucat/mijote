"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db/client";
import { isDay, parsePeriod } from "@/lib/week/period";
import { addRecipe, clearWeek, cyclePlace, loadSelection, loadWeek, proposeWeek, removeRecipe, setExtra, setFactor, setMissingIgnored, setPeriod, swapRecipe, weekView } from "@/lib/week/store";
import { startShoppingList } from "@/lib/shopping/build";
import { takePack } from "@/lib/packs/store";

function weekOf(formData: FormData): string {
  const w = String(formData.get("w") ?? "");
  if (!isDay(w)) throw new Error("Semaine invalide.");
  return w;
}

const back = (w: string, done: string, f?: FormDataEntryValue | null) =>
  redirect(`/semaine?w=${w}&done=${encodeURIComponent(done)}${f ? `&f=${encodeURIComponent(String(f))}` : ""}`);

/** Un tap sur une présence : maison → bureau → absent → maison. Les recettes retenues sont redistribuées. */
export async function togglePlace(slotId: string) {
  cyclePlace(db, slotId);
  revalidatePath("/semaine");
}

/** « Du … au … » : la période change (début, nombre de jours) ; recettes et absences suivent. */
export async function periodAction(formData: FormData) {
  const w = weekOf(formData);
  const p = parsePeriod(String(formData.get("from") ?? ""), String(formData.get("to") ?? ""));
  if (!p) throw new Error("Période invalide.");
  const start = setPeriod(db, w, p);
  revalidatePath("/semaine");
  back(start, `period:${p.days}`);
}

/**
 * « Ignorer » l'avertissement des repas sans plat, pour cette période (`n` : combien), ou le rétablir
 * (`n` vide). Depuis l'accueil (`from=accueil`), on y reste.
 */
export async function ignoreMissingAction(formData: FormData) {
  const w = weekOf(formData);
  const n = Number(formData.get("n") ?? "");
  setMissingIgnored(db, w, Number.isInteger(n) && n > 0 ? n : null);
  revalidatePath("/");
  revalidatePath("/semaine");
  if (formData.get("from") === "accueil") redirect("/");
  back(w, n > 0 ? "ignore" : "unignore");
}

export async function proposeAction(formData: FormData) {
  const w = weekOf(formData);
  const p = await proposeWeek(db, w);
  revalidatePath("/semaine");
  back(w, p ? `propose:${p.slugs.join(",")}` : "propose:");
}

/** « Prendre ce pack » : ses recettes remplacent celles de la semaine, à ses quantités. */
export async function packAction(formData: FormData) {
  const w = weekOf(formData);
  const p = takePack(db, w, String(formData.get("pack") ?? ""));
  revalidatePath("/");
  revalidatePath("/semaine");
  back(w, `pack:${p.slug}`, formData.get("f"));
}

export async function swapAction(formData: FormData) {
  const w = weekOf(formData);
  const out = String(formData.get("slug") ?? "");
  const before = new Set(String(formData.get("current") ?? "").split(",").filter(Boolean));
  const p = await swapRecipe(db, w, out);
  revalidatePath("/semaine");
  const added = p?.slugs.find((s) => !before.has(s)) ?? "";
  back(w, `swap:${out}:${added}`);
}

export async function clearAction(formData: FormData) {
  const w = weekOf(formData);
  clearWeek(db, w);
  revalidatePath("/semaine");
  back(w, "clear");
}

/** − / + sur les unités d'une recette : le multiplicateur change, les repas se redistribuent. */
export async function factorAction(formData: FormData) {
  const w = weekOf(formData);
  setFactor(db, w, String(formData.get("slug") ?? ""), Number(formData.get("factor")));
  revalidatePath("/semaine");
  redirect(`/semaine?w=${w}#recettes`);
}

/** Ajoute une recette à la semaine (bibliothèque, ou pour finir un paquet entamé) : les quantités se recalent. */
export async function addAction(formData: FormData) {
  const w = weekOf(formData);
  const slug = String(formData.get("slug") ?? "");
  addRecipe(db, w, slug);
  revalidatePath("/semaine");
  back(w, `add:${slug}`, formData.get("f"));
}

export async function removeAction(formData: FormData) {
  const w = weekOf(formData);
  const slug = String(formData.get("slug") ?? "");
  removeRecipe(db, w, slug);
  revalidatePath("/semaine");
  back(w, `remove:${slug}`, formData.get("f"));
}

/** Met le reste d'un paquet dans une recette déjà choisie (ou le retire : grams = 0). */
export async function extraAction(formData: FormData) {
  const w = weekOf(formData);
  const slug = String(formData.get("slug") ?? "");
  const grams = Number(formData.get("grams") ?? 0);
  setExtra(db, w, slug, String(formData.get("ingredientId") ?? ""), Number.isFinite(grams) ? grams : 0);
  revalidatePath("/semaine");
  back(w, grams > 0 ? `extra:${slug}:${Math.round(grams)}` : `unextra:${slug}`);
}

/** « Faire la liste de courses » depuis la semaine : la liste garde week_plan_id et les unités choisies. */
export async function weekListAction(formData: FormData) {
  const w = weekOf(formData);
  const view = weekView(db, w);
  if (!view.selection.length) back(w, "propose:");
  // Garniture dosée selon la part de chacun comprise (cookUnits).
  const id = startShoppingList(db, view.cook.slugs, { weekPlanId: view.planId, scales: view.cook.scales, extras: view.cook.extras });
  revalidatePath("/courses");
  revalidatePath("/semaine");
  redirect(`/courses/${id}`);
}
