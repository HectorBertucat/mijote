// Figures en 3D et variantes : chaque cran de chaque exercice a une figure valable, un tempo qui dit ce que dit
// son nom, et des poses 3D continues, posées au sol, aux segments de longueur fixe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { figure3d, SAMPLES3 } from "@/lib/app-api/figures3d";
import { stepEfforts } from "@/lib/training/effort";
import { LIBRARY } from "@/lib/training/library";
import { startLive, act } from "@/lib/training/live";
import { cycleDuration } from "@/lib/training/motion";
import { checkMotion } from "@/lib/training/motion-check";
import { poseBetween, isSupine } from "@/lib/training/pose3d";
import { KB_TEMPLATE } from "@/lib/training/program";
import { dist3 } from "@/lib/training/quat";
import { solve } from "@/lib/training/skeleton";
import { BONES3, K3 } from "@/lib/training/rig3d";
import { figureLevel, figureOf, guideMotion, libraryFigure, VARIANTS } from "@/lib/training/variants";

const every = Object.entries(LIBRARY).flatMap(([ex, e]) => e.ladder.map((name, level) => ({ ex, level, name, f: libraryFigure(ex, level)! })));

test("chaque cran de chaque échelle a une figure valable", () => {
  for (const [ex, e] of Object.entries(LIBRARY)) assert.equal(VARIANTS[ex]?.length, e.ladder.length, `${ex} : une entrée par cran`);
  for (const { ex, level, f } of every) assert.deepEqual(checkMotion(f.motion), [], `${ex} cran ${level}`);
});

test("un cran qui annonce un tempo le joue vraiment", () => {
  const dur = (ex: string, level: number) => libraryFigure(ex, level)!.motion.steps.map((s) => s.dur);
  assert.deepEqual(dur("goblet", 0), [3, 1, 1, 0.4]);
  assert.deepEqual(dur("goblet", 1), [3, 3, 1, 0.4]); // pause 3 s en bas
  assert.equal(dur("pushup", 1)[0], 3); // 3 s de descente
  assert.deepEqual(dur("pushup", 2), [2, 1, 1, 0.4]); // pause 1 s en bas : une étape de plus
  // « 1,5 rep » : bas, à moitié, bas, haut.
  const m = libraryFigure("goblet", 2)!.motion;
  assert.deepEqual(m.steps.map((s) => s.to), [2, 2, 1, 2, 0, 0]);
  assert.equal(guideMotion(null, "goblet", 1).steps[1].dur, 3);
});

test("une échelle récrite par le programme garde la figure de base", () => {
  const p = structuredClone(KB_TEMPLATE);
  assert.equal(figureLevel(p, "goblet", 1), 1);
  p.exercises.goblet.ladder[1] = "Autre chose";
  assert.equal(figureLevel(p, "goblet", 1), 0);
  assert.equal(figureOf(p, "goblet", 1)!.motion, libraryFigure("goblet", 0)!.motion);
});

test("poses 3D : segments de longueur fixe, rien sous le sol, aucun os qui se retourne", () => {
  for (const { ex, level, f } of every) {
    const id = `${ex}:${level}`, { motion: m, depth: d } = f, supine = d.supine ?? isSupine(m);
    let from = m.steps.at(-1)!.to;
    for (const s of m.steps) {
      let before: number[][] | null = null;
      for (let i = 0; i < SAMPLES3; i++) {
        const p = poseBetween(m, d, from, s.to, i / (SAMPLES3 - 1), supine);
        for (const S of ["R", "L"] as const) {
          assert.ok(Math.abs(dist3(p.joints[`thigh${S}`], p.joints[`shin${S}`]) - K3.thigh) < 0.1, `${id} cuisse`);
          assert.ok(Math.abs(dist3(p.joints[`fore${S}`], p.joints[`hand${S}`]) - K3.fore) < 0.1, `${id} avant-bras`);
        }
        for (const [b, j] of Object.entries(p.joints)) assert.ok(j[1] > -1.5, `${id} : ${b} sous le sol (${j[1].toFixed(1)})`);
        assert.ok(p.q.every((q) => q.every(Number.isFinite)), `${id} : orientation illisible`);
        if (before) p.q.forEach((q, k) => {
          const c = Math.min(1, Math.abs(q.reduce((a, v, n) => a + v * before![k][n], 0)));
          const deg = (2 * Math.acos(c) * 180) / Math.PI;
          assert.ok(deg < 45, `${id} : ${BONES3[k]} tourne de ${deg.toFixed(0)}° d'un coup (étape ${s.label}, ${i})`);
        });
        before = p.q;
      }
      from = s.to;
    }
  }
});

test("un genou plie toujours vers l'avant, dans le dessin comme en 3D", () => {
  for (const { ex, level, f } of every) {
    const { motion: m, depth: d } = f, supine = d.supine ?? isSupine(m);
    if (supine || d.frontal) continue;
    m.keys.forEach((k, i) => {
      const s = solve(k.a, k.c);
      for (const side of ["N", "F"] as const) {
        const hip = s.hip, knee = s[`knee${side}`], ankle = s[`ankle${side}`];
        // À droite de la ligne hanche → cheville (y vers le bas) : devant.
        const cross = (ankle[0] - hip[0]) * (knee[1] - hip[1]) - (ankle[1] - hip[1]) * (knee[0] - hip[0]);
        assert.ok(cross / Math.hypot(ankle[0] - hip[0], ankle[1] - hip[1]) < 3, `${ex}:${level} pose ${i} : genou ${side} à l'envers`);
      }
    });
  }
});

test("api 3D : un aller par paire de poses, un effort par étape, un cadrage", () => {
  const f = figure3d("goblet", libraryFigure("goblet", 0)!, 12);
  assert.equal(f.paths.length, 1);
  assert.equal(f.paths[0].q.length, SAMPLES3 * BONES3.length * 4);
  assert.equal(f.paths[0].bell!.length, SAMPLES3 * 7);
  assert.equal(f.kg, 12);
  assert.ok(f.half.every((x) => x > 0));
  for (const { ex, f: g } of every) assert.equal(stepEfforts(ex, g.motion).length, g.motion.steps.length, ex);
  // Le squat commence par la descente, le rowing par l'effort.
  assert.deepEqual(stepEfforts("goblet", libraryFigure("goblet")!.motion).map((s) => s.kind), ["descend", "tient", "monte", "souffle"]);
  assert.deepEqual(stepEfforts("row", libraryFigure("row")!.motion).map((s) => s.kind), ["monte", "tient", "descend", "souffle"]);
});

test("changer de cran en pleine série la fait repartir après la mise en place", () => {
  const p = { ...KB_TEMPLATE, id: "kb", people: ["alex"] };
  let l = act(p, startLive(p, "A", 0), { k: "go", at: 0, n: 1 }, 1000);
  l = act(p, l, { k: "guide", at: 1, on: true, lead: 0 }, 2000);
  l = act(p, l, { k: "level", ex: "goblet", level: 1 }, 9000);
  assert.equal(l.levels.goblet, 1);
  assert.equal(l.cur.guide, 14000);
  assert.ok(cycleDuration(guideMotion(p, "goblet", 1)) > cycleDuration(guideMotion(p, "goblet", 0)));
  // Le cran d'un autre exercice ne touche pas à la série en cours.
  assert.equal(act(p, l, { k: "level", ex: "row", level: 1 }, 10000).cur.guide, 14000);
});
