import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as settle } from 'node:timers/promises';
import { ClampToEdgeWrapping, DoubleSide, MeshBasicMaterial, NoColorSpace, NormalBlending, RepeatWrapping, ShaderLib } from 'three';
import { createCyreneTechniqueMaterials } from '../../src/rendering/cyrene-technique-materials.js';
import { CYRENE_TECHNIQUE_TEXTURES, CYRENE_WAIST_ASSETS } from '../../src/resources/runtime-assets.js';

const allImages = [0, 1, 2, 3, 4, 5, 6];

function batchFixture() {
  const baseUrl = 'http://localhost/assets/cyrene-technique-v1/';
  const abort = new AbortController(), context = Promise.withResolvers();
  const requests = [], decodes = [], waits = [];
  const closed = [];
  const materials = createCyreneTechniqueMaterials({
    baseUrl, signal: abort.signal,
    fetchBytes(url, signal, sha256) {
      requests.push({ url: url.pathname, sha256, signal });
      return Promise.resolve(new ArrayBuffer(1));
    },
    decodeBitmap() {
      const decode = Promise.withResolvers();
      decodes.push(decode);
      return decode.promise;
    },
    beforeMaterials(signal) {
      waits.push(signal);
      return context.promise;
    },
  });
  function finishDecode(index) {
    decodes[index].resolve({ close: () => closed.push(index) });
  }
  return { abort, context, requests, decodes, waits, closed, materials, finishDecode };
}

test('all verified textures decode in parallel before the WebGL context gate; shared atlas closes once', async () => {
  const batch = batchFixture();
  assert.deepEqual(batch.requests.map(({ url, sha256 }) => ({ url, sha256 })), [
    ...Object.values(CYRENE_TECHNIQUE_TEXTURES).map(({ file, sha256 }) => ({ url: '/assets/cyrene-technique-v1/' + file, sha256 })),
    CYRENE_WAIST_ASSETS.effect, CYRENE_WAIST_ASSETS.ramp,
  ]);
  await settle();
  assert.equal(batch.decodes.length, 7);
  for (const index of [2, 1, 4, 0, 5, 3]) batch.finishDecode(index);
  await settle();
  assert.equal(batch.waits.length, 0);
  batch.finishDecode(6);
  await settle();
  assert.equal(batch.waits.length, 1);
  assert.equal(batch.waits[0], batch.requests[0].signal);
  batch.context.resolve();
  const { halo, veil, waist, sequinTextures, dispose } = await batch.materials;
  assert.equal(halo.map.image, veil.map.image);
  assert.equal(waist.material.map, veil.map);
  assert.equal(halo.map.channel, 0);
  assert.equal(veil.map.channel, 1);
  assert.equal(halo.defines.CYRENE_TECHNIQUE, 1);
  assert.equal(veil.defines.CYRENE_TECHNIQUE, 1);
  const shader = { ...ShaderLib.basic, uniforms: {} };
  waist.material.onBeforeCompile(shader);
  const effect = shader.uniforms.uEffect.value, ramp = shader.uniforms.uRamp.value;
  for (const [texture, wrapping] of [[effect, RepeatWrapping], [ramp, ClampToEdgeWrapping]]) {
    assert.equal(texture.wrapS, wrapping);
    assert.equal(texture.wrapT, wrapping);
    assert.equal(texture.colorSpace, NoColorSpace);
    assert.equal(texture.flipY, false);
  }
  const items = [halo, veil, waist.material, halo.map, veil.map, effect, ramp, ...Object.values(sequinTextures)];
  const disposed = new Map(items.map(item => [item, 0]));
  assert.equal(disposed.size, 11);
  for (const item of items) item.addEventListener('dispose', () => disposed.set(item, disposed.get(item) + 1));
  dispose(); dispose();
  assert.ok([...disposed.values()].every(count => count === 1));
  assert.deepEqual(batch.closed.sort(), allImages);
});

test('halo and veil switch linear bloom via uniforms without changing their shader programs', async t => {
  const batch = batchFixture();
  await settle();
  for (const index of batch.decodes.keys()) batch.finishDecode(index);
  batch.context.resolve();
  const { halo, veil, waist, setRenderState, dispose } = await batch.materials;
  t.after(dispose);
  assert.equal(halo.name, 'Cyrene_00_Mat_Deco_D');
  assert.equal(veil.name, 'Eff_Avatar_Cyrene_00_Deco_Effect_02');
  assert.equal(halo.depthWrite, true);
  assert.equal(waist.material.name, 'Eff_Avatar_Cyrene_00_Deco_Effect_01');
  for (const surface of [veil, waist.material]) {
    assert.equal(surface.depthWrite, false);
    assert.equal(surface.transparent, true);
    assert.equal(surface.blending, NormalBlending);
    assert.equal(surface.forceSinglePass, true);
  }
  const programs = () => [halo, veil, waist.material].map(material => [material.customProgramCacheKey(), material.version]);
  const initial = programs();
  const basic = new MeshBasicMaterial();
  assert.equal(new Set([...initial.map(([key]) => key), basic.customProgramCacheKey()]).size, 4);
  function compile(material) {
    assert.ok(material.isMeshBasicMaterial);
    assert.notEqual(material.customProgramCacheKey, basic.customProgramCacheKey);
    assert.equal(material.alphaTest, .021);
    assert.equal(material.side, DoubleSide);
    assert.equal(material.depthTest, true);
    assert.deepEqual(material.defines, { CYRENE_TECHNIQUE: 1 });
    const shader = { ...ShaderLib.basic, uniforms: {} };
    material.onBeforeCompile(shader);
    const map = shader.fragmentShader.indexOf('#include <map_fragment>');
    const start = shader.fragmentShader.indexOf('#include <color_fragment>');
    const end = shader.fragmentShader.indexOf('#include <alphatest_fragment>');
    assert.ok(map >= 0 && start > map && end > start);
    const branch = shader.fragmentShader.slice(start, end);
    assert.match(branch, /uEmissionPass\s*>\s*0\.5/u);
    if (material === halo) {
      assert.match(shader.vertexShader, /vHaloEdge\s*=/u);
      assert.match(branch, /diffuseColor\.rgb\s*\*=\s*uHaloEmission/u);
      assert.match(branch, /uHaloBrightCore.*mix\(.*vHaloEdge/su);
    } else if (material === waist.material) {
      assert.match(branch, /texture2D\(uEffect,/u);
      assert.match(branch, /texture2D\(uRamp,/u);
      assert.match(branch, /clothBloom/u);
    } else {
      assert.match(branch, /diffuseColor\.rgb\s*\*=\s*uVeilEmission/u);
    }
    return shader.uniforms;
  }
  const ring = compile(halo), cloth = compile(veil), tail = compile(waist.material);
  assert.equal(ring.uEmissionPass, cloth.uEmissionPass);
  function check(emissionPass, enabled) {
    assert.equal(ring.uEmissionPass.value, Number(emissionPass));
    assert.equal(cloth.uEmissionPass.value, Number(emissionPass));
    assert.equal(tail.uEmissionPass.value, Number(emissionPass));
    assert.equal(waist.material.visible, !emissionPass || enabled);
    assert.equal(ring.uHaloBrightCore.value, enabled ? 1.15 : 1);
    assert.ok(Math.abs(ring.uHaloEmission.value - (enabled ? 1.05 : 0)) < 1e-10);
    assert.ok(Math.abs(cloth.uVeilEmission.value - (enabled ? .45 : 0)) < 1e-10);
    assert.deepEqual(programs(), initial);
  }
  setRenderState('beauty'); check(false, true);
  setRenderState('emission'); check(true, true);
  setRenderState('emission', false); check(true, false);
  // New programs after a context restore also observe subsequent updates.
  assert.equal(compile(halo).uHaloBrightCore, ring.uHaloBrightCore);
  assert.equal(compile(veil).uVeilEmission, cloth.uVeilEmission);
  waist.setTime(1.45);
  assert.equal(compile(waist.material).uSeconds, tail.uSeconds);
  assert.equal(tail.uSeconds.value, 1.45);
  setRenderState('beauty', false); check(false, false);
  setRenderState('beauty', true); check(false, true);
});

test('a decoder failure cancels sibling requests and closes completed and late bitmaps', async () => {
  const batch = batchFixture();
  await settle();
  batch.finishDecode(0);
  await settle();
  batch.decodes[5].reject(new Error('decode failed'));
  await assert.rejects(batch.materials, /decode failed/u);
  assert.deepEqual(batch.closed, [0]);
  assert.ok(batch.requests.every(({ signal }) => signal.aborted));
  for (const index of [1, 2, 3, 4, 6]) batch.finishDecode(index);
  await settle();
  assert.deepEqual(batch.closed, [0, 1, 2, 3, 4, 6]);
  assert.equal(batch.waits.length, 0);
});

test('cancelling while waiting for context immediately closes all decoded bitmaps', async () => {
  const batch = batchFixture();
  await settle();
  for (const index of batch.decodes.keys()) batch.finishDecode(index);
  await settle();
  assert.equal(batch.waits.length, 1);
  batch.abort.abort();
  assert.deepEqual(batch.closed, allImages);
  batch.context.resolve();
  await assert.rejects(batch.materials, { name: 'AbortError' });
  assert.deepEqual(batch.closed, allImages);
});
