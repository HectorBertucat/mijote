// Écrit le corps 3D de l'app : pnpm corps3d <fichier.bin>. Le format est décrit dans docs/sport.md § Les figures
// en 3D. Le fichier dérive d'Écorché : il se partage sous CC BY-SA 4.0, avec son crédit (dans l'en-tête).
import { writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { MeshoptEncoder } from "meshoptimizer";
import { MUSCLES_ALL } from "../../src/lib/training/muscles";
import { toQuat } from "../../src/lib/training/quat";
import { BONES3, PARENT3 } from "../../src/lib/training/rig3d";
import { figure } from "./apercu";
import { CREDIT } from "./ecorche";

const POS = 256; // positions en 1/256 d'unité

async function main() {
  const out = process.argv[2] ?? "corps.bin";
  const f = await figure();
  await MeshoptEncoder.ready;
  // Triangles et sommets rangés pour la mémoire de la puce graphique : moins de sommets recalculés.
  const [remap, unique] = MeshoptEncoder.reorderMesh(Uint32Array.from(f.tri), true, false);
  const tri = Uint32Array.from(f.tri);
  MeshoptEncoder.reorderMesh(tri, true, false);
  const n = f.pos.length, order = new Uint32Array(n).fill(0xffffffff);
  // reorderMesh a déjà renuméroté `tri` : `remap[ancien] = nouveau`.
  for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) order[remap[i]] = i;

  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, Math.round(v)));
  const pos = Buffer.alloc(unique * 8), nor = Buffer.alloc(unique * 4), what = Buffer.alloc(unique * 4), skin = Buffer.alloc(unique * 8), fibre = Buffer.alloc(unique * 2);
  for (let i = 0; i < unique; i++) {
    const v = order[i];
    f.pos[v].forEach((x, k) => pos.writeInt16LE(clamp(x * POS, 32767), i * 8 + k * 2));
    pos.writeInt16LE(f.pos[v][2] >= 0 ? 1 : -1, i * 8 + 6); // côté du corps (droit : 1)
    f.nor[v].forEach((x, k) => nor.writeInt8(clamp(x * 127, 127), i * 4 + k));
    what.writeUInt8(f.id[v], i * 4);
    what.writeUInt8(Math.round(f.tendon[v] * 255), i * 4 + 1);
    what.writeUInt8(Math.round(f.ao[v] * 255), i * 4 + 2);
    what.writeUInt8(f.kind[v], i * 4 + 3);
    fibre.writeInt16LE(clamp(f.fibre[v] * 256, 32767), i * 2);
    const s = f.skin[v], w = s.w.map((x) => Math.round(x * 255));
    w[0] += 255 - w.reduce((a, x) => a + x, 0);
    s.b.forEach((x, k) => skin.writeUInt8(x, i * 8 + k));
    w.forEach((x, k) => skin.writeUInt8(Math.max(0, Math.min(255, x)), i * 8 + 4 + k));
  }
  const idx = Buffer.alloc(tri.length * 4);
  tri.forEach((x, i) => idx.writeUInt32LE(x, i * 4));

  const head = Buffer.from(JSON.stringify({
    version: 2, credit: CREDIT, verts: unique, indices: tri.length, position: POS, muscles: MUSCLES_ALL, bones: BONES3, parents: BONES3.map((b) => (PARENT3[b] ? BONES3.indexOf(PARENT3[b]!) : -1)),
    joints: BONES3.flatMap((x) => f.joints[x].map((v) => Math.round(v * 1e4) / 1e4)), binds: BONES3.flatMap((x) => toQuat(f.binds[x]).map((v) => Math.round(v * 1e6) / 1e6)),
  }));
  const pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32), size = Buffer.alloc(4);
  size.writeUInt32LE(head.length + pad.length);
  const bin = deflateRawSync(Buffer.concat([size, head, pad, pos, nor, what, skin, fibre, unique % 2 ? Buffer.alloc(2) : Buffer.alloc(0), idx]), { level: 9 });
  writeFileSync(out, bin);
  console.log(`${out} : ${unique} sommets, ${tri.length / 3} triangles, ${(bin.length / 1024).toFixed(0)} Ko`);
}
main();
