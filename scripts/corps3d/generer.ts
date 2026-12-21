// Écrit le corps 3D de l'app : pnpm corps3d <fichier.bin>. Une seule topologie, deux silhouettes, la texture des
// muscles ; tout est compressé (deflate brut). Le format est décrit dans docs/sport.md § Les figures en 3D.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { MUSCLES_ALL } from "../../src/lib/training/muscles";
import { toQuat } from "../../src/lib/training/quat";
import { BONES3, PARENT3 } from "../../src/lib/training/rig3d";
import { bakeMuscles, buildBody } from "./corps";
import { loadSource } from "./source";

const TEX = 1024;
const POS = 256; // positions en 1/256 d'unité

async function main() {
  const out = process.argv[2] ?? "corps.bin";
  const dir = join(tmpdir(), "mijote-corps3d");
  const src = await loadSource(dir);
  const bodies = { homme: await buildBody(dir, src, "male", 0.7), femme: await buildBody(dir, src, "female", 0.5) };
  const tex = bakeMuscles(src, bodies.homme, TEX);

  const at = new Map<string, number>();
  const verts: [number, number][] = [];
  const index: number[] = [];
  for (const f of src.faces) {
    const ids = f.map(([v, t]) => { const k = `${v}/${t}`; let i = at.get(k); if (i == null) { i = verts.length; at.set(k, i); verts.push([v, t]); } return i; });
    for (let i = 1; i + 1 < ids.length; i++) index.push(ids[0], ids[i], ids[i + 1]);
  }
  if (verts.length > 65535) throw new Error("trop de sommets pour des indices sur 16 bits");

  const parts: Buffer[] = [];
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, Math.round(v)));
  for (const b of Object.values(bodies)) {
    const p = Buffer.alloc(verts.length * 8), n = Buffer.alloc(verts.length * 4);
    verts.forEach(([v], i) => {
      b.pos[v].forEach((x, k) => p.writeInt16LE(clamp(x * POS, 32767), i * 8 + k * 2));
      p.writeInt16LE(b.pos[v][2] >= 0 ? 1 : -1, i * 8 + 6); // côté du corps (droit : 1)
      b.nor[v].forEach((x, k) => n.writeInt8(clamp(x * 127, 127), i * 4 + k));
    });
    parts.push(p, n);
  }
  const uv = Buffer.alloc(verts.length * 4), skin = Buffer.alloc(verts.length * 8);
  verts.forEach(([v, t], i) => {
    uv.writeUInt16LE(Math.round(Math.max(0, Math.min(1, src.uvs[t][0])) * 65535), i * 4);
    uv.writeUInt16LE(Math.round(Math.max(0, Math.min(1, 1 - src.uvs[t][1])) * 65535), i * 4 + 2);
    const s = bodies.homme.skin[v], w = s.w.map((x) => Math.round(x * 255));
    w[0] += 255 - w.reduce((a, x) => a + x, 0);
    s.b.forEach((x, k) => skin.writeUInt8(x, i * 8 + k));
    w.forEach((x, k) => skin.writeUInt8(x, i * 8 + 4 + k));
  });
  const idx = Buffer.alloc(index.length * 2);
  index.forEach((x, i) => idx.writeUInt16LE(x, i * 2));
  // Deux textures : ce qui ne se mélange pas (muscle, vêtement) et ce qui se lisse (relief, fibres).
  const ids = Buffer.alloc(TEX * TEX * 2), relief = Buffer.alloc(TEX * TEX * 2);
  for (let i = 0; i < TEX * TEX; i++) { ids[i * 2] = tex[i * 4] / 8; ids[i * 2 + 1] = tex[i * 4 + 3]; relief[i * 2] = tex[i * 4 + 1]; relief[i * 2 + 1] = tex[i * 4 + 2]; }
  parts.push(uv, skin, idx, ids, relief);

  const head = Buffer.from(JSON.stringify({
    version: 1, verts: verts.length, indices: index.length, texture: TEX, position: POS, muscles: MUSCLES_ALL, bones: BONES3, parents: BONES3.map((b) => (PARENT3[b] ? BONES3.indexOf(PARENT3[b]!) : -1)),
    bodies: Object.fromEntries(Object.entries(bodies).map(([k, b]) => [k, { joints: BONES3.flatMap((x) => b.joints[x]), binds: BONES3.flatMap((x) => toQuat(b.binds[x])) }])),
  }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  const pad = Buffer.alloc((4 - ((4 + head.length) % 4)) % 4, 32);
  size.writeUInt32LE(head.length + pad.length);
  const bin = deflateRawSync(Buffer.concat([size, head, pad, ...parts]), { level: 9 });
  writeFileSync(out, bin);
  console.log(`${out} : ${verts.length} sommets, ${index.length / 3} triangles, ${(bin.length / 1024).toFixed(0)} Ko`);
}
main();
