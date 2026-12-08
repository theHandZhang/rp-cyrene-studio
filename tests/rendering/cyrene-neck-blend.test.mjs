import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { buildCyreneNeckBlend, CYRENE_NECK_SOURCE, expandNeckBlend } from '../../src/rendering/cyrene-neck-blend.js';

const record = { sourceName: 'Cyrene_00_Mat_Body_S', role: 'body', renderer: 'Body', sourceSlot: 1 };
const url = new URL('../../public/assets/cyrene-reactions-v12/avatar.glb', import.meta.url);
const privateAsset = { skip: existsSync(url) ? false : 'Requires the ignored private adult runtime GLB; synthetic tests still run' };
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

test('sparse field is linear before interpolation: seam, several interior distances, then original body', () => {
  const seam = [2, 9], distances = [4, 2, 5, 5, 6, 9];
  const w = expandNeckBlend(11, seam, distances, 10);
  assert.deepEqual(w, Float32Array.from([0, 0, 1, 0, .8, .5, .1, 0, 0, 1, 0]));
  assert.deepEqual(seam, [2, 9]); assert.deepEqual(distances, [4, 2, 5, 5, 6, 9]);
});

test('bad sparse rows fail closed rather than wrapping slots or overwriting the seam', () => {
  for (const args of [[4, [0], [2], 10], [4, [], [], 10], [4, [1, 1], [], 10], [4, [0], [0, 3], 10],
    [4, [0], [1, 4, 1, 2], 10], [4, [0], [4, 3], 10], [4, [0], [1, NaN], 10], [4, [0], [1, 10], 10],
    [4, [0], [1, 0], 10], [4, [0], [1, -2], 10], [4, [.1], [], 10], [4, [0], [], 0]]) {
    assert.throws(() => expandNeckBlend(...args), /Neck blend/);
  }
});

test('Face, companions, other body slots, unknown model and source-like substitute are never eligible', async () => {
  const geometry = new THREE.BufferGeometry(), material = new THREE.MeshBasicMaterial();
  material.name = `WEB__${record.sourceName}`; const mesh = new THREE.SkinnedMesh(geometry, material);
  const base = { mesh, modelSha256: CYRENE_NECK_SOURCE.modelSha256, record };
  try {
    for (const patch of [{}, { modelSha256: 'bad' }, { record: undefined }, { record: { ...record, role: 'face' } },
      { record: { ...record, renderer: 'Hair' } }, { record: { ...record, sourceSlot: 0 } },
      ...['Cyrene_00_Mat_Face', 'Cyrene_00_Mat_Effect_D', 'Cyrene_00_Mat_Body_D', 'mini-cyrene'].map(sourceName => ({ record: { ...record, sourceName } }))]) {
      const result = await buildCyreneNeckBlend({ ...base, ...patch });
      assert.equal(result.enabled, false); assert.ok(result.reason); assert.equal(result.attribute, undefined);
    }
    assert.equal(geometry.getAttribute('avatarNeckBlend'), undefined);
  } finally { geometry.dispose(); material.dispose(); }
});

// In-memory read of the pinned GLB, including real raw-index seams and skinning.
// No exporter, network request, writing, textures, or duplicate model fixture.
function realModel() {
  const bytes = readFileSync(url), modelSha256 = hash(bytes), length = bytes.readUInt32LE(12);
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  assert.equal(bytes.readUInt32LE(24 + length), 0x004e4942);
  const bin = new DataView(bytes.buffer, bytes.byteOffset + 28 + length, bytes.readUInt32LE(20 + length));
  function accessor(id) {
    const a = doc.accessors[id], view = doc.bufferViews[a.bufferView]; assert.equal(a.sparse, undefined);
    const [Type, read] = { 5121: [Uint8Array, 'getUint8'], 5123: [Uint16Array, 'getUint16'],
      5125: [Uint32Array, 'getUint32'], 5126: [Float32Array, 'getFloat32'] }[a.componentType];
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], stride = view.byteStride ?? size * Type.BYTES_PER_ELEMENT;
    const data = new Type(a.count * size), offset = (a.byteOffset ?? 0) + (view.byteOffset ?? 0);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) {
      data[i * size + c] = bin[read](offset + i * stride + c * Type.BYTES_PER_ELEMENT, true);
    }
    return new THREE.BufferAttribute(data, size, !!a.normalized);
  }
  const bones = doc.skins[0].joints.map(id => { const bone = new THREE.Bone(); bone.name = doc.nodes[id].name; return bone; });
  function primitive(name, slot) {
    const part = doc.meshes.find(m => m.name === name).primitives[slot];
    const geometry = new THREE.BufferGeometry(), material = new THREE.MeshBasicMaterial(); material.name = doc.materials[part.material].name;
    for (const [key, gltf] of Object.entries({ position: 'POSITION', uv: 'TEXCOORD_0', skinIndex: 'JOINTS_0', skinWeight: 'WEIGHTS_0' })) {
      geometry.setAttribute(key, accessor(part.attributes[gltf]));
    }
    geometry.setIndex(accessor(part.indices)); const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(new THREE.Skeleton(bones)); mesh.normalizeSkinWeights(); return mesh;
  }
  const body = primitive('Body', 1), face = primitive('Face', 1);
  assert.equal(body.material.name, 'WEB__Cyrene_00_Mat_Body_S'); assert.equal(face.material.name, 'WEB__Cyrene_00_Mat_Face');
  return { body, face, modelSha256, dispose() { for (const m of [body, face]) { m.skeleton.dispose(); m.geometry.dispose(); m.material.dispose(); } } };
}

function edges(geometry, keep = () => true) {
  const result = new Map();
  for (let i = 0; i < geometry.index.count; i += 3) {
    if (!keep(i / 3)) continue;
    const tri = [0, 1, 2].map(k => geometry.index.getX(i + k));
    for (let j = 0; j < 3; j++) {
      const a = Math.min(tri[j], tri[(j + 1) % 3]), b = Math.max(tri[j], tri[(j + 1) % 3]), key = `${a},${b}`;
      if (!result.has(key)) result.set(key, { a, b, count: 0 });
      result.get(key).count++;
    }
  }
  return [...result.values()];
}
const positions = geometry => Array.from({ length: geometry.attributes.position.count }, (_, i) =>
  new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i));
const onNeck = t => (t >= 17906 && t <= 18000) || (t >= 18044 && t <= 18138);

test('real neck: all twenty Face-matched edges are 1; sparse values exactly reproduce surface-distance bake and protect every other island', privateAsset, async () => {
  const { body, face, modelSha256, dispose } = realModel();
  try {
    const before = [body.geometry.index, ...Object.values(body.geometry.attributes)].map(a => hash(a.array));
    const result = await buildCyreneNeckBlend({ mesh: body, record, modelSha256 });
    assert.equal(result.enabled, true, result.reason); const values = result.attribute.array;
    assert.deepEqual([body.geometry.index, ...Object.values(body.geometry.attributes)].map(a => hash(a.array)), before);
    assert.equal(body.geometry.getAttribute('avatarNeckBlend'), undefined, 'builder does not install or mutate attributes');
    assert.equal(result.attribute.itemSize, 1); assert.deepEqual([result.diagnostics.seamVertices, result.diagnostics.transitionVertices,
      result.diagnostics.zeroVertices], [22, 33, 20409]);
    const bodyPos = positions(body.geometry), facePos = positions(face.geometry), neckEdges = edges(body.geometry, onNeck);
    const faceBoundary = edges(face.geometry).filter(e => e.count === 1), matched = [];
    const close = (b, f) => bodyPos[b].distanceToSquared(facePos[f]) < 1e-12; // original split < 1e-6 glTF units
    for (const { a, b } of neckEdges.filter(e => e.count === 1)) {
      const peers = faceBoundary.filter(({ a: x, b: y }) => (close(a, x) && close(b, y)) || (close(a, y) && close(b, x)));
      if (peers.length) { assert.equal(peers.length, 1); matched.push([a, b]); }
    }
    assert.equal(matched.length, 20);
    const seeds = new Set(matched.flat()), neck = new Set(neckEdges.flatMap(({ a, b }) => [a, b]));
    assert.equal(seeds.size, 22); assert.equal(neck.size, 132);
    const d = new Float64Array(bodyPos.length).fill(Infinity); for (const v of seeds) d[v] = 0;
    // Independent multi-source shortest paths constrained to the two raw-index
    // islands. Stop at convergence, not distance to the nearest point through air.
    for (const e of neckEdges) e.cost = bodyPos[e.a].distanceTo(bodyPos[e.b]);
    for (let i = 0; i < neck.size; i++) {
      let changed = false;
      for (const { a, b, cost } of neckEdges) {
        if (d[a] + cost < d[b]) { d[b] = d[a] + cost; changed = true; }
        if (d[b] + cost < d[a]) { d[a] = d[b] + cost; changed = true; }
      }
      if (!changed) break;
    }
    const expected = Float32Array.from(d, len => Math.max(0, 1 - Math.round(len * 1e6) / 18000));
    assert.deepEqual(values, expected); // includes all 20,332 non-neck Body_S vertices, e.g. flowers, clothes, skin
    const actualPositive = new Set();
    values.forEach((weight, i) => { if (weight > 0) actualPositive.add(i); });
    assert.equal(actualPositive.size, 55); assert.equal([...neck].filter(v => values[v] === 0).length, 77);
    let mixed = 0;
    for (let i = 0; i < body.geometry.index.count; i += 3) {
      const tri = [0, 1, 2].map(c => body.geometry.index.getX(i + c));
      assert.equal(tri.some(v => neck.has(v)), onNeck(i / 3), 'no index on these islands belongs to a clothing/decoration triangle');
      const w = tri.map(v => values[v]); if (Math.max(...w) > 0) { assert.ok(onNeck(i / 3)); assert.ok(Math.max(...w) > Math.min(...w)); mixed++; }
    }
    assert.equal(mixed, 100, '100 smoothly interpolated triangles, not a flat fill of both whole islands');
    // Left/right UV copies meet at the center line; no new longitudinal seam.
    const center = [16762, 16763, 16764, 16768, 16774].map(v => values[v]);
    assert.deepEqual(center, [16875, 16876, 16879, 16881, 16885].map(v => values[v]));
    assert.deepEqual(center.map(x => +x.toFixed(3)), [1, .887, .668, .228, 0]);
  } finally { dispose(); }
});

test('even with the right model SHA, same-size modified real geometry, seam skin, or draw range is rejected without attachment', privateAsset, async () => {
  const { body, modelSha256, dispose } = realModel();
  try {
    const check = async pattern => {
      const r = await buildCyreneNeckBlend({ mesh: body, modelSha256, record });
      assert.equal(r.enabled, false); assert.match(r.reason, pattern); assert.equal(r.attribute, undefined);
      assert.equal(body.geometry.getAttribute('avatarNeckBlend'), undefined);
    };
    for (const [name, a] of [['position', body.geometry.attributes.position], ['uv', body.geometry.attributes.uv], ['index', body.geometry.index]]) {
      const v = a.getX(0); a.setX(0, v + 1); await check(new RegExp(`${name} fingerprint`)); a.setX(0, v);
    }
    const a = body.geometry.attributes.skinWeight, w = a.getX(16732); a.setX(16732, w / 2);
    await check(/seam does not move with the face/); a.setX(16732, w);
    body.geometry.setDrawRange(0, 3); await check(/draw range/);
  } finally { dispose(); }
});
