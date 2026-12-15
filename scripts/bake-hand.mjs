// Bake the portal's hand into a small file the browser can draw at once.
//
//   node scripts/bake-hand.mjs <hand.fbx> [target triangles]
//
// (The current hand came from Hand-5.fbx; its source file is no longer in
// public/, but it is in the git history at public/models/hand.fbx.)
//
// Reads the FBX, welds its vertices, thins the mesh to about the target
// triangle count, smooths the normals and writes public/models/hand.bin:
//
//   u32 vertex count, u32 index count,
//   f32 positions (xyz, model units, as in the FBX),
//   i16 normals (xyz, normalised, padded to 4 bytes),
//   u16 or u32 indices (u16 when there are fewer than 65536 vertices).
//
// The page then needs no FBX parser and does no work on load (portal-world.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';

const [src, targetArg] = process.argv.slice(2);
if (!src) {
  console.error('usage: node scripts/bake-hand.mjs <hand.fbx> [target triangles]');
  process.exit(1);
}
const target = Number(targetArg) || 36000;

const file = readFileSync(resolve(src));
const obj = new FBXLoader().parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
const geos = [];
obj.updateMatrixWorld(true);
obj.traverse((o) => {
  if (!o.isMesh) return;
  const g = o.geometry.clone();
  g.applyMatrix4(o.matrixWorld);
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  geos.push(g);
});
if (geos.length !== 1) console.warn(`[bake] ${geos.length} meshes; using the first`);

// weld, then thin
let geo = mergeVertices(geos[0], 1e-5);
await MeshoptSimplifier.ready;
const pos = geo.attributes.position.array;
const idx = new Uint32Array(geo.index.array);
const want = Math.min(idx.length, target * 3);
const [simple, error] = MeshoptSimplifier.simplify(idx, pos, 3, want - (want % 3), 0.01);

// keep only the vertices still used, renumbered
const remap = new Int32Array(pos.length / 3).fill(-1);
const outPos = [];
for (const i of simple) {
  if (remap[i] < 0) {
    remap[i] = outPos.length / 3;
    outPos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  }
}
geo = new THREE.BufferGeometry();
geo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
geo.setIndex(Array.from(simple, (i) => remap[i]));
geo.computeVertexNormals();

const vCount = outPos.length / 3;
const iCount = simple.length;
const n = geo.attributes.normal.array;
const normals = new Int16Array(vCount * 3 + ((vCount * 3) % 2));
for (let i = 0; i < vCount * 3; i++) normals[i] = Math.round(Math.max(-1, Math.min(1, n[i])) * 32767);
const indices = vCount < 65536 ? new Uint16Array(geo.index.array) : new Uint32Array(geo.index.array);

const parts = [new Uint32Array([vCount, iCount]), new Float32Array(outPos), normals, indices];
const size = parts.reduce((s, a) => s + a.byteLength, 0);
const out = Buffer.alloc(size);
let o = 0;
for (const a of parts) {
  Buffer.from(a.buffer, a.byteOffset, a.byteLength).copy(out, o);
  o += a.byteLength;
}
const dest = resolve('public/models/hand.bin');
writeFileSync(dest, out);
console.log(
  `[bake] ${idx.length / 3} → ${iCount / 3} triangles, ${vCount} vertices, error ${error.toFixed(4)}, ${(size / 1024).toFixed(0)} KB → ${dest}`,
);
