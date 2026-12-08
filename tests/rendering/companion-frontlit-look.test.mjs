import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COMPANION_FRONTLIT_LOOK, companionFrontlitGLSL } from '../../src/rendering/companion-frontlit-look.js';
import { CYRENE_FRONTLIT_LOOK, cyreneFrontlitGLSL } from '../../src/rendering/cyrene-frontlit-look.js';
import { COMPANION_SCREENSHOT_LOOK, companionScreenshotRole, companionScreenshotRoleValue } from '../../src/rendering/companion-screenshot-look.js';
import { COMPANION_RENDER_SOURCES } from '../../src/resources/companion-render-source.js';
import { COMPANION_RENDER_DEFAULTS, validCompanionFeatures } from '../../src/rendering/companion-render-policy.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';

const records = {
  'mini-cyrene': [['髪', 'hair'], ['髪+', 'hair'], ['颜', 'face'], ['肌', 'body'], ['肌衣2', 'body'], ['衣1', 'body'], ['衣金属', 'body'], ['目', 'eye'], ['眉', 'feature'], ['颜+', 'effect']],
  mem: [['颜', 'face'], ['躯体', 'body'], ['衣', 'body'], ['下摆+', 'body'], ['宝石', 'body'], ['头饰', 'body'], ['眉睫', 'feature'], ['目', 'eye'], ['腮红', 'effect']],
};
function fixture(id, options = {}) {
  const root = new THREE.Group(), head = new THREE.Bone(), resources = createGltfResourceOwner(), meshes = [], bindings = [];
  head.name = '頭'; root.add(head);
  for (const [materialName, role] of records[id]) {
    const material = new THREE.MeshBasicMaterial({ color: 0xf0d8db, transparent: options.transparent ?? false }); material.name = materialName;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); root.add(mesh); meshes.push(mesh);
    bindings.push({ mesh, record: { materialName, role, edgeEnabled: true, edgeSize: .618, edgeColor: [0, 0, 0, 1], edgeScale: Array(mesh.geometry.attributes.position.count).fill(1), bloomEligible: false } });
  }
  resources.collect(root);
  const renderSource = { status: 'ready', sha256: COMPANION_RENDER_SOURCES[id].sha256, bindings, ...options.source };
  const materials = installCompanionMaterials({ id, root, resources, renderSource, hasStencil: true });
  return { root, head, meshes, materials, renderSource, dispose() { materials.dispose(); resources.dispose(); } };
}

test('autumn companion recipe is frozen, separately identified and does not broaden the adult identity', () => {
  assert.ok(Object.isFrozen(COMPANION_FRONTLIT_LOOK)); assert.ok(Object.isFrozen(COMPANION_FRONTLIT_LOOK.furTint));
  assert.ok(Object.isFrozen(COMPANION_FRONTLIT_LOOK.characters));
  assert.deepEqual(COMPANION_FRONTLIT_LOOK.characters, ['mini-cyrene', 'mem']);
  assert.deepEqual(CYRENE_FRONTLIT_LOOK.characters, ['cyrene']);
  assert.equal(COMPANION_FRONTLIT_LOOK.sourceLook, CYRENE_FRONTLIT_LOOK.sharedPaletteId);
  assert.equal(COMPANION_FRONTLIT_LOOK.sourceLook, 'cyrene-autumn-frontlit-v2-soft-light', 'Adult v3 does not retarget the accepted companion recipe');
  assert.match(COMPANION_FRONTLIT_LOOK.policy, /not independently recovered/);
  assert.match(COMPANION_FRONTLIT_LOOK.policy, /no borrowed adult geometry\/masks/);
  assert.equal(COMPANION_RENDER_DEFAULTS.frontlitReference, false);
  assert.equal(validCompanionFeatures({ frontlitReference: true }), true);
});

test('companion shader reuses palette functions but keeps Mem fur out of human skin and all optical passes', () => {
  assert.ok(companionFrontlitGLSL.includes(cyreneFrontlitGLSL));
  const adapter = companionFrontlitGLSL.split('vec3 companionFrontlitColor')[1];
  assert.match(adapter, /cyreneFrontlitFace\(base \* faceLight, base\)/);
  assert.match(adapter, /cyreneFrontlitHair\(base, normalView, lightView\)/);
  assert.match(adapter, /companionClothWeight\(base\)/);
  const fur = adapter.split('if (uScreenshotRole == 5.0)')[1];
  assert.match(fur, /cyreneFrontlitHighlight\(base \* vec3/);
  assert.doesNotMatch(fur, /Skin|Face|referenceSkinWeight|normalView|lightView/);
  assert.doesNotMatch(companionFrontlitGLSL, /gl_FragColor|gl_FragDepth|sampler2D|discard|gl_FragCoord/);
});

for (const id of Object.keys(records)) {
  test(`${id}: default stays warm and only exact source roles receive the optional autumn uniform`, () => {
    const f = fixture(id);
    try {
      const state = f.materials.getState();
      assert.equal(state.frontlitReference.enabled, false); assert.equal(state.available.frontlitReference, true);
      assert.equal(state.screenshotReference.enabled, true); assert.equal(state.referenceLighting.id, COMPANION_SCREENSHOT_LOOK.id);
      assert.equal(f.materials.getViewState().features.frontlitReference, false);
      assert.equal(f.materials.getViewState().available.frontlitReference, true);
      assert.ok(f.meshes.filter(m => m.material.uniforms).every(m => m.material.uniforms.uFrontlitReference.value === 0));
      assert.equal(f.materials.setFeatures({ frontlitReference: true }), true);
      for (const [i, mesh] of f.meshes.entries()) {
        const [materialName, role] = records[id][i], expected = companionScreenshotRole(id, { materialName, role }, f.renderSource);
        if (mesh.material.uniforms) {
          assert.equal(mesh.material.uniforms.uFrontlitReference.value, expected ? 1 : 0, materialName);
          assert.equal(mesh.material.uniforms.uScreenshotRole.value, companionScreenshotRoleValue(expected));
        } else assert.equal(expected, null, materialName);
      }
      const autumn = f.materials.getState();
      assert.equal(autumn.frontlitReference.id, COMPANION_FRONTLIT_LOOK.id); assert.equal(autumn.frontlitReference.enabled, true);
      assert.equal(autumn.screenshotReference.enabled, false); assert.equal(autumn.referenceLighting.id, COMPANION_FRONTLIT_LOOK.id);
      assert.equal(f.materials.getLightingState().profile, 'reference');
      assert.equal(autumn.hairLighting.active, id === 'mini-cyrene');
      assert.equal(autumn.frontlitReference.furLighting, id === 'mem' ? 'texture-only' : null);
      f.materials.setFeatures({ frontlitReference: false }); assert.deepEqual(f.materials.getState(), state);
    } finally { f.dispose(); }
  });

  test(`${id}: toon and both reference masters gate autumn without discarding its request`, () => {
    const f = fixture(id);
    try {
      for (const key of ['toon', 'referenceLighting', 'screenshotReference']) {
        assert.equal(f.materials.setFeatures({ frontlitReference: true, [key]: false }), true);
        assert.equal(f.materials.getState().frontlitReference.enabled, false);
        assert.equal(f.materials.getState().features.frontlitReference, true);
        assert.ok(f.meshes.filter(m => m.material.uniforms).every(m => m.material.uniforms.uFrontlitReference.value === 0));
        f.materials.setFeatures({ [key]: true }); assert.equal(f.materials.getState().frontlitReference.enabled, true);
      }
      f.materials.useFallback('injected'); assert.equal(f.materials.getState().frontlitReference.enabled, false);
      assert.equal(f.materials.setFeatures({ frontlitReference: true }), false);
      assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial));
    } finally { f.dispose(); }
  });

  test(`${id}: optional palette preserves geometry, transforms, light, outlines, coverage and black optical passes`, () => {
    const f = fixture(id);
    try {
      f.materials.setLighting({ azimuth: 74, color: '#e0c0ff', intensity: .9 });
      const snapshot = () => ({ light: f.materials.getLightingState(), head: f.head.toJSON(),
        meshes: f.meshes.map(m => ({ geometry: m.geometry.uuid, position: [...m.geometry.attributes.position.array], uv: [...m.geometry.attributes.uv.array],
          normal: [...m.geometry.attributes.normal.array], matrix: m.matrix.toArray(), opacity: m.material.opacity, side: m.material.side,
          transparent: m.material.transparent, depthTest: m.material.depthTest, depthWrite: m.material.depthWrite, stencil: m.material.stencilRef,
          outlines: m.children.map(n => ({ geometry: n.geometry.uuid, fragment: n.material.fragmentShader, width: n.material.uniforms?.uWidthPixels?.value, visible: n.visible })) })) });
      const before = snapshot();
      for (const enabled of [true, false, true]) { f.materials.setFeatures({ frontlitReference: enabled }); assert.deepEqual(snapshot(), before); }
      for (const pass of ['emission', 'diffusion']) {
        f.materials.setRenderPass(pass);
        assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial && m.material.color.getHex() === 0 && m.material.depthWrite));
        assert.ok(f.meshes.flatMap(m => m.children).every(m => !m.visible));
      }
      assert.equal(f.materials.getEmissionState().enabled, false); assert.equal(f.materials.getSurfaceDiffusionState, undefined);
      f.materials.setRenderPass('beauty'); assert.deepEqual(snapshot(), before);
      f.materials.dispose(); assert.equal(f.materials.getState().frontlitReference.enabled, false);
    } finally { f.dispose(); }
  });

  test(`${id}: unverified identities and transparent materials reject the whole new palette patch`, () => {
    for (const options of [{ source: { sha256: 'bad' } }, { source: { status: 'fallback' } }, { transparent: true }]) {
      const f = fixture(id, options);
      try {
        const before = f.materials.getState().features;
        assert.equal(f.materials.getState().available.frontlitReference, false);
        assert.equal(f.materials.setFeatures({ rim: false, frontlitReference: true }), false);
        assert.deepEqual(f.materials.getState().features, before); assert.equal(f.materials.getState().frontlitReference.enabled, false);
      } finally { f.dispose(); }
    }
  });
}

test('autumn invalid/mixed patches remain atomic and never evaluate property getters', () => {
  const f = fixture('mem'); let accessed = false;
  try {
    const before = f.materials.getState();
    for (const patch of [{ frontlitReference: 1 }, { frontlitReference: true, unknown: false }, { frontlitReference: true, emission: true },
      { rim: false, get frontlitReference() { accessed = true; return true; } }]) {
      assert.equal(f.materials.setFeatures(patch), false); assert.deepEqual(f.materials.getState(), before);
    }
    assert.equal(accessed, false);
  } finally { f.dispose(); }
});
