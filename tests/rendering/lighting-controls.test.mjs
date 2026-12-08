import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightingControls, validLightingPatch, lightingAngles, lightingDirection, LIGHTING_DEFAULTS } from '../../src/rendering/lighting-controls.js';
import { TOWN_LIGHT_DIRECTION_GLTF } from '../../src/rendering/character-lighting.js';
import { REFERENCE_LOOK } from '../../src/rendering/reference-lighting.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';

const create = () => createLightingControls({ direction: TOWN_LIGHT_DIRECTION_GLTF, referenceDirection: REFERENCE_LOOK.lightDirectionWorld, reference: true });
const normalized = array => new THREE.Vector3(...array).normalize().toArray();

test('lighting defaults are exact identities and both original directions survive scalar edits/reset', () => {
  const c = create();
  assert.deepEqual(c.lightWorld.toArray(), normalized(TOWN_LIGHT_DIRECTION_GLTF));
  assert.deepEqual(c.referenceLightWorld.toArray(), normalized(REFERENCE_LOOK.lightDirectionWorld));
  const initial = c.getState();
  assert.equal(initial.customized, false);
  assert.equal(c.set({ intensity: .35, shadowBrightness: 1.6, softness: 0, color: '#80A0FF' }), true);
  assert.equal(c.getState().directionOverridden, false);
  assert.deepEqual(c.referenceLightWorld.toArray(), initial.lightDirectionWorld);
  assert.deepEqual(c.uniforms.uLightingColor.value.toArray(), new THREE.Color('#80a0ff').toArray());
  assert.equal(c.uniforms.uLightingIntensity.value, .35);
  c.reset(); assert.deepEqual(c.getState(), initial);
  assert.deepEqual(c.uniforms.uLightingColor.value.toArray(), [1, 1, 1]);
  assert.equal(c.uniforms.uLightingIntensity.value, 1);
  assert.equal(c.uniforms.uLightingShadow.value, 1);
  assert.equal(c.uniforms.uLightingSoftness.value, 1);
});

test('angle convention, poles and normalized roundtrips', () => {
  for (const [angles, direction] of [[{ azimuth: 0, elevation: 0 }, [0, 0, 1]], [{ azimuth: 90, elevation: 0 }, [1, 0, 0]],
    [{ azimuth: -90, elevation: 0 }, [-1, 0, 0]], [{ azimuth: 180, elevation: 0 }, [0, 0, -1]], [{ azimuth: 0, elevation: 90 }, [0, 1, 0]],
    [{ azimuth: 0, elevation: -90 }, [0, -1, 0]]]) {
    assert.ok(lightingDirection(angles).distanceTo(new THREE.Vector3(...direction)) < 1e-12);
  }
  for (const direction of [TOWN_LIGHT_DIRECTION_GLTF, REFERENCE_LOOK.lightDirectionWorld]) {
    assert.ok(lightingDirection(lightingAngles(direction)).distanceTo(new THREE.Vector3(...direction).normalize()) < 1e-12);
  }
});

test('direction customization survives profile changes; reset restores profile-specific native directions', () => {
  const c = create(), original = c.getState();
  c.setReference(false); assert.deepEqual(c.getState().lightDirectionWorld, normalized(TOWN_LIGHT_DIRECTION_GLTF));
  const old = c.getState();
  c.set({ azimuth: 90 });
  assert.equal(c.getState().settings.elevation, old.settings.elevation);
  const edited = c.getState().settings;
  c.setReference(true); assert.deepEqual(c.getState().settings, edited);
  assert.deepEqual(c.lightWorld.toArray(), c.referenceLightWorld.toArray());
  c.reset(); assert.deepEqual(c.getState(), original);
});

test('invalid patches reject atomically, including coercions, unknown keys and accessors', () => {
  const c = create(), initial = c.getState();
  let accessed = false;
  const accessor = { intensity: .5, get color() { accessed = true; return '#ffffff'; } };
  for (const patch of [null, [], {}, 'white', { intensity: '1' }, { intensity: NaN }, { intensity: Infinity }, { intensity: null },
    { intensity: -1 }, { intensity: 2.01 }, { elevation: 91 }, { azimuth: -181 }, { softness: 3.1 }, { shadowBrightness: -1 },
    { color: '#fff' }, { color: 'red' }, { color: '#fffffg' }, { color: 0 }, { intensity: .5, unknown: true }, accessor,
    { intensity: .5, [Symbol('invalid')]: true }, Object.create({ intensity: .5 }), Object.defineProperty({}, 'intensity', { value: 1 })]) {
    assert.equal(validLightingPatch(patch), false); assert.equal(c.set(patch), false); assert.deepEqual(c.getState(), initial);
  }
  assert.equal(accessed, false);
  for (const patch of [{ azimuth: -180, elevation: -90, intensity: 0, softness: 0, shadowBrightness: 0 },
    { azimuth: 180, elevation: 90, intensity: 2, softness: 3, shadowBrightness: 2, color: '#FFFFFF' }]) assert.equal(c.set(patch), true);
});

test('lighting snapshots cannot mutate uniforms, defaults or another character', () => {
  const a = create(), b = create();
  const snapshot = a.getState(); snapshot.settings.intensity = 0; snapshot.defaults.color = '#000000'; snapshot.lightDirectionWorld[0] = 0;
  assert.deepEqual(a.getState(), b.getState());
  a.set({ azimuth: 75, intensity: .5 }); assert.equal(b.getState().customized, false);
  a.reset(); assert.deepEqual(a.getState(), b.getState()); assert.ok(Object.isFrozen(LIGHTING_DEFAULTS));
});

async function fixture(id) {
  const root = new THREE.Group(), resources = createGltfResourceOwner(), records = [], bindings = [], meshes = [];
  for (const role of ['hair', 'body', 'face']) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0xd9a0c8 }));
    mesh.material.name = role; root.add(mesh); meshes.push(mesh);
    const record = { name: role, role, materialName: role, edgeEnabled: false, edgeScale: Array(mesh.geometry.attributes.position.count).fill(1) };
    records.push(record); bindings.push({ mesh, record });
  }
  resources.collect(root);
  const materialController = id === 'cyrene' ? await installAvatarMaterials({ root, manifest: { materials: records }, baseUrl: 'http://localhost/',
    renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => 0 }), capabilities: { getMaxAnisotropy: () => 1 } } })
    : installCompanionMaterials({ id, root, resources, renderSource: { status: 'ready', bindings } });
  return { root, meshes, materials: materialController, dispose() { materialController.dispose(); resources.dispose(); } };
}

for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
  test(`${id}: production uniforms update, reset, and disable on fallback/dispose`, async () => {
    const f = await fixture(id);
    try {
      const state = f.materials.getLightingState();
      assert.equal(state.active, true); assert.equal(state.profile, id === 'mem' ? 'town' : 'reference');
      const uniforms = f.meshes.map(m => m.material.uniforms);
      assert.equal(f.materials.setLighting({ intensity: .4, shadowBrightness: 1.3, softness: .2, color: '#80a0ff', azimuth: 90, elevation: 0 }), true);
      for (const u of uniforms) {
        assert.equal(u.uLightingIntensity.value, .4); assert.equal(u.uLightingShadow.value, 1.3); assert.equal(u.uLightingSoftness.value, .2);
        assert.deepEqual(u.uLightingColor.value.toArray(), new THREE.Color('#80a0ff').toArray());
      }
      const camera = new THREE.PerspectiveCamera(); camera.position.set(3, 2, -1); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
      f.materials.updateCamera(camera);
      const expected = lightingDirection({ azimuth: 90, elevation: 0 });
      if (id !== 'cyrene') expected.transformDirection(camera.matrixWorldInverse);
      for (const u of uniforms) assert.ok((u.uLightDirectionWorld ?? u.uLightView).value.distanceTo(expected) < 1e-12);
      assert.equal(f.materials.resetLighting(), true); assert.deepEqual(f.materials.getLightingState(), state);
      for (const u of uniforms) assert.equal(u.uLightingIntensity.value, 1);
      f.materials.useFallback('test'); const fallback = f.materials.getLightingState();
      assert.equal(fallback.active, false); assert.equal(f.materials.setLighting({ intensity: .4 }), false);
      assert.equal(f.materials.resetLighting(), false); assert.deepEqual(f.materials.getLightingState(), fallback);
    } finally { f.dispose(); }
    assert.equal(f.materials.setLighting({ intensity: .4 }), false); assert.equal(f.materials.resetLighting(), false);
  });
}

test('lightweight material UI snapshots preserve capability/ear guards without diagnostics payload', async () => {
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    const f = await fixture(id);
    try {
      for (const fallback of [false, true]) {
        if (fallback) f.materials.useFallback('injected');
        const light = f.materials.getViewState();
        if (id === 'cyrene') {
          const full = f.materials.getDebugState();
          for (const key of ['shaderFallback', 'independentBlushAvailable', 'renderFeatures', 'lighting', 'surfacePolish', 'materialBlushEffective', 'materialEarBlushEffective']) assert.deepEqual(light[key], full[key], key);
          assert.equal(light.earBlush.enabled, full.earBlush.enabled);
          assert.equal(light.earBlush.status, full.earBlush.status);
          assert.equal(light.materials, undefined); assert.equal(light.textureSampling, undefined);
        } else {
          const full = f.materials.getState();
          for (const key of ['status', 'reason', 'features', 'available']) assert.deepEqual(light[key], full[key], key);
          assert.equal(light.primitiveRoles, undefined);
        }
      }
    } finally { f.dispose(); }
  }
});

test('companion original-color / rim-only mode is a no-op for light controls and preserves requests on restore', async () => {
  const f = await fixture('mini-cyrene');
  try {
    f.materials.setLighting({ intensity: .6, azimuth: 135 }); const settings = f.materials.getLightingState().settings;
    f.materials.setFeatures({ toon: false });
    assert.equal(f.materials.getLightingState().active, false);
    assert.equal(f.materials.setLighting({ intensity: .2 }), false); assert.equal(f.materials.resetLighting(), false);
    f.materials.setFeatures({ toon: true });
    assert.deepEqual(f.materials.getLightingState().settings, settings);
  } finally { f.dispose(); }
});
