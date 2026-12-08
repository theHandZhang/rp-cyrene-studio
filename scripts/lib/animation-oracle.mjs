// QA-only scalar oracle. No viewer/controller/Three sampler is imported.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const widths = { SCALAR: 1, VEC3: 3, VEC4: 4 };
const props = { translation: 'position', rotation: 'quaternion', scale: 'scale' };
const unit = q => { const norm = Math.hypot(...q); assert.ok(norm > 1e-12); return q.map(x => x / norm); };
export function quaternionSlerp(a, b, t) {
  a = unit(a); b = unit(b);
  let dot = a.reduce((sum, x, i) => sum + x * b[i], 0);
  if (dot < 0) { b = b.map(x => -x); dot = -dot; }
  if (dot > 1 - 1e-10) return unit(a.map((x, i) => x * (1 - t) + b[i] * t));
  const angle = Math.acos(Math.min(1, dot)), divisor = Math.sin(angle);
  return unit(a.map((x, i) => (x * Math.sin((1 - t) * angle) + b[i] * Math.sin(t * angle)) / divisor));
}
export class RawAnimationGLB {
  constructor(bytes) {
    assert.equal(bytes.readUInt32LE(0), 0x46546c67); assert.equal(bytes.readUInt32LE(4), 2); assert.equal(bytes.readUInt32LE(8), bytes.length);
    for (let offset = 12; offset < bytes.length;) {
      const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4), data = bytes.subarray(offset + 8, offset + 8 + length);
      if (type === 0x4e4f534a) this.doc = JSON.parse(data.toString('utf8'));
      if (type === 0x004e4942) this.bin = data;
      offset += 8 + length;
    }
    assert.ok(this.doc && this.bin); this.cache = new Map();
    this.clips = new Map(this.doc.animations.map(a => [a.name, a])); assert.equal(this.clips.size, this.doc.animations.length);
  }
  accessor(index) {
    if (this.cache.has(index)) return this.cache.get(index);
    const a = this.doc.accessors[index], view = this.doc.bufferViews[a.bufferView], width = widths[a.type];
    assert.equal(a.componentType, 5126); assert.ok(width && !a.normalized && !a.sparse); assert.equal(view.buffer, 0);
    const offset = (view.byteOffset || 0) + (a.byteOffset || 0), stride = view.byteStride || width * 4;
    const rows = Array.from({ length: a.count }, (_, row) => Array.from({ length: width }, (_, col) => this.bin.readFloatLE(offset + row * stride + col * 4)));
    assert.ok(rows.flat().every(Number.isFinite)); this.cache.set(index, rows); return rows;
  }
  sample(name, time, mask) {
    const clip = this.clips.get(name); assert.ok(clip, `Missing independent source clip ${name}`);
    const result = {}, allowed = mask ? new Set(mask) : null;
    for (const channel of clip.channels) {
      const node = this.doc.nodes[channel.target.node].name, prop = props[channel.target.path];
      if (allowed && !allowed.has(node)) continue;
      assert.ok(prop); const sampler = clip.samplers[channel.sampler], times = this.accessor(sampler.input).map(r => r[0]), values = this.accessor(sampler.output);
      const interpolation = sampler.interpolation || 'LINEAR'; assert.ok(['LINEAR', 'STEP'].includes(interpolation));
      let lo = 0, hi = times.length - 1;
      while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (times[mid] <= time) lo = mid; else hi = mid - 1; }
      const end = Math.min(lo + 1, times.length - 1), alpha = end === lo || interpolation === 'STEP' ? 0 : Math.max(0, Math.min(1, (time - times[lo]) / (times[end] - times[lo])));
      const value = prop === 'quaternion' ? quaternionSlerp(values[lo], values[end], alpha) : values[lo].map((x, i) => x * (1 - alpha) + values[end][i] * alpha);
      result[node] ??= {}; assert.ok(!Object.hasOwn(result[node], prop), `Duplicate oracle channel ${node}.${prop}`); result[node][prop] = value;
    }
    if (allowed) assert.deepEqual(Object.keys(result).sort(), [...allowed].sort());
    for (const value of Object.values(result)) assert.deepEqual(Object.keys(value).sort(), ['position', 'quaternion', 'scale']);
    return result;
  }
}
export function mixFacePoses(neutral, target, weight) {
  return Object.fromEntries(Object.entries(neutral).map(([name, pose]) => [name, Object.fromEntries(Object.entries(pose).map(([prop, a]) => {
    const b = target[name][prop], sign = prop === 'quaternion' && a.reduce((sum, x, i) => sum + x * b[i], 0) < 0 ? -1 : 1;
    const value = a.map((x, i) => x * (1 - weight) + b[i] * weight * sign);
    return [prop, prop === 'quaternion' ? unit(value) : value];
  }))]));
}
export function poseError(actual, expected) {
  let error = 0;
  for (const [name, pose] of Object.entries(expected)) for (const [prop, value] of Object.entries(pose)) {
    const observed = actual[name]?.[prop]; assert.equal(observed?.length, value.length, `Missing actual channel ${name}.${prop}`);
    const sign = prop === 'quaternion' && value.reduce((sum, x, i) => sum + x * observed[i], 0) < 0 ? -1 : 1;
    for (let i = 0; i < value.length; i++) error = Math.max(error, Math.abs(observed[i] * sign - value[i]));
  }
  return error;
}
export async function loadAnimationOracle(manifestUrl) {
  const response = await fetch(manifestUrl); assert.ok(response.ok); const manifest = await response.json();
  async function load(file, hash) {
    const response = await fetch(new URL(file, manifestUrl)); assert.ok(response.ok); const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash); return new RawAnimationGLB(bytes);
  }
  const model = await load(manifest.model, manifest.animationLibrary.baseModelSha256), library = await load(manifest.animationLibrary.file, manifest.animationLibrary.sha256);
  assert.ok([...model.clips.keys()].every(name => !library.clips.has(name)));
  return { manifest, model, library,
    face: id => (model.clips.has(manifest.animations.poses[id]) ? model : library).sample(manifest.animations.poses[id], 0, manifest.faceBoneNames),
  };
}
