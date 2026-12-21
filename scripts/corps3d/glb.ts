// Lecture d'un .glb simple (positions entières, normales, couleurs par sommet, un maillage par structure).
export interface Structure { name: string; layer: string; side: string; tissue?: string; group?: string; pos: Float32Array; col: Uint8Array; tri: Uint32Array }

export function readGlb(file: Buffer): Structure[] {
  const jsonLength = file.readUInt32LE(12);
  const doc = JSON.parse(file.subarray(20, 20 + jsonLength).toString("utf8"));
  const bin = file.subarray(20 + jsonLength + 8);
  const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const read = (i: number) => {
    const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], n = WIDTH[a.type], size = SIZE[a.componentType];
    const stride = v.byteStride ?? n * size, start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++)
      for (let c = 0; c < n; c++) {
        const o = start + k * stride + c * size;
        out[k * n + c] = a.componentType === 5120 ? bin.readInt8(o) : a.componentType === 5121 ? bin.readUInt8(o) : a.componentType === 5122 ? bin.readInt16LE(o) : a.componentType === 5123 ? bin.readUInt16LE(o) : a.componentType === 5125 ? bin.readUInt32LE(o) : bin.readFloatLE(o);
      }
    return out;
  };
  return doc.nodes
    .filter((n: { mesh?: number }) => n.mesh != null)
    .map((n: { mesh: number; extras: Structure }) => {
      const p = doc.meshes[n.mesh].primitives[0];
      return { name: n.extras.name, layer: n.extras.layer, side: n.extras.side, tissue: n.extras.tissue, group: n.extras.group, pos: Float32Array.from(read(p.attributes.POSITION)), col: Uint8Array.from(read(p.attributes.COLOR_0)), tri: Uint32Array.from(read(p.indices)) };
    });
}
