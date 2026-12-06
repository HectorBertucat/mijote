import { test } from "node:test";
import assert from "node:assert/strict";
import { ComponentDecl, composePlate, meatOf, pickRound, planRound, roundSpans, type ComponentRecipe, type StockLike } from "@/lib/components/core";
import fs from "fs";
import { eq } from "drizzle-orm";
import { openDb } from "@/lib/db/open";
import { componentStocks, cookEvents, cookSessions, foodLog } from "@/lib/db/schema";
import { upsertRecipe } from "@/lib/recipes/store";
import { componentLibrary, eatPlate, listStocks, nextRound, recentPlates, suggestPlate, undoPlate } from "@/lib/components/store";
import { ensureEstimates, sessionReserves } from "@/lib/reserve/store";
import { seedTest } from "./helpers";

// Macros par gramme cuit, valeurs rondes.
const poulet: StockLike = { id: "p", role: "proteine", label: "Poulet rôti", leftG: 1500, kcalG: 1.6, proteinG: 0.3 };
const riz: StockLike = { id: "r", role: "feculent", label: "Riz", leftG: 2000, kcalG: 1.3, proteinG: 0.027 };
const legumes: StockLike = { id: "l", role: "legume", label: "Légumes rôtis", leftG: 1200, kcalG: 0.6, proteinG: 0.015 };
const tikka: StockLike = { id: "s", role: "sauce", label: "Sauce tikka", leftG: 900, kcalG: 1.2, proteinG: 0.02, portionG: 100 };
const alex = { kcal: 730, kcalMax: 760, protein: 60, proteinMin: 52 };

test("déclaration d'un composant : rôle et rendement", () => {
  assert.equal(ComponentDecl.safeParse({ role: "proteine", cookedYield: 0.75 }).success, true);
  assert.equal(ComponentDecl.safeParse({ role: "dessert", cookedYield: 1 }).success, false);
  assert.deepEqual(ComponentDecl.parse({ role: "sauce", cookedYield: 0.9 }).pairs, []);
});

test("une assiette complète tient le repère : la protéine vise les protéines, le féculent les kcal", () => {
  const p = composePlate({ proteine: poulet, feculent: riz, legume: legumes, sauce: tikka }, alex);
  const g = Object.fromEntries(p.parts.map((x) => [x.role, x.g]));
  assert.equal(g.legume, 150);
  assert.equal(g.sauce, 100, "la portion de la sauce");
  // Repère 52-68 : on vise 56 g (le bas plus un quart de l'écart) ; (56 − 2,25 − 1,2) / 0,3 ≈ 175 g de poulet.
  assert.equal(g.proteine, 175);
  assert.ok(g.feculent > 100 && g.feculent <= 320, `${g.feculent} g de riz`);
  assert.ok(p.kcal! >= 700 && p.kcal! <= 760, `${p.kcal} kcal`);
  assert.ok(p.protein! >= 52, `${p.protein} g`);
  assert.equal(p.fit, "ok");
  assert.ok(p.parts.every((x) => x.g % 5 === 0), "arrondi à 5 g");
});

test("sans féculent, l'assiette est courte ; ce qui reste borne les grammes", () => {
  const p = composePlate({ proteine: poulet, legume: legumes }, alex);
  assert.equal(p.fit, "court");
  const peu = composePlate({ proteine: { ...poulet, leftG: 90 }, feculent: riz }, alex);
  assert.equal(peu.parts.find((x) => x.role === "proteine")!.g, 90);
});

test("une sauce riche fait baisser le féculent, jamais la protéine sous le bas du repère", () => {
  const creme: StockLike = { id: "c", role: "sauce", label: "Crème moutarde", leftG: 900, kcalG: 2.6, proteinG: 0.02, portionG: 120 };
  const saucisses: StockLike = { id: "x", role: "proteine", label: "Saucisses", leftG: 2000, kcalG: 2.9, proteinG: 0.16 };
  const p = composePlate({ proteine: saucisses, feculent: riz, sauce: creme }, alex);
  const prot = p.parts.find((x) => x.role === "proteine")!;
  assert.ok(prot.protein! + 2.4 >= 52 - 1 || prot.g >= 80);
  assert.equal(p.parts.find((x) => x.role === "feculent")!.g, 0, "plus de place pour le riz");
  assert.equal(p.fit, "riche");
});

const lib: ComponentRecipe[] = [
  { slug: "poulet", name: "Poulet rôti", role: "proteine", rawG: 2000, cookedG: 1500, kcalG: 1.6, proteinG: 0.3, portionG: null, fridgeDays: 4, freezerOk: true, pairs: ["curry", "tomate"] },
  { slug: "porc", name: "Porc braisé", role: "proteine", rawG: 2000, cookedG: 1400, kcalG: 2.2, proteinG: 0.27, portionG: null, fridgeDays: 4, freezerOk: true, pairs: ["asiatique"], status: "liked" },
  { slug: "boeuf", name: "Haché épicé", role: "proteine", rawG: 1500, cookedG: 1100, kcalG: 2.4, proteinG: 0.25, portionG: null, fridgeDays: 3, freezerOk: true, pairs: ["tomate"] },
  { slug: "riz", name: "Riz", role: "feculent", rawG: 500, cookedG: 1250, kcalG: 1.3, proteinG: 0.027, portionG: null, fridgeDays: 4, freezerOk: true, pairs: [] },
  { slug: "pdt", name: "Pommes de terre rôties", role: "feculent", rawG: 1500, cookedG: 1200, kcalG: 1.2, proteinG: 0.02, portionG: null, fridgeDays: 3, freezerOk: false, pairs: [] },
  { slug: "legumes", name: "Légumes rôtis", role: "legume", rawG: 1500, cookedG: 1100, kcalG: 0.6, proteinG: 0.015, portionG: 150, fridgeDays: 4, freezerOk: false, pairs: [] },
  { slug: "tikka", name: "Sauce tikka", role: "sauce", rawG: 1200, cookedG: 1000, kcalG: 1.2, proteinG: 0.02, portionG: 100, fridgeDays: 5, freezerOk: true, pairs: ["curry"] },
  { slug: "teriyaki", name: "Sauce teriyaki", role: "sauce", rawG: 600, cookedG: 500, kcalG: 1.5, proteinG: 0.03, portionG: 50, fridgeDays: 7, freezerOk: true, pairs: ["asiatique"] },
];

test("une tournée : assez pour les repas de chacun, marge comprise, partagé entre les composants d'un rôle", () => {
  const chosen = lib.filter((c) => ["poulet", "porc", "riz", "legumes", "tikka", "teriyaki"].includes(c.slug));
  const round = planRound(chosen, [{ personId: "alex", meals: 6, target: alex }, { personId: "sam", meals: 6, target: { kcal: 580, kcalMax: 620, protein: 45, proteinMin: 40 } }], 3);
  const by = Object.fromEntries(round.items.map((i) => [i.slug, i]));
  assert.ok(by.poulet && by.porc && by.riz && by.legumes && by.tikka && by.teriyaki);
  // 12 repas × 150 g de légumes × 1,1 ≈ 1,98 kg.
  assert.ok(Math.abs(by.legumes.cookedG - 1980) < 120, `${by.legumes.cookedG} g`);
  assert.ok(Math.abs(by.poulet.cookedG - by.porc.cookedG) / by.poulet.cookedG < 0.1, "parts égales entre les deux protéines");
  assert.ok(round.items.every((i) => Math.abs(i.scale * 20 - Math.round(i.scale * 20)) < 1e-9), "multiplicateur au 0,05 près");
  assert.equal(round.plates.length, 2);
  assert.deepEqual(round.tooLong, []);
  assert.deepEqual(planRound([lib[2]], [{ personId: "alex", meals: 8, target: alex }], 4).tooLong.map((x) => x.slug), ["boeuf"]);
});

test("choisir une tournée : pas ce qu'on vient de manger, les aimées d'abord, une sauce qui va avec, un seul braisé le week-end", () => {
  const first = pickRound(lib, { proteine: 1, feculent: 1, legume: 1, sauce: 1 });
  assert.equal(first.find((c) => c.role === "proteine")!.slug, "porc", "aimée");
  assert.equal(first.find((c) => c.role === "sauce")!.slug, "teriyaki", "va avec le porc (asiatique)");
  const next = pickRound(lib, { proteine: 1, feculent: 1, legume: 1, sauce: 1 }, first.map((c) => c.slug));
  assert.notEqual(next.find((c) => c.role === "proteine")!.slug, "porc");
  assert.equal(next.find((c) => c.role === "sauce")!.slug, "tikka");
  // Un braisé long : seulement si la tournée le permet, et un seul.
  const long = lib.map((c) => (c.role === "proteine" ? { ...c, totalMin: 120, activeMin: 15 } : { ...c, totalMin: 30, activeMin: 10 }));
  assert.equal(pickRound(long, { proteine: 2, feculent: 1, legume: 1, sauce: 1 }).filter((c) => c.role === "proteine").length, 0);
  assert.equal(pickRound(long, { proteine: 2, feculent: 1, legume: 1, sauce: 1 }, [], { allowLong: true }).filter((c) => c.role === "proteine").length, 1);
});

test("tournées de la semaine : du jour de chacune à la suivante", () => {
  assert.deepEqual(roundSpans([6, 2]), [
    { day: 2, days: 4 },
    { day: 6, days: 3 },
  ]);
  assert.deepEqual(roundSpans([6]), [{ day: 6, days: 7 }]);
  assert.deepEqual(roundSpans([]), []);
});

// ─── En base : session, stocks, assiettes ───

function setupDb() {
  const { db } = openDb(":memory:");
  seedTest(db);
  const dir = "src/seed/composants";
  for (const f of fs.readdirSync(dir)) upsertRecipe(db, JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8")));
  upsertRecipe(db, JSON.parse(fs.readFileSync("src/seed/recipes/poulet-teriyaki-riz.json", "utf8")));
  const slugs = ["composant-cuisses-poulet", "composant-riz", "composant-haricots-verts", "composant-sauce-tikka", "poulet-teriyaki-riz"];
  const plan = { version: 1, recipes: slugs.map((slug, i) => ({ slug, name: slug, color: `var(--c-recipe-${i + 1})`, scale: slug === "composant-riz" ? 1.5 : 1 })), steps: [] };
  db.insert(cookSessions).values({ id: "S", planJson: plan, status: "done", startedAt: "2026-11-01T14:00:00Z", endedAt: "2026-11-01T16:00:00Z" }).run();
  db.insert(cookEvents).values({ id: "e1", sessionId: "S", at: "2026-11-01T15:00:00Z", kind: "step_done", ref: "s1" }).run();
  return db;
}
const NOW = new Date("2026-11-01T18:00:00Z");

test("les fiches-composants de la bibliothèque : rôle, rendement, macros par gramme cuit, durées", () => {
  const db = setupDb();
  const lib = componentLibrary(db);
  assert.equal(new Set(lib.map((c) => c.role)).size, 4, "les quatre rôles");
  const riz = lib.find((c) => c.slug === "composant-riz")!;
  assert.equal(riz.cookedG, 1500);
  assert.ok(riz.kcalG! > 1.2 && riz.kcalG! < 1.6, `${riz.kcalG} kcal/g`);
  const poulet = lib.find((c) => c.slug === "composant-cuisses-poulet")!;
  assert.ok(poulet.proteinG! > 0.18 && poulet.proteinG! < 0.3, `${poulet.proteinG}`);
  assert.ok(lib.every((c) => (c.totalMin ?? 0) > 0 || c.role === "sauce"));
});

test("une session finie : ses composants vont au frigo (pas en réserve), le plat complet en réserve", () => {
  const db = setupDb();
  ensureEstimates(db, NOW);
  const stocks = listStocks(db, NOW);
  assert.deepEqual(stocks.map((s) => s.slug).sort(), ["composant-cuisses-poulet", "composant-haricots-verts", "composant-riz", "composant-sauce-tikka"]);
  assert.equal(stocks.find((s) => s.slug === "composant-riz")!.leftG, 2250, "×1,5");
  assert.ok(stocks.every((s) => s.estimated && s.daysLeft >= 3));
  // Une seule fois.
  ensureEstimates(db, NOW);
  assert.equal(db.select().from(componentStocks).all().length, 4);
  // La pesée de fin de session ne montre que le plat complet.
  assert.deepEqual(sessionReserves(db, "S", NOW)!.models.map((m) => m.slug), ["poulet-teriyaki-riz"]);
});

test("composer et manger une assiette, puis l'annuler", () => {
  const db = setupDb();
  ensureEstimates(db, NOW);
  const stocks = listStocks(db, NOW);
  const plate = suggestPlate(db, "alex", stocks.map((s) => s.id), NOW);
  assert.equal(plate.parts.length, 4);
  assert.ok(plate.kcal! > 400);
  const before = Object.fromEntries(stocks.map((s) => [s.id, s.leftG]));
  const r = eatPlate(db, "alex", plate.parts.map((p) => ({ stockId: p.stockId, g: p.g })), { date: "2026-11-01", meal: "dinner" }, NOW);
  assert.equal(r.kcal, plate.kcal);
  const after = listStocks(db, NOW);
  for (const p of plate.parts) assert.equal(after.find((s) => s.id === p.stockId)!.leftG, before[p.stockId] - p.g);
  const log = db.select().from(foodLog).where(eq(foodLog.personId, "alex")).all();
  assert.equal(log.length, 1);
  assert.match(log[0].label, /^Assiette : /);
  assert.equal(recentPlates(db, "alex", NOW).length, 1);
  undoPlate(db, r.plateId);
  assert.equal(db.select().from(foodLog).all().length, 0);
  assert.deepEqual(Object.fromEntries(listStocks(db, NOW).map((s) => [s.id, s.leftG])), before);
  assert.throws(() => eatPlate(db, "alex", [{ stockId: "nope", g: 100 }], {}, NOW), /plus au frigo/);
});

test("la prochaine tournée : des composants de chaque rôle, autres que ceux de la dernière tournée", () => {
  const db = setupDb();
  ensureEstimates(db, NOW);
  const n = nextRound(db, {}, NOW)!;
  const roles = new Set(n.round.items.map((i) => i.role));
  assert.equal(roles.size, 4);
  const cooked = new Set(listStocks(db, NOW).map((s) => s.slug));
  assert.ok(n.round.items.filter((i) => i.role === "proteine").every((i) => !cooked.has(i.slug)), "on varie les protéines");
  assert.ok(n.days >= 3 && n.days <= 4);
});

test("deux protéines d'une tournée : deux viandes différentes ; « Autre » écarte un composant", () => {
  const withFood = lib.map((c) => ({ ...c, food: c.slug === "poulet" ? "haut_cuisse_poulet" : c.slug === "porc" ? "saute_porc" : c.slug === "boeuf" ? "boeuf_hache_15" : null }));
  for (const seed of [1, 2, 3, 20261206]) {
    const p = pickRound(withFood, { proteine: 2, feculent: 1, legume: 1, sauce: 2 }, [], { seed }).filter((c) => c.role === "proteine");
    assert.equal(p.length, 2);
    assert.notEqual(meatOf(p[0]), meatOf(p[1]), `graine ${seed}`);
  }
  const two = [...withFood, { ...withFood[2], slug: "boulettes", name: "Boulettes", food: "boeuf_hache_15" }];
  const p = pickRound(two, { proteine: 2, feculent: 1, legume: 1, sauce: 1 }, ["poulet", "porc"], { seed: 5 }).filter((c) => c.role === "proteine");
  assert.ok(p.length === 2 && meatOf(p[0]) !== meatOf(p[1]), "jamais deux bœufs, même si le poulet et le porc viennent d'être mangés");
  const ex = pickRound(withFood, { proteine: 2, feculent: 1, legume: 1, sauce: 1 }, [], { exclude: ["poulet"] });
  assert.ok(!ex.some((c) => c.slug === "poulet"));
  assert.equal(meatOf({ food: "paleron_boeuf", slug: "x" }), "boeuf");
  assert.equal(meatOf({ food: "saucisse_toulouse", slug: "x" }), "porc");
});
