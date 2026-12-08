import test from 'node:test';
import assert from 'node:assert/strict';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { assertUntinted, companionFixture, compile } from './companion-material-fixture.mjs';

const { fixture, real } = companionFixture('mem');

async function mem() {
  const { root, resources, prepare } = await fixture();
  const source = await prepare();
  assert.equal(source.status, 'ready');
  const part = slot => source.bindings.find(b => b.record.primitive === slot);
  return { root, resources, source, cheeks: part(0), face: part(3), atlas: part(19) };
}

function assertBeautyCheeks({ mesh, sourceMaterial }, visible) {
  assert.equal(mesh.visible, true);
  assert.notEqual(mesh.material, sourceMaterial);
  assert.equal(sourceMaterial.visible, true);
  assert.equal(sourceMaterial.opacity, 1);
  assert.equal(sourceMaterial.transparent, false);
  assert.equal(mesh.material.isMeshBasicMaterial, true);
  assert.equal(mesh.material.visible, visible);
  assert.equal(mesh.material.map, sourceMaterial.map);
  assert.equal(mesh.material.opacity, 1);
  assert.equal(mesh.material.transparent, false);
  assert.equal(mesh.material.depthWrite, true);
  assertUntinted(mesh);
}

test('verified Mem keeps the native cheek patches hidden in beauty at all weights, including zero and fallback', real, async () => {
  const { root, resources, source, cheeks, face, atlas } = await mem();
  const materials = installCompanionMaterials({ id: 'mem', root, resources, renderSource: source, hasStencil: true });
  try {
    assert.equal(materials.faceBlushAvailable, true);
    assert.equal(face.mesh.material.defines.MEM_FACE_BLUSH, 1);
    assert.equal(face.mesh.material.defines.MINI_FACE_BLUSH, undefined);
    const { uniforms, fragmentShader } = compile(face.mesh.material);
    assert.equal(uniforms.uMiniBlushMap, undefined);
    assert.equal(uniforms.uMap.value, face.sourceMaterial.map);
    assert.equal(uniforms.uMemBlushMap.value, atlas.sourceMaterial.map);
    assert.equal(uniforms.uMemBlushMap.value.name, 'bq.png');
    assert.equal(uniforms.uCheekWeight.value, 0);
    assert.match(fragmentShader, /uEmissionPass < \.5 && uCheekWeight > 0\.0\)\s+texel\.rgb = memFaceBlush\([\s\S]+vec3 shaded =/);
    assertBeautyCheeks(cheeks, false);
    for (const weight of [.05, .25, .5, .85, 1, 0, 1]) {
      materials.setFaceBlush(weight);
      assert.equal(uniforms.uCheekWeight.value, weight);
      assertBeautyCheeks(cheeks, false);
    }
    root.traverse(mesh => { if (mesh.isMesh && mesh !== face.mesh) assertUntinted(mesh); });
    for (const pass of ['emission', 'diffusion']) {
      materials.setRenderPass(pass);
      root.traverse(mesh => { if (mesh.isMesh) assertUntinted(mesh); });
      for (const { mesh } of [cheeks, face]) {
        assert.equal(mesh.visible, true);
        assert.equal(mesh.material.visible, true);
        assert.equal(mesh.material.color.getHex(), 0);
        assert.equal(mesh.material.opacity, 1);
        assert.equal(mesh.material.transparent, false);
      }
    }
    materials.setRenderPass('beauty');
    assertBeautyCheeks(cheeks, false);
    for (const [toon, rim] of [[false, true], [true, false], [false, false]]) {
      assert.equal(materials.setFeatures({ toon, rim }), true);
      assertBeautyCheeks(cheeks, false);
    }
    assert.ok(face.mesh.material.isMeshBasicMaterial);
    const basic = compile(face.mesh.material);
    assert.equal(basic.uniforms.uMemBlushMap.value, atlas.sourceMaterial.map);
    assert.equal(basic.uniforms.uCheekWeight, uniforms.uCheekWeight);
    assert.match(basic.fragmentShader, /#include <map_fragment>[\s\S]+diffuseColor\.rgb = memFaceBlush\(/);
    root.traverse(mesh => { if (mesh.isMesh && mesh !== face.mesh) assertUntinted(mesh); });
    for (const weight of [0, .1, .8]) {
      materials.setFaceBlush(weight);
      assert.equal(basic.uniforms.uCheekWeight.value, weight);
      assertBeautyCheeks(cheeks, false);
    }
    materials.useFallback('shader failed');
    assertBeautyCheeks(cheeks, false);
    materials.setFaceBlush(1);
    assert.equal(materials.faceBlushAvailable, false);
    assert.equal(uniforms.uCheekWeight.value, 0);
    assertBeautyCheeks(cheeks, false);
    assertUntinted(face.mesh);
    assert.equal(face.mesh.material.map, face.sourceMaterial.map);
  } finally { materials.dispose(); resources.dispose(); }
});

test('incorrect Mem pins, source primitives or atlas dimensions retain the face and opaque native cheeks', real, async () => {
  const { root, resources, source, cheeks, face, atlas } = await mem();
  const opts = { id: 'mem', root, resources, renderSource: source };
  try {
    for (const [target, key, bad] of [
      [opts, 'id', 'mini-cyrene'], [source, 'modelSha256', 'wrong'], [source, 'sha256', 'wrong'],
      ...[cheeks, face, atlas].flatMap(({ record }) => [
        [record, 'primitive', 99], [record, 'materialName', 'wrong'], [record, 'sourceTextureName', 'wrong'],
        [record, 'role', record.role === 'face' ? 'body' : 'other'], [record, 'vertexCount', 1],
      ]),
      // 颜 and 腮红 share the same 2048² texture. The 512² sprite atlas belongs to biaoq.
      ...[face, atlas].flatMap(({ sourceMaterial: { map } }) => [[map, 'name', 'other.png'], [map.image, 'height', 128]]),
      [atlas.sourceMaterial, 'map', null], [atlas.sourceMaterial.map, 'flipY', true], [atlas.sourceMaterial, 'alphaTest', 0],
      [atlas.mesh.morphTargetDictionary, '脸红', -1], [face.mesh.geometry.attributes.uv, 'count', 100],
    ]) {
      for (const b of source.bindings) b.mesh.material = b.sourceMaterial;
      const original = target[key]; target[key] = bad;
      const materials = installCompanionMaterials(opts);
      try {
        assert.equal(materials.faceBlushAvailable, false, key + ' ' + original);
        assert.equal(materials.getState().status, 'enhanced');
        materials.setFaceBlush(1);
        assert.equal(face.mesh.material.uniforms.uMap.value, face.sourceMaterial.map);
        assertUntinted(face.mesh); assertBeautyCheeks(cheeks, true);
        materials.setFeatures({ toon: false, rim: false });
        assertUntinted(face.mesh); assertBeautyCheeks(cheeks, true);
        materials.useFallback('unverified source');
        assertBeautyCheeks(cheeks, true);
      } finally { materials.dispose(); target[key] = original; }
    }
  } finally { resources.dispose(); }
});
