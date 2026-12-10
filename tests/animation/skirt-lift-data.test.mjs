import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { decodeSkirtLiftData, loadSkirtLiftData } from '../../src/animation/skirt-lift-data/index.js';
import { RUNTIME_ASSETS } from '../../src/runtime-assets.js';

const avatar = new URL('avatar.glb', new URL('../../public' + RUNTIME_ASSETS.adult, import.meta.url));
const url = new URL('../../src/animation/skirt-lift-data/motion.txt', import.meta.url);
const text = await readFile(url, 'utf8');
const digest = x => createHash('sha256').update(x).digest('hex');

test('skirt motion rejects a changed bake, missing source and interrupted fetch', async t => {
  const raw = inflateSync(Buffer.from(text, 'base64'));
  assert.equal(digest(raw), '08555a8393569390c159451233fbd68ea3feefa3572b4ae7a3d9e9e9f8a4f3e1');
  raw[raw.length - 1] ^= 1;
  await assert.rejects(decodeSkirtLiftData([], deflateSync(raw).toString('base64')), /Incompatible skirt/);
  await assert.rejects(decodeSkirtLiftData([], text), /Incompatible skirt/);
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  await assert.rejects(loadSkirtLiftData([], AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(loadSkirtLiftData([]), /404/);
});

test('adult Body_1 reproduces all reviewed deltas and interpolates without changing the source',
  { skip: existsSync(avatar) ? false : 'Requires the private adult runtime GLB' }, async t => {
    const bytes = await readFile(avatar);
    const loader = new GLTFLoader().register(() => ({ name: 'geometry_only', loadTexture: async () => new Texture() }));
    const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const { index, attributes } = scene.getObjectByName('Body_1').geometry;
    const original = index.array.slice();
    t.mock.method(globalThis, 'fetch', async (address, { signal }) => {
      assert.equal(address.href, url.href);
      assert.equal(signal.aborted, false);
      return new Response(text);
    });
    const data = await loadSkirtLiftData(index.array);
    assert.deepEqual(index.array, original);
    assert.equal(data.frameCount, 97);
    assert.deepEqual(data.frameIndices, Array.from({ length: 77 }, (_, i) => i + 14));
    const { weights, faces, omit } = data;
    assert.equal(weights.length, 10944);
    assert.equal(faces.length, 15957);
    assert.equal(new Set(omit).size, 3736);
    assert(weights.every(row => row.every(([src, w]) => src < attributes.position.count && w > 0)
      && row.reduce((s, [, w]) => s + w, 0) === 1));
    assert.equal(digest(JSON.stringify([faces, omit, weights])), '24c8a08d760fdcd8c0bf5c2d21f63cb0fefd60a2a851015fe3e2f31ddd7daab1');

    const out = new Float32Array(weights.length * 3);
    const sequence = createHash('sha256');
    for (let f = 0; f < data.frameCount; ++f) {
      assert.equal(data.sample(f, out), out);
      sequence.update(out);
      assert.equal(out.some(Boolean), f >= 15 && f <= 89);
    }
    assert.equal(sequence.digest('hex'), 'c45e3afa081758f15322388f73e964be6b16a69e9b988dce96b26a4dc8678ec1');
    for (const f of [14, 30, 51, 52, 74, 89]) {
      const a = data.sample(f, out).slice(), b = data.sample(f + 1, out).slice();
      data.sample(f + 0.25, out);
      assert(out.every((x, i) => Math.abs(x - (0.75 * a[i] + 0.25 * b[i])) < 2e-8));
    }
    assert.throws(() => data.sample(NaN, out));
    assert.throws(() => data.sample(52, out.subarray(1)));
    const invalid = original.slice();
    invalid[0] ^= 1;
    await assert.rejects(decodeSkirtLiftData(invalid, text), /Incompatible skirt/);
  });
