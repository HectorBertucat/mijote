// La liste achète la quantité de la fiche, pas celle que le catalogue lit dans le texte de la
// ligne : « 3 x 400 g pulpe » lu 3 × 120 g et « 3 boîtes de haricots (400 g) » lu 400 g faisaient
// acheter le tiers de la pulpe d'un chili ×2. Et une ligne dont les paquets ne couvrent pas le
// besoin le dit (src/lib/shopping/build.ts lineQty, src/lib/shopping/rules.ts shortfall).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ResolveResponse, ResolvedProduct } from "@/lib/chronocatalog";
import { lineQty, planList, type Ing } from "@/lib/shopping/build";
import { judge, shortfall } from "@/lib/shopping/rules";

let n = 0;
const ing = (lineRaw: string, item: string, grams: number | null, units: number | null, foodId: string): Ing => ({
  id: `chili-i${++n}`, recipeId: "chili", position: n, lineRaw, item, grams, units, group: null, optional: false, pantry: false, side: false, foodId, yield: null,
});

const pulpe = (weightG: number): ResolvedProduct => ({
  id: `pulpe-${weightG}`, name: "Pulpe de tomates", slug: "pulpe", productUrl: "https://example.test/pulpe-P1", imageUrl: null, brandName: null,
  quantityLabel: `${weightG} g`, weightG, isFrozen: false, currentPrice: 1.5, currentPricePerKg: null, promoPriceEur: null, stockStatus: "HIGH_STOCK",
  source: "chronodrive", isFavorite: false,
});

/** Lit les lignes comme chronocatalog le fait (mal) : « N x … » ou « N boîtes … » → N pièces de 120 g. */
const sloppy = async (q: string): Promise<ResolveResponse> => {
  const s = q.toLowerCase();
  const g = Number(s.match(/^(\d+)\s*g\b/)?.[1] ?? NaN);
  const pc = Number(s.match(/^(\d+)\s+(?!g\b)/)?.[1] ?? NaN);
  const quantity = { value: g || pc || 0, unit: g ? "g" : "piece", grams: g || (pc ? pc * 120 : null), pieces: g ? null : pc || null, basis: "test" };
  const types = s.includes("pulpe")
    ? [{ id: "t", slug: "pulpe_tomates", name: "Pulpe de tomates", broadCategory: "epicerie", unit: "kg", products: [pulpe(420)] }]
    : [];
  return { query: q, source: "test", matchedTypes: types, quantity, purchase: undefined } as unknown as ResolveResponse;
};

test("lineQty : la fiche d'abord, la lecture du catalogue sans elle", () => {
  assert.deepEqual(lineQty({ grams: 1200, units: null }, { grams: 360, pieces: 3 }), { grams: 1200, pieces: null });
  assert.deepEqual(lineQty({ grams: 300, units: 2 }, { grams: 240, pieces: 2 }), { grams: 300, pieces: 2 });
  assert.deepEqual(lineQty({ grams: null, units: 4 }, { grams: 20, pieces: 4 }), { grams: 20, pieces: 4 });
  assert.deepEqual(lineQty({ grams: null, units: null }, { grams: 500, pieces: null }), { grams: 500, pieces: null });
});

test("chili ×2,05 : la pulpe s'achète au poids de la fiche (2 460 g), pas « 7 pièces »", async () => {
  const lines = [ing("3 x 400 g pulpe de tomates", "Pulpe de tomate (3 boîtes)", 1200, null, "pulpe_tomate")];
  const plan = await planList(lines, { resolveLine: sloppy, resolveTotal: sloppy, scaleOf: () => ({ factor: 2.05, extraG: 0 }) });
  const l = plan.lines[0];
  assert.equal(l.need.grams, 2460);
  assert.equal(l.need.pieces, null);
  assert.equal(l.needG, 2460);
  assert.equal(l.packs, 6, "6 × 420 g couvrent 2 460 g");
});

test("shortfall : des paquets qui ne couvrent pas le besoin donnent une alerte", () => {
  assert.equal(shortfall(pulpe(420), 2, 2460), "840 g pour 2460 g demandés");
  assert.equal(shortfall(pulpe(420), 6, 2460), null);
  assert.equal(shortfall(pulpe(420), 2, 900), null, "10 % de marge");
  const j = judge({ product: pulpe(420), packs: 2, aisle: "Épicerie", needG: 2460, offline: true });
  assert.ok(j.warnings.includes("840 g pour 2460 g demandés"));
  assert.notEqual(j.state, "ok");
});
