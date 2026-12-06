// Fournées à la quantité réelle (pur, tests/session-fournees.test.ts).
//
// Une fiche décrit ses fournées pour sa quantité (« poulet en trois fournées de 400 g ») ; multipliée
// par 3, elle cuit 3,6 kg et il faut neuf fournées, pas trois. Avant de planifier, chaque étape qui
// saisit en fournées (sous-étapes numérotées `batch`, ou une saisie trop lourde pour son récipient)
// est récrite pour la quantité de la session :
// - charge d'une fournée : celle de la fiche (ce qu'elle met par fournée, marinade comprise : à sa
//   quantité, son compte fait foi) ; une fiche sans fournées écrites prend la charge du récipient
//   (`maxBatchG` de la poêle, sinon d'après le fond : environ 1,3 g par cm², bord ôté) ;
// - nombre : grammes saisis ÷ charge, arrondi au-dessus ; les grammes saisis sont ceux des bols que
//   citent les sous-étapes des fournées (la crème versée après ne se saisit pas) ;
// - sous-étapes : la première fournée et la dernière (qui porte souvent la suite : déglacer) gardent
//   leur texte, celles du milieu se répètent ; « un tiers du poulet », « le reste » deviennent la
//   charge de la fournée ; la durée et le temps actif suivent les sous-étapes ajoutées ou ôtées ;
// - sans sous-étapes numérotées : une sous-étape « fournées suivantes » porte le temps en plus
//   (le temps d'une fournée d'après la fiche, entre 4 et 8 min).
import { gramsOfIngredient } from "./capacity";
import { isMeat, parseGesture } from "./gestures";
import type { PlannerEquipment, PlannerRecipe, PlannerStep, StepPhase } from "./planner";

/** Grammes par cm² de fond pour une saisie en une couche, sans entasser. */
export const SEAR_G_PER_CM2 = 1.3;
/** Temps d'une fournée quand la fiche ne le détaille pas (min). */
const BATCH_MIN: [number, number] = [4, 8];

const WORD_N: Record<string, number> = { une: 1, un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
const N_WORD = ["zéro", "une", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix"];
const nWord = (n: number) => N_WORD[n] ?? String(n);
const round = (x: number) => Math.round(x * 100) / 100;
const step25 = (g: number) => Math.max(25, Math.round(g / 25) * 25);

/** Charge d'une fournée dans ce récipient : notée, sinon d'après le fond (bord ôté). */
export function searCapacityG(e: Pick<PlannerEquipment, "maxBatchG" | "dimsJson" | "kind"> | undefined): number | null {
  if (!e) return null;
  if (e.maxBatchG) return e.maxBatchG;
  if (e.kind !== "pot" && e.kind !== "pan") return null;
  const d = e.dimsJson ?? {};
  const w = typeof d.diameterCm === "number" ? d.diameterCm : typeof d.baseCm === "number" ? d.baseCm : null;
  if (w == null) return null;
  const l = typeof d.lengthCm === "number" ? d.lengthCm : w;
  // Un fond rond ou ovale ; le bord arrondi d'une cocotte ou d'une poêle ne saisit pas (environ 2,5 cm).
  const area = (Math.PI / 4) * Math.max(0, w - 5) * Math.max(0, l - 5);
  return area > 0 ? Math.round((area * SEAR_G_PER_CM2) / 50) * 50 : null;
}

/** Ce que dit le texte : « en trois fournées de 400 g » → { n: 3, g: 400 }. */
export function saidBatches(text: string): { n: number | null; g: number | null } {
  const m = text.match(/\ben\s+(\d+|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+fournées?(?:\s+de\s+(\d+)\s*g)?/i);
  if (!m) return { n: null, g: null };
  return { n: /^\d+$/.test(m[1]) ? Number(m[1]) : (WORD_N[m[1].toLowerCase()] ?? null), g: m[2] ? Number(m[2]) : null };
}

const bowlsIn = (text: string) => [...text.matchAll(/\bbols?\s+([A-Z])\b/g)].map((m) => m[1]);

/** Grammes saisis : les bols cités par les fournées, sinon ceux de l'étape que ne cite aucune autre sous-étape. */
function searedGrams(r: PlannerRecipe, s: PlannerStep): number {
  const phases = s.phases ?? [];
  const inBatches = new Set(phases.filter((p) => p.batch).flatMap((p) => bowlsIn(p.text)));
  let bowls = (s.bowls ?? []).filter((b) => inBatches.has(b));
  if (!bowls.length) {
    const elsewhere = new Set(phases.filter((p) => !p.batch).flatMap((p) => bowlsIn(p.text)));
    bowls = (s.bowls ?? []).filter((b) => !elsewhere.has(b));
    if (!bowls.length) bowls = s.bowls ?? [];
  }
  const scale = r.scale ?? 1;
  if (bowls.length) return r.ingredients.filter((i) => i.group && bowls.includes(i.group)).reduce((x, i) => x + gramsOfIngredient(i, scale), 0);
  // Hors bol (« tamponne le porc ») : la viande hors bol que nomme l'étape.
  const text = `${s.text} ${phases.map((p) => p.text).join(" ")}`.toLowerCase();
  const meat = r.ingredients.filter((i) => !i.group && !i.pantry && isMeat(i.foodId ?? null, i.item));
  const named = meat.filter((i) => parseGesture(i.item).base.toLowerCase().split(/[^\p{L}]+/u).some((w) => w.length >= 4 && text.includes(w)));
  // Rien de nommé (« 500 g de cubes ») : la seule viande hors bol de la fiche.
  return (named.length ? named : meat.length === 1 ? meat : []).reduce((x, i) => x + gramsOfIngredient(i, scale), 0);
}

/** Le texte d'une sous-étape répétée : la fraction (« un tiers du », « le reste du ») devient la charge. */
function batchText(text: string, g: number): string {
  const load = `≈ ${g} g`;
  return text
    .replace(/\b(?:un|le|deuxième|troisième|dernier)\s+tiers\b/i, load)
    .replace(/\b(?:la\s+)?moitié\b/i, load)
    .replace(/\ble\s+reste\b/i, load)
    .replace(/(?<![≈\d]\s?)\b\d{3,4}\s*g\b/, load);
}

export interface BatchRewrite {
  stepIndex: number;
  from: number;
  to: number;
  gramsPerBatch: number;
  addedMin: number;
}

/**
 * L'étape récrite pour `n` fournées. `null` : rien à changer (une seule fournée, ou le compte de la
 * fiche tient déjà).
 */
export function rescaleBatchStep(r: PlannerRecipe, s: PlannerStep, cap: number | null): { step: PlannerStep; from: number; to: number; per: number; added: number } | null {
  if (s.kind === "prep" || s.kind === "cool" || !cap) return null;
  const phases = s.phases ?? [];
  const numbered = Math.max(0, ...phases.map((p) => p.batch ?? 0));
  const said = saidBatches(s.text);
  // Sans fournées numérotées : une vraie saisie (pas la poêle qui chauffe ni le déglaçage).
  if (!numbered && (s.kind !== "sear" || (s.durationMin ?? 0) < 5)) return null;
  const grams = searedGrams(r, s);
  if (!(grams > 0)) return null;
  const from = numbered || said.n || 1;
  // La charge de la fiche (marinade comprise) fait foi : à sa quantité, son compte est le bon.
  const scale = r.scale ?? 1;
  const ficheLoad = numbered || said.n ? grams / scale / from : cap;
  const load = numbered || said.n ? ficheLoad : cap;
  const n = Math.max(1, Math.ceil(grams / load - 0.05));
  if (n === from) return null;
  // Moins de fournées que la fiche (petite quantité) : seulement si les sous-étapes le permettent.
  if (n < from && !numbered) return null;
  // La charge dite comme la fiche la dit (la viande seule quand elle écrit « de 400 g »).
  const per = step25(said.g ? (said.g * grams) / n / ficheLoad : grams / n);
  const dur = s.durationMin ?? 0;
  const act = s.activeMin ?? dur;
  let next: StepPhase[];
  let added: number;
  if (numbered) {
    const of = (k: number) => phases.filter((p) => p.batch === k);
    const first = phases.findIndex((p) => p.batch);
    const lastIdx = phases.length - 1 - [...phases].reverse().findIndex((p) => p.batch);
    const before = phases.slice(0, first);
    const after = phases.slice(lastIdx + 1);
    const tail = of(numbered);
    const middle = numbered >= 3 ? of(2) : of(1);
    const batchesOut: StepPhase[][] = [];
    for (let k = 1; k <= n; k++) {
      const tpl = k === n ? tail : k < numbered && k < n ? of(k) : middle;
      batchesOut.push(tpl.map((p, i) => ({ ...p, batch: k, text: i === 0 && n > 1 ? `${batchText(p.text, per)} (fournée ${k} sur ${n})` : batchText(p.text, per) })));
    }
    next = [...before, ...batchesOut.flat(), ...after];
    added = round(next.reduce((x, p) => x + p.min, 0) - phases.reduce((x, p) => x + p.min, 0));
  } else {
    const one = Math.min(BATCH_MIN[1], Math.max(BATCH_MIN[0], (dur - (phases.length ? 0 : 3)) / from));
    added = round((n - from) * one);
    const extra: StepPhase = { text: `Fournées suivantes : ${nWord(n - from)} de plus, ≈ ${per} g chacune, même geste`, min: added };
    if (phases.length) {
      const at = phases.map((p) => /saisi|ne touche|retourne|colore|dor|fournée|croût|casse|réserve/i.test(p.text)).lastIndexOf(true);
      next = at >= 0 ? [...phases.slice(0, at + 1), extra, ...phases.slice(at + 1)] : [...phases, extra];
    } else next = [];
  }
  const sentence = `en ${nWord(n)} fournée${n > 1 ? "s" : ""} de ≈ ${per} g`;
  const text = said.n != null ? s.text.replace(/\ben\s+(\d+|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+fournées?(?:\s+de\s+\d+\s*g)?(?:\s+maximum)?/i, sentence) : `${s.text} Saisis ${sentence} : ${Math.round(grams)} g ne tiennent pas d'un coup.`;
  const step: PlannerStep = {
    ...s,
    text,
    durationMin: round(dur + added),
    activeMin: round(Math.min(dur + added, act + added)),
    ...(next.length ? { phases: next } : {}),
  };
  return { step, from, to: n, per, added };
}

/** Les recettes, leurs fournées remises à la quantité de la session ; et ce qui a changé. */
export function rescaleBatches(input: PlannerRecipe[], equipment: PlannerEquipment[]): { recipes: PlannerRecipe[]; changes: (BatchRewrite & { slug: string })[] } {
  const eq = new Map(equipment.map((e) => [e.id, e]));
  const changes: (BatchRewrite & { slug: string })[] = [];
  const recipes = input.map((r) => {
    let touched = false;
    const steps = r.steps.map((s, si) => {
      const out = rescaleBatchStep(r, s, searCapacityG(s.equipmentId ? eq.get(s.equipmentId) : undefined));
      if (!out) return s;
      touched = true;
      changes.push({ slug: r.slug, stepIndex: si, from: out.from, to: out.to, gramsPerBatch: out.per, addedMin: out.added });
      return out.step;
    });
    return touched ? { ...r, steps } : r;
  });
  return { recipes, changes };
}
