import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PNG } from 'playwright-core/lib/utilsBundle';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindCompanionRenderSource } from '../../src/resources/companion-render-source.js';
import { buildMiniNeckBlend, MINI_NECK_SOURCE, projectMiniNeckUv } from '../../src/rendering/mini-neck-blend.js';

const model = new URL('../../public/assets/companions-v1/mini-cyrene/model.glb', import.meta.url);
const sidecar = new URL('../../public/assets/companions-render-v1/mini-cyrene.json', import.meta.url);
const real = { skip: (!existsSync(model) || !existsSync(sidecar)) && 'Requires the ignored private mini model and PMX render source; synthetic tests still run.' };
const v3 = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const v2 = (u, v) => new THREE.Vector2(u, v);
const hash = data => createHash('sha256').update(data).digest('hex');
const near = (x, y, tol = 1e-6) => assert.ok(Math.abs(x - y) <= tol, `${x} ≠ ${y}`);

test('UV projection clamps to source segment endpoints, folds per side, never extrapolates through the atlas', () => {
  const path = [v3(0, 0), v3(1, 0), v3(1, 2)];
  const atlas = [v2(.75, .4), v2(.8, .5), v2(.9, .7)];
  assert.deepEqual(projectMiniNeckUv(v3(-10, -2), path, atlas, false), [.75, .4]);
  assert.deepEqual(projectMiniNeckUv(v3(-10, -2), path, atlas, true), [.25, .4]);
  const uv = projectMiniNeckUv(v3(1.1, 1), path, atlas, true); near(uv[0], .15); near(uv[1], .6);
  assert.deepEqual(projectMiniNeckUv(v3(1, 8), path, atlas, false), [.9, .7]);
  assert.throws(() => projectMiniNeckUv(v3(0, 0), path.slice(1), atlas, false), /invalid seam path/);
  assert.throws(() => projectMiniNeckUv(v3(1, 0), [path[0], path[0]], atlas.slice(1), true), /degenerate/);
  assert.throws(() => projectMiniNeckUv(v3(NaN, 0), path, atlas, false), /invalid seam projection/);
});

test('wrong actor/model, sidecar or missing verified binding is never a geometrical match', async () => {
  for (const opts of [undefined, { id: 'cyrene' }, { id: 'mem', ...MINI_NECK_SOURCE, bindings: [] },
    { id: 'mini-cyrene', ...MINI_NECK_SOURCE, bindings: [] }, { id: 'mini-cyrene', ...MINI_NECK_SOURCE, sourceSha256: 'wrong' }]) {
    const result = await buildMiniNeckBlend(opts); assert.equal(result.enabled, false); assert.ok(result.reason); assert.equal(result.attribute, undefined);
  }
});

// Parse actual texture payloads independently of the mocked Node image loader;
// GLTFLoader still handles real morphs, bones, primitive IDs and all attributes.
async function fixture() {
  const bytes = readFileSync(model), sourceBytes = readFileSync(sidecar), modelSha256 = hash(bytes), sourceSha256 = hash(sourceBytes);
  const jsonLength = bytes.readUInt32LE(12), json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
  const embedded = texture => {
    const image = json.images[json.textures[texture].source], view = json.bufferViews[image.bufferView];
    const start = 28 + jsonLength + (view.byteOffset ?? 0); return bytes.subarray(start, start + view.byteLength);
  };
  const loader = new GLTFLoader().register(() => ({ name: 'NO_NODE_IMAGE_IO', loadTexture: async index => {
    const t = new THREE.Texture(); t.name = json.images[json.textures[index].source].name; t.flipY = false; return t;
  } }));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const id = 'mini-cyrene', { bindings } = bindCompanionRenderSource(gltf, JSON.parse(sourceBytes), { id, modelSha256 });
  return { id, modelSha256, sourceSha256, bindings, embedded };
}

// Independent undirected-edge inventory; use no production ids to find the seam.
function edges(geometry) {
  const rows = new Map();
  for (let k = 0; k < geometry.index.count; k += 3) {
    const t = [0, 1, 2].map(i => geometry.index.getX(k + i));
    for (let i = 0; i < 3; i++) {
      const a = Math.min(t[i], t[(i + 1) % 3]), b = Math.max(t[i], t[(i + 1) % 3]), key = `${a},${b}`;
      if (!rows.has(key)) rows.set(key, { a, b, count: 0 }); rows.get(key).count++;
    }
  }
  return [...rows.values()];
}
const positions = geometry => Array.from({ length: geometry.attributes.position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i));
function rgb(img, uv) {
  const x = uv.x * img.width - .5, y = uv.y * img.height - .5, a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b;
  const offset = (px, py) => (py * img.width + px) * 4;
  return [0, 1, 2].map(c => (1 - u) * (1 - v) * img.data[offset(a, b) + c] + u * (1 - v) * img.data[offset(a + 1, b) + c]
    + (1 - u) * v * img.data[offset(a, b + 1) + c] + u * v * img.data[offset(a + 1, b + 1) + c]);
}

test('real compact mini: 14 true join edges, safe ipsilateral face samples and short surface falloff only', real, async () => {
  const opts = await fixture(), face = opts.bindings.find(b => b.record.materialName === '颜'), body = opts.bindings.find(b => b.record.materialName === '肌');
  const transparentTwin = opts.bindings.find(b => b.record.materialName === '颜+');
  assert.equal(transparentTwin.sourceMaterial.opacity, 0); assert.deepEqual(transparentTwin.mesh.geometry.attributes.position.array, face.mesh.geometry.attributes.position.array);
  const result = await buildMiniNeckBlend(opts); assert.equal(result.enabled, true, result.reason);
  assert.equal(result.faceMaterial, face.sourceMaterial); assert.equal(result.mesh, body.mesh); assert.equal(result.faceMesh, face.mesh);
  const fg = face.mesh.geometry, bg = body.mesh.geometry, attr = result.attribute, fp = positions(fg), bp = positions(bg);
  for (const r of opts.bindings) assert.equal(r.mesh.geometry.attributes.miniNeckBlend, undefined, 'pure preparation must not modify any geometry');
  const bodyEdges = edges(bg), faceEdges = edges(fg).filter(e => e.count === 1), seeds = new Set(), joins = [];
  const close = (b, f) => bp[b].distanceToSquared(fp[f]) < 4e-12;
  for (const { a, b } of bodyEdges.filter(e => e.count === 1 && Math.max(bp[e.a].y, bp[e.b].y) > 1.17)) {
    for (const { a: c, b: d } of faceEdges) {
      const pair = close(a, c) && close(b, d) ? [c, d] : close(a, d) && close(b, c) ? [d, c] : null;
      if (pair) { joins.push([a, b, ...pair]); seeds.add(a); seeds.add(b); }
    }
  }
  assert.equal(joins.length, 14); assert.equal(seeds.size, 15);
  assert.equal(new Set(joins.flatMap(([, , f, h]) => [f, h])).size, 16, 'face has two unrelated center UVs; skin has one');
  const facePng = PNG.sync.read(opts.embedded(0)), bodyPng = PNG.sync.read(opts.embedded(4));
  assert.deepEqual([facePng.width, facePng.height, bodyPng.width, bodyPng.height], [1024, 1024, 2048, 2048]);
  const uv = (g, i) => new THREE.Vector2().fromBufferAttribute(g.attributes.uv, i);
  const sourceUv = (v, flip) => v2(flip ? 1 - attr.getY(v) : attr.getY(v), attr.getZ(v));
  let biggestBaseDifference = 0;
  for (const [a, b, c, d] of joins) for (let j = 0; j <= 16; j++) {
    const t = j / 16, flip = bp[a].x + bp[b].x > 0, reconstructed = sourceUv(a, flip).lerp(sourceUv(b, flip), t);
    const realFace = uv(fg, c).lerp(uv(fg, d), t), realBody = uv(bg, a).lerp(uv(bg, b), t);
    near(reconstructed.x, realFace.x, 1e-7); near(reconstructed.y, realFace.y, 1e-7);
    const f = rgb(facePng, realFace), n = rgb(bodyPng, realBody), matched = rgb(facePng, reconstructed);
    biggestBaseDifference = Math.max(biggestBaseDifference, ...f.map((v, i) => Math.abs(v - n[i])));
    matched.forEach((v, i) => near(v, f[i], .005));
  }
  assert.ok(biggestBaseDifference > 5, 'this mini actually needs its own face source, not a shared flat neck tint');
  const dist = new Float64Array(bp.length).fill(Infinity); for (const seed of seeds) dist[seed] = 0;
  for (const e of bodyEdges) e.cost = bp[e.a].distanceTo(bp[e.b]);
  for (let pass = 0; pass < bp.length; pass++) {
    let changed = false;
    for (const { a, b, cost } of bodyEdges) {
      if (dist[a] + cost < dist[b] && dist[a] + cost < .017) { dist[b] = dist[a] + cost; changed = true; }
      if (dist[b] + cost < dist[a] && dist[b] + cost < .017) { dist[a] = dist[b] + cost; changed = true; }
    }
    if (!changed) break;
  }
  const expected = Float32Array.from(dist, d => Math.max(0, 1 - Math.round(d * 1e6) / 17000));
  let positive = 0; for (let v = 0; v < bp.length; v++) { assert.equal(attr.getX(v), expected[v]); if (expected[v]) positive++; }
  assert.equal(positive, 40); assert.deepEqual([996, 998, 1007, 971, 972].map(v => +attr.getX(v).toFixed(3)), [1, .776, .531, .062, 0]);
  let activeTriangles = 0; const footprint = new Set();
  for (let i = 0; i < bg.index.count; i += 3) {
    const tri = [0, 1, 2].map(k => bg.index.getX(i + k));
    if (!tri.some(v => expected[v])) continue;
    activeTriangles++; tri.forEach(v => { footprint.add(v); assert.ok(attr.getY(v) > .13 && attr.getY(v) < .35, 'even zero-weight third corners need meaningful UV'); });
    assert.ok(Math.max(...tri.map(v => bp[v].z)) < .035, 'no face-blush receiver');
    assert.ok(!(tri.some(v => bp[v].x > 1e-5) && tri.some(v => bp[v].x < -1e-5)), 'no triangle spans both UV lobes');
    const flip = tri.reduce((sum, v) => sum + bp[v].x, 0) > 0;
    // Sample the whole projected neck band, not just the seeds, using actual
    // embedded pixels: no oral-cavity, purple padding, iris or black atlas ink.
    const mapped = tri.map(v => sourceUv(v, flip));
    for (let j = 0; j <= 16; j++) for (let k = 0; k <= 16 - j; k++) {
      const q = mapped[0].clone().multiplyScalar(j / 16).addScaledVector(mapped[1], k / 16).addScaledVector(mapped[2], 1 - (j + k) / 16);
      const [r, g, b] = rgb(facePng, q); near(r, 249, .01); assert.ok(g >= 211.9 && g <= 217.1 && b >= 207.9 && b <= 214);
    }
  }
  assert.equal(activeTriangles, 76); assert.equal(footprint.size, 55);
  for (let v = 0; v < bp.length; v++) if (!footprint.has(v)) assert.deepEqual([attr.getX(v), attr.getY(v), attr.getZ(v)], [0, 0, 0]);
});

test('right byte identities do not opt in a swapped face atlas, replaced index, moving seam morph or detached neck', real, async () => {
  const opts = await fixture(), fb = opts.bindings.find(b => b.record.materialName === '颜'), sb = opts.bindings.find(b => b.record.materialName === '肌');
  const fail = async regex => { const result = await buildMiniNeckBlend(opts); assert.equal(result.enabled, false); assert.match(result.reason, regex); assert.equal(result.attribute, undefined); };
  const map = fb.sourceMaterial.map; fb.sourceMaterial.map = sb.sourceMaterial.map; await fail(/texture/); fb.sourceMaterial.map = map;
  const idx = sb.mesh.geometry.index, original = idx.getX(0); idx.setX(0, original + 1); await fail(/index mismatch/); idx.setX(0, original);
  const mo = fb.mesh.geometry.morphAttributes.position[0], prev = mo.getY(389); mo.setY(389, .01); await fail(/morph moves/); mo.setY(389, prev);
  const w = sb.mesh.geometry.attributes.skinWeight; w.setX(996, .9); await fail(/head ownership/);
});
