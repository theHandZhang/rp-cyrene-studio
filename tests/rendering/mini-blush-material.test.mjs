import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { fixture, real } from './mini-material-fixture.mjs';

function compile(material) {
  const { vertexShader, fragmentShader, uniforms } = material.isShaderMaterial ? material : THREE.ShaderLib.basic;
  const shader = { vertexShader, fragmentShader, uniforms: { ...uniforms } };
  material.onBeforeCompile(shader);
  return shader;
}

function assertUntinted(mesh) {
  const { uniforms } = compile(mesh.material);
  assert.equal(mesh.material.defines?.MINI_FACE_BLUSH, undefined, mesh.name);
  assert.equal(uniforms.uCheekWeight, undefined, mesh.name);
  assert.equal(uniforms.uMiniBlushMap, undefined, mesh.name);
}

test('mini samples the transparent twin only on 颜, before lighting and in the unlit beauty variant', real, async () => {
  const { root, resources, prepare } = await fixture();
  const renderSource = await prepare();
  const face = renderSource.bindings.find(b => b.record.materialName === '颜');
  const twin = renderSource.bindings.find(b => b.record.materialName === '颜+');
  const materials = installCompanionMaterials({ id: 'mini-cyrene', root, resources, renderSource, hasStencil: true });
  try {
    assert.equal(materials.faceBlushAvailable, true);
    assert.equal(twin.mesh.visible, false);
    assert.equal(twin.mesh.material.opacity, 0);
    assert.equal(face.mesh.material.defines.MINI_FACE_BLUSH, 1);
    const { uniforms, fragmentShader } = compile(face.mesh.material);
    assert.equal(uniforms.uMap.value, face.sourceMaterial.map);
    assert.equal(uniforms.uMiniBlushMap.value, twin.sourceMaterial.map);
    assert.equal(uniforms.uCheekWeight.value, 0);
    assert.match(fragmentShader, /uEmissionPass < \.5 && uCheekWeight > 0\.0/);
    assert.match(fragmentShader, /texel\.rgb = miniFaceBlush\([\s\S]+shaded = miniFaceFill\(/);
    assert.doesNotMatch(fragmentShader, /vCheekBind/);
    for (const weight of [.25, .5, .75, 1, 0, .85]) {
      materials.setFaceBlush(weight);
      assert.equal(uniforms.uCheekWeight.value, weight);
    }
    root.traverse(mesh => { if (mesh.isMesh && mesh !== face.mesh) assertUntinted(mesh); });
    for (const pass of ['emission', 'diffusion']) {
      materials.setRenderPass(pass);
      assertUntinted(face.mesh);
      assert.equal(face.mesh.material.color.getHex(), 0);
      assert.equal(twin.mesh.material.opacity, 0);
    }
    materials.setRenderPass('beauty');
    assert.equal(materials.setFeatures({ toon: false, rim: false }), true);
    assert.ok(face.mesh.material.isMeshBasicMaterial);
    const basic = compile(face.mesh.material);
    assert.match(basic.fragmentShader, /#include <map_fragment>[\s\S]+uCheekWeight > 0\.0\) diffuseColor\.rgb = miniFaceBlush\(/);
    assert.equal(basic.uniforms.uMiniBlushMap.value, twin.sourceMaterial.map);
    assert.equal(basic.uniforms.uCheekWeight, uniforms.uCheekWeight);
    assert.equal(twin.mesh.material.opacity, 0);
    materials.useFallback('shader failed');
    materials.setFaceBlush(1);
    assert.equal(uniforms.uCheekWeight.value, 0);
    assert.equal(materials.faceBlushAvailable, false);
    assertUntinted(face.mesh);
    assert.equal(face.mesh.material.map, face.sourceMaterial.map);
    assert.equal(twin.mesh.material.opacity, 0);
  } finally { materials.dispose(); resources.dispose(); }
});

test('invalid mini identity, texture or topology disables only blush and keeps the original face atlas', real, async () => {
  const { root, resources, prepare } = await fixture();
  const source = await prepare();
  const face = source.bindings.find(b => b.record.materialName === '颜');
  const twin = source.bindings.find(b => b.record.materialName === '颜+');
  const { record, sourceMaterial, mesh } = twin, { map } = sourceMaterial;
  const { attributes, index } = mesh.geometry;
  try {
    for (const [target, key, bad] of [
      [source, 'modelSha256', 'wrong'], [source, 'sha256', 'wrong'],
      [source, 'bindings', source.bindings.filter(b => b !== twin)],
      [record, 'primitive', 99], [record, 'materialName', 'other'], [record, 'role', 'other'], [record, 'indicesSha256', 'wrong'],
      [sourceMaterial, 'opacity', .4], [sourceMaterial, 'map', null], [map, 'name', 'other'], [map, 'flipY', true],
      [map.image, 'width', 512], [map.offset, 'x', .1], [attributes.position.array, 0, attributes.position.array[0] + .01],
      [attributes.uv.array, 0, attributes.uv.array[0] + .01], [index.array, 0, index.array[0] + 1],
    ]) {
      // Restore the actual GLTFLoader materials before each fresh installation.
      for (const binding of source.bindings) binding.mesh.material = binding.sourceMaterial;
      twin.mesh.visible = true;
      const original = target[key]; target[key] = bad;
      const materials = installCompanionMaterials({ id: 'mini-cyrene', root, resources, renderSource: source });
      try {
        assert.equal(materials.faceBlushAvailable, false, String(key));
        assert.equal(twin.mesh.visible, false);
        assert.equal(materials.getState().status, 'enhanced');
        assert.equal(face.mesh.material.uniforms.uMap.value, face.sourceMaterial.map);
        materials.setFaceBlush(1); assertUntinted(face.mesh);
        materials.setFeatures({ toon: false, rim: false }); assertUntinted(face.mesh);
        assert.equal(face.mesh.material.map, face.sourceMaterial.map);
      } finally { materials.dispose(); target[key] = original; }
    }
  } finally { resources.dispose(); }
});

test('only Mem keeps its bind-space cheek multiplier on both 颜 and 腮红', () => {
  for (const id of ['mem', 'mini-cyrene']) {
    const root = new THREE.Group(), resources = createGltfResourceOwner();
    const bindings = ['颜', '腮红'].map((materialName, i) => {
      const sourceMaterial = new THREE.MeshBasicMaterial({ name: materialName });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), sourceMaterial); root.add(mesh);
      const record = { materialName, role: i ? 'effect' : 'face', edgeScale: [1, 1, 1, 1] };
      return { mesh, sourceMaterial, record };
    });
    resources.collect(root);
    const materials = installCompanionMaterials({ id, root, resources, renderSource: { status: 'ready', bindings } });
    try {
      assert.equal(materials.faceBlushAvailable, id === 'mem');
      materials.setFaceBlush(.7);
      for (const { mesh } of bindings) {
        if (id !== 'mem') { assertUntinted(mesh); continue; }
        const shader = compile(mesh.material);
        assert.equal(shader.uniforms.uCheekWeight.value, .7);
        assert.equal(shader.uniforms.uMiniBlushMap, undefined);
        assert.match(shader.vertexShader, /vCheekBind = position/);
        assert.match(shader.fragmentShader, /gl_FragColor\.rgb \*= mix\(.+uCheekWeight \* mask\)/);
      }
    } finally { materials.dispose(); resources.dispose(); }
  }
});
