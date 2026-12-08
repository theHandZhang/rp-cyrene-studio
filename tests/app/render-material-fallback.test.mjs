import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { assertRenderHealthy } from '../../src/app/render-contract.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';
import { characterStylePreset, characterStyleState } from '../../src/rendering/character-style.js';

const body = { name: 'WEB__Cyrene_00_Mat_Body_D', sourceName: 'Cyrene_00_Mat_Body_D', role: 'body' };
const hair = { name: 'WEB__Cyrene_00_Mat_Hair', sourceName: 'Cyrene_00_Mat_Hair', role: 'hair' };

async function fixture(t, { omitHair = false, omitUv = false } = {}) {
  const root = new THREE.Group();
  function primitive(name, names, parent = root) {
    const originals = [names].flat().map(id => new THREE.MeshBasicMaterial({ name: id }));
    const geometry = new THREE.BoxGeometry();
    const mesh = new THREE.Mesh(geometry, Array.isArray(names) ? originals : originals[0]);
    mesh.name = name; parent.add(mesh);
    t.after(() => { geometry.dispose(); for (const material of originals) material.dispose(); });
    return mesh;
  }
  const bodyMesh = primitive('Body', [body.name, 'UnusedMaterial']);
  bodyMesh.geometry.clearGroups(); bodyMesh.geometry.addGroup(0, bodyMesh.geometry.index.count, 0);
  const hairMesh = primitive('Hair', hair.name);
  if (omitUv) hairMesh.geometry.deleteAttribute('uv');
  primitive('Face_Mask', 'Skipped mask'); primitive('Shadow', 'WEB__Cyrene_00_Mat_EyeShadow');
  const hidden = new THREE.Group(); hidden.visible = false; root.add(hidden);
  primitive('Unseen', 'HiddenMaterial', hidden);
  const materials = await installAvatarMaterials({ root, manifest: { materials: omitHair ? [body] : [body, hair] },
    baseUrl: 'http://localhost/', renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => 0 }) },
    hairOutlineSource: { status: 'disabled', enabled: false, reason: 'Optional outline not loaded' } });
  t.after(() => materials.dispose());
  const preset = characterStylePreset('frontlit');
  materials.setFeatures(preset.features); materials.setLighting(preset.lighting);
  const state = { ready: true, characterId: 'cyrene', ...materials.getViewState() };
  state.characterStyle = characterStyleState(state);
  assert.equal(state.characterStyle.id, 'frontlit'); assert.equal(state.characterStyle.available, true);
  assert.equal(state.shaderFallback, false); assert.equal(bodyMesh.material[0].isShaderMaterial, true);
  return { materials, state, hairMesh };
}

for (const [patch, reason] of [[{ omitHair: true }, 'missing-manifest-entry'], [{ omitUv: true }, 'missing-uv']]) {
  test(`required Hair ${reason}: interactive model degrades locally; capture refuses the named part`, async t => {
    const { materials, state, hairMesh } = await fixture(t, patch);
    assert.equal(hairMesh.material.isMeshBasicMaterial, true);
    const expected = [{ mesh: 'Hair', slot: 0, material: hair.name, reason }];
    assert.deepEqual(state.materialFallbacks, expected);
    assert.deepEqual(materials.getDebugState().materialFallbacks, expected);
    assert.throws(() => assertRenderHealthy(state), error => error.code === 'RENDER_FALLBACK'
      && error.message.includes(hair.name) && error.message.includes(reason));
    state.materialFallbacks[0].reason = 'changed by caller';
    assert.deepEqual(materials.getViewState().materialFallbacks, expected);
  });
}

test('intentional hidden passes, unused surface slots and optional outline warnings do not block capture', async t => {
  const { materials, state, hairMesh } = await fixture(t);
  assert.equal(hairMesh.material.isShaderMaterial, true);
  const debug = materials.getDebugState();
  assert.equal(debug.skippedPasses.length, 2);
  assert.ok(debug.materialWarnings.some(warning => warning.includes('Optional outline')));
  assert.deepEqual(debug.materialFallbacks, []); assert.deepEqual(state.materialFallbacks, []);
  assert.doesNotThrow(() => assertRenderHealthy(state));
});
