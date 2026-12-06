import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { baseUnitsOf, mergePacks, packView, PackInput } from "@/lib/packs/core";
import { readPacks } from "@/lib/packs/store";

const lib = [
  { slug: "chili", name: "Chili", servingsUnits: 50, kcalUnit: 150, proteinUnit: 12 },
  { slug: "curry", name: "Curry", servingsUnits: 45, kcalUnit: 160, proteinUnit: 12 },
];

test("un pack réunit au moins deux recettes différentes", () => {
  assert.equal(PackInput.safeParse({ slug: "a", name: "A", recipes: [{ slug: "chili" }] }).success, false);
  assert.equal(PackInput.safeParse({ slug: "a", name: "A", recipes: [{ slug: "chili" }, { slug: "chili" }] }).success, false);
  const ok = PackInput.parse({ slug: "a", name: "A", recipes: [{ slug: "chili" }, { slug: "curry", factor: 1.2 }] });
  assert.equal(ok.recipes[0].factor, 1, "multiplicateur 1 par défaut");
});

test("portions d'un pack à la part de base du foyer", () => {
  const p = PackInput.parse({ slug: "p", name: "P", portions: 19, recipes: [{ slug: "chili" }, { slug: "curry", factor: 1 }] });
  const v = packView(p, lib, 5);
  assert.equal(v.units, 95);
  assert.equal(v.portions, 19);
  assert.deepEqual(v.items.map((i) => i.portions), [10, 9]);
  assert.deepEqual(v.missing, []);
  // Une recette absente : le pack le dit (et ne se prend pas).
  const m = packView(PackInput.parse({ slug: "m", name: "M", recipes: [{ slug: "chili" }, { slug: "tajine" }] }), lib, 5);
  assert.deepEqual(m.missing, ["tajine"]);
  assert.equal(baseUnitsOf([{ portionUnits: 5 }, { portionUnits: 4 }]), 4.5);
  assert.equal(baseUnitsOf([]), 0);
});

test("lecture : le dossier de l'instance gagne sur un même slug, un fichier invalide est signalé", () => {
  const { packs, errors } = mergePacks([
    [{ file: "a.json", raw: { slug: "a", name: "Instance", recipes: [{ slug: "chili" }, { slug: "curry" }] } }],
    [
      { file: "a.json", raw: { slug: "a", name: "Base", recipes: [{ slug: "chili" }, { slug: "curry" }] } },
      { file: "b.json", raw: { slug: "b", name: "B", recipes: [{ slug: "chili" }] } },
    ],
  ]);
  assert.deepEqual(packs.map((p) => p.name), ["Instance"]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^b\.json/);
});

test("les packs se lisent dans packs/ de chaque dossier de recettes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "packs-"));
  fs.mkdirSync(path.join(dir, "packs"));
  fs.writeFileSync(path.join(dir, "packs", "duo.json"), JSON.stringify({ slug: "duo", name: "Duo", recipes: [{ slug: "chili" }, { slug: "curry" }] }));
  fs.writeFileSync(path.join(dir, "packs", "._duo.json"), "x");
  const { packs, errors } = readPacks([dir, path.join(dir, "absent")]);
  assert.deepEqual(packs.map((p) => p.slug), ["duo"]);
  assert.deepEqual(errors, []);
});
