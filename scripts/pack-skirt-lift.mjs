// Run offline with: node scripts/pack-skirt-lift.mjs <approved cloth-v4 directory>
// Do not ship the source mesh, texture coordinates or absolute particle cache.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodeSkirtLiftData } from '../src/animation/skirt-lift-data/index.js';

const root = process.argv[2];
assert(root, 'Expected a directory containing final.json, mesh.json and net.json');
const raw = await readFile(join(root, 'final.json'));
assert.equal(createHash('sha256').update(raw).digest('hex'),
  'e6007443fff8502b9786df90cb8ac9874e8d67a93e6e2a1d6692810e63775294', 'Not the approved cloth-v4 bake');
const bake = JSON.parse(raw);
const mesh = JSON.parse(await readFile(join(root, 'mesh.json'), 'utf8'));
const net = JSON.parse(await readFile(join(root, 'net.json'), 'utf8'));
const frames = Object.keys(bake.frames).sort().map(name => bake.frames[name]);
const source = new Map(mesh.idx.map((id, i) => [id, i]));
const blend = (weights, points, axis) => weights.reduce((sum, [id, w]) => sum + w * points[source.get(id)][axis], 0);
const idle = mesh.map.map(p => mesh.points[p]);
const rest = bake.weights.map(w => [0, 1, 2].map(axis => blend(w, idle, axis)));

// Recover each edge split from its exact dyadic barycentric coordinates. Index
// order breaks ties because a midpoint is appended after both its parents.
const key = w => [...w].sort(([a], [b]) => a - b).flat().join(',');
const chart = new Map(bake.weights.map((w, i) => [key(w), i]));
assert.equal(chart.size, bake.weights.length);
const parents = [];
function split(face) {
  const candidates = face.map((a, j) => {
    const b = face[(j + 1) % 3], weights = new Map();
    for (const [id, w] of [...bake.weights[a], ...bake.weights[b]]) weights.set(id, (weights.get(id) ?? 0) + w / 2);
    return chart.get(key(weights)) ?? Infinity;
  });
  const mid = Math.min(...candidates);
  if (mid === Infinity) return;
  const j = candidates.indexOf(mid);
  const [a, b, c] = [0, 1, 2].map(k => face[(j + k) % 3]);
  assert(mid > Math.max(a, b));
  parents[mid] ??= [a, b];
  split([a, mid, c]);
  split([mid, b, c]);
}
mesh.faces.forEach(split);

const bytes = [];
function write(value) {
  assert(Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff);
  while (value >= 128) {
    bytes.push((value & 127) | 128);
    value >>>= 7;
  }
  bytes.push(value);
}
write(1);
const index = new Uint16Array((Math.max(...bake.omit) + 1) * 3);
let hash = 2166136261;
for (const [i, id] of bake.omit.entries()) {
  write(id);
  for (const [j, v] of mesh.faces[i].entries()) {
    const src = mesh.idx[v];
    index[id * 3 + j] = src;
    hash = Math.imul(hash ^ src, 16777619);
  }
}
write(hash >>> 0);
for (let i = mesh.idx.length; i < bake.weights.length; ++i) parents[i].forEach(write);

// Code each welded particle once. Predict subdivided positions from the two
// endpoints, then encode the second temporal difference of the residual.
const visited = new Set();
for (const [i, id] of net.map.entries()) {
  write(id);
  if (visited.has(id)) continue;
  visited.add(id);
  for (let axis = 0; axis < 3; ++axis) {
    let previous = 0, speed = 0;
    for (let t = 15; t <= 89; ++t) {
      const delta = v => Math.round((frames[t][v][axis] * 1000 - rest[v][axis]) * 100);
      const pair = parents[i];
      const prediction = pair ? Math.round((delta(pair[0]) + delta(pair[1])) / 2) : 0;
      const residual = delta(i) - prediction;
      const nextSpeed = residual - previous, acceleration = nextSpeed - speed;
      write((acceleration << 1) ^ (acceleration >> 31));
      previous = residual;
      speed = nextSpeed;
    }
  }
}
const text = deflateSync(Buffer.from(bytes), { level: 9 }).toString('base64').match(/.{1,120}/g).join('\n') + '\n';
const data = await decodeSkirtLiftData(index, text);
assert.deepEqual(data.faces, bake.faces);
assert.deepEqual(data.omit, bake.omit);
assert.deepEqual(data.weights.map(key), bake.weights.map(key));
for (const [i, w] of data.weights.entries()) {
  for (let j = 0; j < 2; ++j) assert(Math.abs(blend(w, mesh.uv, j) - bake.uv[i][j]) < 1e-9);
}
const out = new Float32Array(data.weights.length * 3);
let maxMm = 0;
for (const [t, frame] of frames.entries()) {
  data.sample(t, out);
  for (const [i, p] of frame.entries()) {
    const error = Math.hypot(...p.map((x, j) => (x - out[i * 3 + j]) * 1000 - rest[i][j]));
    maxMm = Math.max(maxMm, error);
  }
}
assert(maxMm < 0.00869);
await writeFile(new URL('../src/animation/skirt-lift-data/motion.txt', import.meta.url), text);
console.log({ bytes: text.length, frames: frames.length, vertices: data.weights.length, maxMm });
