import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CYRENE_SLEEVE_SOURCE, buildCyreneSleeveMask, selectCyreneSleeveComponents } from '../../src/rendering/cyrene-sleeve-cloth.js';
import { cyreneScreenshotGLSL } from '../../src/rendering/cyrene-screenshot-look.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';

function fixture(names = ['Shoulder_L', 'Head_M', 'Skirt_JNT'], owners = [0, 0, 0, 1, 1, 1, 2, 2, 2]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(owners.flatMap((_, i) => [i % 3, Math.floor(i / 3), 0]), 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(owners.flatMap(i => [i, 0, 0, 0]), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(owners.flatMap(() => [1, 0, 0, 0]), 4));
  geometry.setIndex(owners.map((_, i) => i));
  return { geometry, names };
}

test('shoulder-owned components get a constant triangle mask; head and waist remain excluded', () => {
  const f = fixture();
  const result = selectCyreneSleeveComponents(f.geometry, f.names);
  assert.deepEqual([...result.values], [1, 1, 1, 0, 0, 0, 0, 0, 0]);
  assert.equal(result.selectedVertices, 3); assert.equal(result.selectedTriangles, 1);
  assert.equal(result.selectedComponents, 1); assert.equal(result.sourceComponents, 3); f.geometry.dispose();
});

test('source shoulder aliases are anchored, not substring matches of head/torso bones', () => {
  for (const name of ['Shoulder_R', 'ShoulderPart1_L', 'ShoulderAssBR_00_JNT', 'ShoulderRibbonL_c_01_JNT', 'ChestRibbonFL_00_JNT', 'ChestRibbonBR_01_JNT']) {
    const f = fixture([name], [0, 0, 0]); assert.equal(selectCyreneSleeveComponents(f.geometry, f.names).selectedTriangles, 1); f.geometry.dispose();
  }
  for (const name of ['Head_M', 'Chest_M', 'Scapula_L', 'Neck_M', 'ChestRibbon_00_JNT', 'HairLeaf_c_00_JNT', 'Skirt_JNT', 'fakeShoulder_L', 'ShoulderRibbonR_c_00_JNT_copy']) {
    const f = fixture([name], [0, 0, 0]); assert.equal(selectCyreneSleeveComponents(f.geometry, f.names).selectedTriangles, 0); f.geometry.dispose();
  }
});

test('mixed attachment weights select whole components, never create a partial face edge', () => {
  const f = fixture(['Shoulder_L', 'Scapula_L'], [0, 0, 1, 0, 1, 1]);
  const result = selectCyreneSleeveComponents(f.geometry, f.names);
  assert.deepEqual([...result.values], [1, 1, 1, 0, 0, 0]); f.geometry.dispose();
});

test('shoulder connectors with blended torso attachments are included without admitting generic torso bones', () => {
  const f = fixture(['ChestRibbonBL_00_JNT', 'Scapula_L'], [0, 0, 0]);
  for (let i = 0; i < 3; i++) {
    f.geometry.attributes.skinIndex.setY(i, 1);
    f.geometry.attributes.skinWeight.setX(i, .44); f.geometry.attributes.skinWeight.setY(i, .56);
  }
  assert.equal(selectCyreneSleeveComponents(f.geometry, f.names).selectedTriangles, 1);
  for (let i = 0; i < 3; i++) { f.geometry.attributes.skinWeight.setX(i, .39); f.geometry.attributes.skinWeight.setY(i, .61); }
  assert.equal(selectCyreneSleeveComponents(f.geometry, f.names).selectedTriangles, 0);
  f.names[0] = 'Chest_M';
  assert.equal(selectCyreneSleeveComponents(f.geometry, f.names).selectedTriangles, 0); f.geometry.dispose();
});

test('selection is pose-independent and does not modify source geometry or skin weights', () => {
  const f = fixture(), before = [...f.geometry.attributes.skinWeight.array];
  const first = selectCyreneSleeveComponents(f.geometry, f.names);
  f.geometry.translate(100, -200, 50); f.geometry.scale(.2, .3, .4);
  assert.deepEqual(selectCyreneSleeveComponents(f.geometry, f.names), first);
  assert.deepEqual([...f.geometry.attributes.skinWeight.array], before); f.geometry.dispose();
});

test('malformed topology and skin data are refused before any mask can be applied', () => {
  const f = fixture();
  f.geometry.setIndex([0, 1, 999]); assert.throws(() => selectCyreneSleeveComponents(f.geometry, f.names), /topology index/);
  f.geometry.setIndex([0, 1, 2]); f.geometry.attributes.skinWeight.setX(0, NaN);
  assert.throws(() => selectCyreneSleeveComponents(f.geometry, f.names), /skin influence/);
  f.geometry.attributes.skinWeight.setX(0, .4);
  assert.throws(() => selectCyreneSleeveComponents(f.geometry, f.names), /Unnormalized/);
  f.geometry.attributes.skinWeight.setX(0, 1); f.geometry.attributes.skinIndex.setX(0, 99);
  assert.throws(() => selectCyreneSleeveComponents(f.geometry, f.names), /skin influence/); f.geometry.dispose();
});

test('model/material/topology identity mismatches fail closed, never tint the entire Effect atlas', () => {
  const record = { sourceName: CYRENE_SLEEVE_SOURCE.material, role: 'body' };
  for (const patch of [
    { record: { sourceName: 'Cyrene_00_Mat_Deco_D', role: 'body' }, modelSha256: CYRENE_SLEEVE_SOURCE.modelSha256 },
    { record: { ...record, role: 'hair' }, modelSha256: CYRENE_SLEEVE_SOURCE.modelSha256 },
    { record, modelSha256: 'wrong' },
    { record, modelSha256: CYRENE_SLEEVE_SOURCE.modelSha256, mesh: { isSkinnedMesh: false } },
  ]) assert.equal(buildCyreneSleeveMask(patch).enabled, false);
  assert.ok(Object.isFrozen(CYRENE_SLEEVE_SOURCE));
  assert.equal(CYRENE_SLEEVE_SOURCE.selectedVertices, 2240);
  assert.equal(CYRENE_SLEEVE_SOURCE.selectedTriangles, 2130);
  assert.ok(CYRENE_SLEEVE_SOURCE.selectedVertices < CYRENE_SLEEVE_SOURCE.vertices);
});

test('body and sleeve cloth share one shader function; narrower sleeve mask protects colored trim', () => {
  assert.match(cyreneScreenshotGLSL, /vec3 cyreneScreenshotFabric\(vec3 base, vec3 ramp, float band\)/);
  assert.match(cyreneScreenshotGLSL, /vec3 fabric = cyreneScreenshotFabric\(base, ramp, band\)/);
  assert.match(cyreneScreenshotGLSL, /cyreneClothWeight\(base\) \* \(1\.0 - referenceSkinWeight\(base\)\)/);
  assert.match(cyreneScreenshotGLSL, /1\.0 - smoothstep\(\.08, \.18, chroma\)/);
});

test('unverified Effect geometry keeps the old material path through toggles and exposes a disabled diagnostic', async () => {
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry(), original = new THREE.MeshBasicMaterial();
  original.name = 'effect'; const mesh = new THREE.Mesh(geometry, original); root.add(mesh);
  const materials = await installAvatarMaterials({ root, manifest: { materials: [{ name: 'effect', sourceName: CYRENE_SLEEVE_SOURCE.material, role: 'body' }] },
    baseUrl: 'http://localhost/', renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => 0 }), capabilities: { getMaxAnisotropy: () => 1 } } });
  try {
    assert.equal(materials.getDebugState().sleeveCloth.status, 'disabled');
    for (const value of [false, true]) {
      materials.setFeatures({ screenshotReference: value });
      assert.equal(mesh.material.uniforms.uSleeveCloth.value, 0);
      assert.equal(mesh.material.uniforms.uScreenshotReference.value, 0);
      assert.equal(materials.getDebugState().sleeveCloth.enabled, false);
    }
    assert.ok([...geometry.getAttribute('avatarSleeveCloth').array].every(v => v === 0));
  } finally { materials.dispose(); geometry.dispose(); original.dispose(); }
});
