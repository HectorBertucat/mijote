import { test } from "node:test";
import assert from "node:assert/strict";
import { rescaleBatches, rescaleBatchStep, saidBatches, searCapacityG } from "@/lib/session/batches";
import { planSession, type PlannerRecipe } from "@/lib/session/planner";
import { load, RES } from "./helpers";

const scaled = (file: string, scale: number): PlannerRecipe => ({ ...load(file), scale });
const searOf = (r: PlannerRecipe) => r.steps.findIndex((s) => (s.phases ?? []).some((p) => p.batch));

test("ce que dit la fiche : nombre de fournées et charge", () => {
  assert.deepEqual(saidBatches("Poulet mariné (bol B) en trois fournées de 400 g : 3 min sans toucher"), { n: 3, g: 400 });
  assert.deepEqual(saidBatches("Saisie en 2 fournées de 500 g maximum"), { n: 2, g: 500 });
  assert.deepEqual(saidBatches("Poulet (bol B) en deux fournées : 3 min"), { n: 2, g: null });
  assert.deepEqual(saidBatches("Saisis le poulet."), { n: null, g: null });
});

test("charge d'une fournée : celle de la poêle, sinon d'après le fond du récipient", () => {
  assert.equal(searCapacityG({ kind: "pan", maxBatchG: 500, dimsJson: { diameterCm: 28 } }), 500);
  // Cocotte ovale 35 × 26 : un fond d'environ 30 × 21 cm.
  const ov = searCapacityG({ kind: "pot", maxBatchG: null, dimsJson: { diameterCm: 26, lengthCm: 35 } })!;
  assert.ok(ov >= 550 && ov <= 750, `${ov}`);
  assert.equal(searCapacityG({ kind: "dish", maxBatchG: null, dimsJson: { cm: "24x18" } }), null);
  assert.equal(searCapacityG(undefined), null);
});

test("butter chicken ×3 : 3,6 kg de poulet, neuf fournées de 400 g et non trois, et la durée suit", () => {
  const r = scaled("butter-chicken-express.json", 3);
  const si = searOf(r);
  const s = r.steps[si];
  const out = rescaleBatchStep(r, s, 500)!;
  assert.ok(out, "l'étape est récrite");
  assert.equal(out.from, 3);
  assert.ok(out.to >= 9 && out.to <= 10, `${out.to} fournées`);
  assert.ok(out.per <= 400, "la charge de la fiche (400 g) n'est pas dépassée");
  assert.match(out.step.text, new RegExp(`en (neuf|dix) fournées de ≈ ${out.per} g`));
  const phases = out.step.phases!;
  assert.equal(Math.max(...phases.map((p) => p.batch ?? 0)), out.to);
  // Chaque fournée a sa pose et son retournement ; la dernière garde le déglaçage de la fiche.
  for (let k = 1; k <= out.to; k++) assert.ok(phases.filter((p) => p.batch === k).length >= 2, `fournée ${k}`);
  assert.match(phases.filter((p) => p.batch === out.to).at(-1)!.text, /déglace/);
  assert.equal(phases.filter((p) => /déglace/.test(p.text)).length, 1, "le déglaçage une seule fois");
  assert.ok(!phases.some((p) => /tiers/.test(p.text)), "plus de « tiers » quand il y a neuf fournées");
  assert.match(phases.find((p) => p.batch === 2)!.text, /fournée 2 sur/);
  const sum = phases.reduce((x, p) => x + p.min, 0);
  assert.ok(Math.abs(out.step.durationMin! - sum) < 0.01, "la durée est la somme des sous-étapes");
  assert.ok(out.step.durationMin! > (s.durationMin ?? 0) * 2.4, `${s.durationMin} → ${out.step.durationMin} min`);
  assert.equal(out.step.activeMin, out.step.durationMin, "une saisie est tout aux mains");
});

test("à la quantité de la fiche, rien ne change ; plus petit, moins de fournées", () => {
  const r = scaled("butter-chicken-express.json", 1);
  assert.equal(rescaleBatchStep(r, r.steps[searOf(r)], 500), null);
  const half = scaled("butter-chicken-express.json", 0.5);
  const out = rescaleBatchStep(half, half.steps[searOf(half)], 500)!;
  assert.ok(out.to < out.from);
  assert.match(out.step.phases!.filter((p) => p.batch === out.to).at(-1)!.text, /déglace/);
});

test("la crème versée après la saisie ne compte pas dans les fournées", () => {
  const r = scaled("poulet-cremeux-ail-parmesan.json", 1);
  assert.equal(rescaleBatchStep(r, r.steps[searOf(r)], 500), null, "deux fournées de 500 g à la quantité de la fiche");
});

test("viande hors bol (« 500 g de cubes ») : la seule viande de la fiche", () => {
  const r = scaled("porc-caramel.json", 3);
  const out = rescaleBatchStep(r, r.steps[searOf(r)], 500)!;
  assert.ok(out && out.to >= 6, `${out?.to}`);
});

test("une saisie sans sous-étapes numérotées gagne une sous-étape « fournées suivantes »", () => {
  const r: PlannerRecipe = {
    slug: "t",
    name: "T",
    scale: 4,
    ingredients: [{ id: "a", item: "Bœuf haché", grams: 400, units: null, group: "A", foodId: "boeuf_hache" }],
    steps: [{ kind: "sear", text: "Bœuf (bol A) : laisse croûter, casse en morceaux.", durationMin: 8, activeMin: 8, equipmentId: "poele-28", bowls: ["A"], phases: [{ text: "Bœuf (bol A), ne touche pas", min: 4 }, { text: "Casse en morceaux, réserve", min: 4 }] }],
  };
  const out = rescaleBatchStep(r, r.steps[0], 500)!;
  assert.equal(out.to, 4);
  assert.equal(out.step.phases!.length, 3);
  assert.match(out.step.phases![2].text, /Fournées suivantes : trois de plus, ≈ 400 g/);
  assert.ok(out.step.durationMin! >= 8 + 3 * 4);
  assert.match(out.step.text, /en quatre fournées de ≈ 400 g/);
  // Une poêle qui chauffe (moins de 5 min) n'est pas une saisie.
  const pre = { ...r.steps[0], durationMin: 3, phases: null };
  assert.equal(rescaleBatchStep(r, pre, 500), null);
});

test("le plan d'une grosse session annonce les vraies fournées et le temps qui va avec", () => {
  const one = planSession([scaled("butter-chicken-express.json", 1)], RES, { mode: "solo" });
  const three = planSession([scaled("butter-chicken-express.json", 3)], RES, { mode: "solo" });
  const sear = three.steps.find((s) => s.equipmentId?.startsWith("poele") && (s.batches ?? 0) > 1)!;
  assert.ok(sear.batches! >= 9, `${sear.batches} fournées`);
  assert.equal(Math.max(...sear.phases!.map((p) => p.batch ?? 0)), sear.batches);
  assert.ok(three.totalMin > one.totalMin + 25, `${one.totalMin} → ${three.totalMin} min`);
  assert.ok(three.decisions?.some((d) => /fournées de ≈ \d+ g au lieu des 3 de la fiche/.test(d)), three.decisions?.join(" | "));
  assert.ok(!three.warnings.some((w) => /prévois \d+ fournées/.test(w)));
});

test("rescaleBatches ne touche pas aux recettes qui tiennent", () => {
  const r = scaled("dahl-pois-casses-poulet.json", 1);
  const { recipes, changes } = rescaleBatches([r], RES.equipment);
  assert.equal(recipes[0], r);
  assert.equal(changes.length, 0);
});
