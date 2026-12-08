import test from 'node:test';
import assert from 'node:assert/strict';
import { RawAnimationGLB, quaternionSlerp, mixFacePoses, poseError } from '../../scripts/lib/animation-oracle.mjs';
const near = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);
const pose = (x, q = [0, 0, 0, 1]) => ({ bone: { position: [x, 0, 0], quaternion: q, scale: [1, 1, 1] } });

test('raw animation oracle uses shortest-arc quaternion interpolation and equivalent signs', () => {
  const end = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
  const a = quaternionSlerp([0, 0, 0, 1], end, .5), b = quaternionSlerp([0, 0, 0, -1], end, .5);
  near(a[2], Math.sin(Math.PI / 8)); near(a[3], Math.cos(Math.PI / 8));
  near(poseError(pose(0, a), pose(0, b)), 0);
});

test('raw face oracle verifies real forty-percent transforms and detects a stale face', () => {
  const expected = mixFacePoses(pose(1), pose(3, [0, 0, Math.SQRT1_2, Math.SQRT1_2]), .4);
  near(expected.bone.position[0], 1.8); near(Math.hypot(...expected.bone.quaternion), 1);
  near(poseError(expected, expected), 0); assert.ok(poseError(pose(1), expected) > .79);
  assert.throws(() => poseError({}, expected), /Missing actual channel/);
});

function fixture() {
  const binary = Buffer.alloc(88), arrays = [[0, 1], [0, 0, 0, 2, 4, 6], [0, 0, 0, 1, 0, 0, 1, 0], [1, 1, 1, 2, 2, 2]];
  const views = [], accessors = []; let offset = 0;
  for (const [i, values] of arrays.entries()) {
    views.push({ buffer: 0, byteOffset: offset, byteLength: values.length * 4 });
    accessors.push({ bufferView: i, componentType: 5126, count: 2, type: ['SCALAR', 'VEC3', 'VEC4', 'VEC3'][i] });
    for (const value of values) { binary.writeFloatLE(value, offset); offset += 4; }
  }
  const doc = { asset: { version: '2.0' }, nodes: [{ name: 'bone' }], buffers: [{ byteLength: binary.length }], bufferViews: views, accessors,
    animations: [{ name: 'sample', channels: ['translation', 'rotation', 'scale'].map((path, i) => ({ sampler: i, target: { node: 0, path } })), samplers: [1, 2, 3].map(output => ({ input: 0, output, interpolation: 'LINEAR' })) }] };
  const text = Buffer.from(JSON.stringify(doc)), json = Buffer.alloc(Math.ceil(text.length / 4) * 4, 0x20); text.copy(json);
  const bytes = Buffer.alloc(12 + 8 + json.length + 8 + binary.length);
  [0x46546c67, 2, bytes.length, json.length, 0x4e4f534a].forEach((n, i) => bytes.writeUInt32LE(n, i * 4)); json.copy(bytes, 20);
  bytes.writeUInt32LE(binary.length, 20 + json.length); bytes.writeUInt32LE(0x004e4942, 24 + json.length); binary.copy(bytes, 28 + json.length);
  return bytes;
}

test('raw GLB sampling reads actual channel bytes, interpolates and rejects missing masks', () => {
  const glb = new RawAnimationGLB(fixture()), sample = glb.sample('sample', .5, ['bone']);
  assert.deepEqual(sample.bone.position, [1, 2, 3]); assert.deepEqual(sample.bone.scale, [1.5, 1.5, 1.5]);
  near(sample.bone.quaternion[2], Math.SQRT1_2); near(sample.bone.quaternion[3], Math.SQRT1_2);
  assert.deepEqual(glb.sample('sample', 2).bone.position, [2, 4, 6]);
  assert.throws(() => glb.sample('sample', 0, ['missing'])); assert.throws(() => glb.sample('wrong', 0));
  const bytes = fixture(); bytes.writeUInt32LE(0, 0); assert.throws(() => new RawAnimationGLB(bytes));
});
