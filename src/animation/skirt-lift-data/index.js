import { sha256Bytes } from '../../resources/hair-outline-source.js';
import { withResourceTimeout } from '../../resources/resource-timeout.js';

// The bake stores only refinement instructions and displacements from the
// actor-space body_idle(0) surface. The actor supplies triangles and attributes.
const first = 15, last = 89, frameCount = 97;
const samples = last - first + 1;
const unitsPerMetre = 100000; // 100 signed integer steps per millimetre
const vertices = 10944, particles = 8324;
const frameIndices = Object.freeze(Array.from({ length: samples + 2 }, (_, i) => first - 1 + i));

function check(valid) {
  if (!valid) throw new Error('Incompatible skirt lift bake or Body_1 geometry');
}

function topology(index, read) {
  const omit = [], faces = [], weights = [], source = new Map();
  // Hash just the participating source triangles. A different vertex order
  // would silently assign cloth samples to the wrong side of a UV seam.
  let hash = 2166136261;
  for (let i = 0; i < 3736; ++i) {
    const id = read();
    check(id * 3 + 2 < index.length);
    omit.push(id);
    faces.push([0, 1, 2].map(k => {
      const v = index[3 * id + k];
      hash = Math.imul(hash ^ v, 16777619);
      if (!source.has(v)) {
        source.set(v, weights.length);
        weights.push([[v, 1]]);
      }
      return source.get(v);
    }));
  }
  check((hash >>> 0) === read() && weights.length === 4046);

  const edges = new Map(), parents = [];
  function edgeKey(a, b) {
    return Math.min(a, b) * vertices + Math.max(a, b);
  }
  // Parent vertices always precede their midpoints, including on split UVs.
  for (let i = weights.length; i < vertices; ++i) {
    const a = read(), b = read(), blend = new Map();
    check(a < i && b < i && a !== b);
    parents[i] = [a, b];
    edges.set(edgeKey(a, b), i);
    for (const [id, w] of [...weights[a], ...weights[b]]) blend.set(id, (blend.get(id) ?? 0) + w / 2);
    weights.push([...blend]);
  }
  const refined = [];
  function split(a, b, c) {
    const ab = edges.get(edgeKey(a, b)) ?? Infinity;
    const bc = edges.get(edgeKey(b, c)) ?? Infinity;
    const ca = edges.get(edgeKey(c, a)) ?? Infinity;
    const mid = Math.min(ab, bc, ca);
    if (mid === Infinity) return refined.push([a, b, c]);
    if (mid === bc) [a, b, c] = [b, c, a];
    else if (mid === ca) [a, b, c] = [c, a, b];
    split(a, mid, c);
    split(mid, b, c);
  }
  for (const face of faces) split(...face);
  check(refined.length === 15957);
  return { weights, omit, faces: refined, parents };
}

export async function decodeSkirtLiftData(sourceIndex, text) {
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  const packed = new Uint8Array(await new Response(stream).arrayBuffer());
  // Check the uncompressed instruction stream so zlib versions and text
  // line endings can vary without changing the reviewed motion.
  check(await sha256Bytes(packed) === '08555a8393569390c159451233fbd68ea3feefa3572b4ae7a3d9e9e9f8a4f3e1');
  let cursor = 0;
  function read() {
    let result = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      check(cursor < packed.length);
      const byte = packed[cursor++];
      result |= (byte & 127) << shift;
      if (byte < 128) return result >>> 0;
    }
    throw new Error('Invalid skirt lift integer');
  }
  check(read() === 1);
  const { parents, ...mesh } = topology(sourceIndex, read);
  // UV seams have multiple render vertices, but exactly one motion track.
  const tracks = new Uint16Array(vertices);
  const stride = particles * 3;
  const motion = new Int16Array((samples + 2) * stride);
  let count = 0;
  for (let i = 0; i < vertices; ++i) {
    const id = read();
    check(id <= count && id < particles);
    tracks[i] = 3 * id;
    if (id < count) continue;
    ++count;
    const pair = parents[i];
    for (let axis = 0; axis < 3; ++axis) {
      let speed = 0, residual = 0;
      for (let k = stride; k <= samples * stride; k += stride) {
        const encoded = read();
        speed += (encoded >>> 1) ^ -(encoded & 1);
        residual += speed;
        const base = k + axis;
        const predicted = pair ? Math.round((motion[base + tracks[pair[0]]] + motion[base + tracks[pair[1]]]) / 2) : 0;
        const delta = predicted + residual;
        check(delta >= -32768 && delta <= 32767);
        motion[base + tracks[i]] = delta;
      }
    }
  }
  check(count === particles && cursor === packed.length);

  function sample(frame, target) {
    check(Number.isFinite(frame) && target.length === vertices * 3);
    if (frame <= first - 1 || frame >= last + 1) return target.fill(0);
    const low = Math.floor(frame), t = frame - low;
    const offset = (low - first + 1) * stride;
    for (let i = 0, j = 0; i < vertices; ++i) {
      const base = offset + tracks[i];
      for (let axis = 0; axis < 3; ++axis) {
        const p = base + axis;
        target[j++] = (motion[p] * (1 - t) + motion[p + stride] * t) / unitsPerMetre;
      }
    }
    return target;
  }
  return { ...mesh, frameIndices, frameCount, sample };
}

export function loadSkirtLiftData(sourceIndex, signal) {
  return withResourceTimeout(async deadline => {
    const response = await fetch(new URL('./motion.txt', import.meta.url), { signal: deadline });
    if (!response.ok) throw new Error('Failed to load skirt lift motion: ' + response.status);
    const text = await response.text();
    deadline.throwIfAborted();
    return decodeSkirtLiftData(sourceIndex, text);
  }, { signal });
}
