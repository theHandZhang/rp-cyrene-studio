import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COMPANION_SCREENSHOT_LOOK, companionScreenshotRole, companionScreenshotRoleValue, companionScreenshotGLSL } from '../../src/rendering/companion-screenshot-look.js';
import { CYRENE_SCREENSHOT_LOOK, cyreneScreenshotGLSL } from '../../src/rendering/cyrene-screenshot-look.js';
import { COMPANION_RENDER_SOURCES } from '../../src/resources/companion-render-source.js';
import { COMPANION_RENDER_DEFAULTS, validCompanionFeatures } from '../../src/rendering/companion-render-policy.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';

const records = {
  'mini-cyrene': [['髪', 'hair'], ['髪+', 'hair'], ['颜', 'face'], ['肌', 'body'], ['衣1', 'body'], ['肩領+', 'body'], ['衣金属', 'body'], ['腰飾金', 'body'], ['目', 'eye'], ['眉', 'feature'], ['颜+', 'effect']],
  mem: [['颜', 'face'], ['躯体', 'body'], ['衣', 'body'], ['下摆+', 'body'], ['衣金属', 'body'], ['宝石', 'body'], ['头饰', 'body'], ['眉睫', 'feature'], ['目', 'eye'], ['腮红', 'effect']],
};
const source = id => ({ status: 'ready', sha256: COMPANION_RENDER_SOURCES[id].sha256 });
function fixture(id, options = {}) {
  const root = new THREE.Group(), resources = createGltfResourceOwner(), meshes = [], bindings = [];
  for (const [materialName, role] of records[id]) {
    const material = new THREE.MeshBasicMaterial({ color: 0xf0d8db, transparent: options.transparent ?? false }); material.name = materialName;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); root.add(mesh); meshes.push(mesh);
    bindings.push({ mesh, record: { materialName, role, edgeEnabled: false, edgeSize: 0, edgeScale: Array(mesh.geometry.attributes.position.count).fill(1), bloomEligible: false } });
  }
  resources.collect(root);
  const renderSource = { ...source(id), bindings, ...options.source };
  const materials = installCompanionMaterials({ id, root, resources, renderSource });
  return { meshes, materials, dispose() { materials.dispose(); resources.dispose(); } };
}

test('companion adaptation shares the final adult functions/gains without broadening its source whitelist', () => {
  assert.ok(Object.isFrozen(COMPANION_SCREENSHOT_LOOK)); assert.ok(Object.isFrozen(COMPANION_SCREENSHOT_LOOK.characters));
  assert.equal(COMPANION_SCREENSHOT_LOOK.sourceLook, CYRENE_SCREENSHOT_LOOK.id);
  assert.equal(COMPANION_SCREENSHOT_LOOK.hairBrightness, 1.06); assert.equal(COMPANION_SCREENSHOT_LOOK.skinBrightness, 1.16);
  assert.deepEqual(CYRENE_SCREENSHOT_LOOK.characters, ['cyrene']);
  assert.ok(companionScreenshotGLSL.includes(cyreneScreenshotGLSL));
  assert.match(companionScreenshotGLSL, /cyreneScreenshotFabric\(base, vec3\(1\.0\), band\)/);
  assert.doesNotMatch(companionScreenshotGLSL, /gl_FragDepth|gl_FragColor|texture2D|discard/);
});
test('new material classification requires the exact verified sidecar, name and role', () => {
  const expected = { 'mini-cyrene': ['hair', 'hair', 'face', 'skin', 'cloth', 'cloth', null, null, null, null, null],
    mem: ['fur', 'fur', 'cloth', 'cloth', null, null, null, null, null, null] };
  for (const id of Object.keys(records)) {
    assert.deepEqual(records[id].map(([materialName, role]) => companionScreenshotRole(id, { materialName, role }, source(id))), expected[id]);
    for (const badSource of [null, {}, { ...source(id), status: 'fallback' }, { ...source(id), sha256: 'bad' }, source(id === 'mem' ? 'mini-cyrene' : 'mem')]) {
      assert.equal(companionScreenshotRole(id, { materialName: '颜', role: 'face' }, badSource), null);
    }
    for (const record of [null, {}, { materialName: '颜', role: 'body' }, { materialName: 'toString', role: 'body' }, { materialName: '衣1-copy', role: 'body' }]) {
      assert.equal(companionScreenshotRole(id, record, source(id)), null);
    }
  }
  assert.equal(companionScreenshotRole('unknown', { materialName: '颜', role: 'face' }, { status: 'ready' }), null);
  assert.equal(companionScreenshotRoleValue(null), 0);
});
test('mixed mini skin/garment layers use a guarded skin heuristic, never the Mem fur branch', () => {
  for (const materialName of ['肌衣2', '肌衣3', '肌2+', '肌3+']) {
    assert.equal(companionScreenshotRole('mini-cyrene', { materialName, role: 'body' }, source('mini-cyrene')), 'surface');
    assert.equal(companionScreenshotRole('mem', { materialName, role: 'body' }, source('mem')), null);
  }
  assert.equal(companionScreenshotRoleValue('surface'), 6);
  assert.equal(companionScreenshotRoleValue('toString'), 0);
  assert.match(companionScreenshotGLSL, /mix\(fabric, companionScreenshotSkin\(base, band\), referenceSkinWeight\(base\)\)/);
});

test('both verified characters default on, with the new role uniforms limited to audited surfaces', () => {
  assert.equal(COMPANION_RENDER_DEFAULTS.screenshotReference, true);
  for (const id of Object.keys(records)) {
    const f = fixture(id), state = f.materials.getState();
    assert.equal(state.screenshotReference.enabled, true); assert.equal(state.available.screenshotReference, true);
    assert.equal(state.referenceLighting.id, COMPANION_SCREENSHOT_LOOK.id);
    assert.equal(f.materials.getLightingState().profile, 'reference');
    for (const [i, mesh] of f.meshes.entries()) {
      const [materialName, role] = records[id][i], expected = companionScreenshotRole(id, { materialName, role }, source(id));
      if (mesh.material.uniforms) {
        assert.equal(mesh.material.uniforms.uScreenshotReference.value, expected ? 1 : 0);
        assert.equal(mesh.material.uniforms.uScreenshotRole.value, companionScreenshotRoleValue(expected));
      } else assert.equal(expected, null);
    }
    assert.equal(state.screenshotReference.skinBrightness, id === 'mini-cyrene' ? 1.16 : null);
    f.dispose();
  }
});
test('flat hair and fur bypass directional rim without clearing the user setting', () => {
  for (const id of Object.keys(records)) {
    const f = fixture(id), flat = f.meshes[0].material.uniforms;
    assert.equal(flat.uRim.value, 0); assert.equal(f.materials.getState().features.rim, true);
    assert.equal(f.materials.getState().hairLighting.active, false);
    f.materials.setFeatures({ screenshotReference: false });
    if (id === 'mini-cyrene') assert.ok(flat.uRim.value > 0);
    else assert.ok(f.meshes[1].material.uniforms.uRim.value > 0);
    f.materials.setFeatures({ screenshotReference: true }); assert.equal(flat.uRim.value, 0); f.dispose();
  }
});
test('legacy profiles restore independently; lighting settings and geometry survive all toggles', () => {
  for (const id of Object.keys(records)) {
    const f = fixture(id), geometry = f.meshes.map(m => [m.geometry, [...m.geometry.attributes.position.array], [...m.geometry.attributes.uv.array]]);
    f.materials.setLighting({ azimuth: 80, intensity: .7 }); const settings = f.materials.getLightingState().settings;
    assert.equal(f.materials.setFeatures({ screenshotReference: false }), true);
    assert.equal(f.materials.getState().screenshotReference.enabled, false);
    assert.equal(f.materials.getLightingState().profile, id === 'mem' ? 'town' : 'reference');
    assert.ok(f.meshes.filter(m => m.material.uniforms).every(m => m.material.uniforms.uScreenshotReference.value === 0));
    f.materials.setFeatures({ screenshotReference: true, referenceLighting: false });
    assert.equal(f.materials.getState().screenshotReference.enabled, false);
    f.materials.setFeatures({ referenceLighting: true });
    assert.equal(f.materials.getState().screenshotReference.enabled, true);
    assert.deepEqual(f.materials.getLightingState().settings, settings);
    assert.deepEqual(f.meshes.map(m => [m.geometry, [...m.geometry.attributes.position.array], [...m.geometry.attributes.uv.array]]), geometry);
    f.dispose();
  }
});
test('new switches cannot modify original-color/rim-only mode, coverage or emission', () => {
  for (const id of Object.keys(records)) {
    const f = fixture(id);
    f.materials.setFeatures({ toon: false }); assert.equal(f.materials.getState().screenshotReference.enabled, false);
    assert.ok(f.meshes.filter(m => m.material.uniforms).every(m => m.material.uniforms.uScreenshotReference.value === 0));
    f.materials.setFeatures({ rim: false }); assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial));
    for (const enabled of [false, true]) {
      f.materials.setFeatures({ screenshotReference: enabled });
      assert.ok(f.meshes.every(m => m.material.color.getHex() === 0xf0d8db && m.material.opacity === 1 && m.material.depthWrite));
    }
    f.materials.setFeatures({ toon: true, rim: true }); f.materials.setRenderPass('emission');
    assert.ok(f.meshes.every(m => m.material.color.getHex() === 0 && m.material.depthWrite));
    f.dispose();
  }
});
test('invalid and mixed patches reject atomically, including property getters', () => {
  const f = fixture('mem'), before = f.materials.getState().features; let touched = false;
  for (const patch of [{ screenshotReference: 1 }, { screenshotReference: true, unknown: false },
    { rim: false, get screenshotReference() { touched = true; return true; } }, { rim: false, emission: true }]) {
    assert.equal(f.materials.setFeatures(patch), false); assert.deepEqual(f.materials.getState().features, before);
  }
  assert.equal(touched, false); assert.equal(validCompanionFeatures({ screenshotReference: true }), true); f.dispose();
});
test('unverified or transparent sources cannot opt into the adaptation; fallback turns it off', () => {
  for (const id of Object.keys(records)) {
    for (const options of [{ source: { sha256: 'bad' } }, { source: { status: 'fallback' } }, { transparent: true }]) {
      const f = fixture(id, options); assert.equal(f.materials.getState().screenshotReference.enabled, false);
      assert.equal(f.materials.setFeatures({ screenshotReference: true, rim: false }), false); f.dispose();
    }
    const f = fixture(id); f.materials.useFallback('test');
    assert.equal(f.materials.getState().screenshotReference.enabled, false); assert.equal(f.materials.getState().referenceLighting.enabled, false);
    assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial)); f.dispose();
  }
});
