import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CYRENE_SCREENSHOT_LOOK, cyreneScreenshotRole, cyreneScreenshotGLSL } from '../../src/rendering/cyrene-screenshot-look.js';
import { REFERENCE_LOOK } from '../../src/rendering/reference-lighting.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';
import { validCompanionFeatures } from '../../src/rendering/companion-render-policy.js';

const records = [
  ['Cyrene_00_Mat_Hair', 'hair'], ['Cyrene_00_Mat_Face', 'face'],
  ['Cyrene_00_Mat_Body_D', 'body'], ['Cyrene_00_Mat_Body_S', 'body'],
  ['Cyrene_00_Mat_Deco_D', 'body'], ['Cyrene_00_Mat_Effect_D', 'body'], ['unknown', 'body'],
].map(([sourceName, role]) => ({ name: sourceName, sourceName, role }));
async function fixture() {
  const root = new THREE.Group();
  const meshes = records.map(record => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.material.name = record.name; root.add(mesh); return mesh;
  });
  const originals = meshes.map(mesh => mesh.material);
  const materials = await installAvatarMaterials({ root, manifest: { materials: records }, baseUrl: 'http://localhost/',
    renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => 0 }), capabilities: { getMaxAnisotropy: () => 1 } } });
  return { meshes, materials, dispose() { materials.dispose(); for (const mesh of meshes) mesh.geometry.dispose(); for (const material of originals) material.dispose(); } };
}

test('screenshot calibration is immutable, linear, adult-only and leaves the shared autumn look intact', () => {
  assert.deepEqual(CYRENE_SCREENSHOT_LOOK.characters, ['cyrene']);
  assert.equal(CYRENE_SCREENSHOT_LOOK.referenceImage, 'StarRail_Image_1775577975.png');
  assert.equal(CYRENE_SCREENSHOT_LOOK.id, 'cyrene-purple-reference-v2-flat-hair');
  assert.equal(REFERENCE_LOOK.id, 'autumn-reference-v1');
  assert.deepEqual(REFERENCE_LOOK.characters, ['cyrene', 'mini-cyrene']);
  assert.ok(Object.isFrozen(CYRENE_SCREENSHOT_LOOK));
  for (const value of Object.values(CYRENE_SCREENSHOT_LOOK)) if (Array.isArray(value)) {
    assert.ok(Object.isFrozen(value));
    if (typeof value[0] === 'number') assert.ok(value.length === 3 && value.every(v => Number.isFinite(v) && v >= 0 && v <= 2));
  }
  assert.match(CYRENE_SCREENSHOT_LOOK.policy, /heuristic, not an extracted mask/);
  assert.doesNotMatch(cyreneScreenshotGLSL, /discard|gl_FragDepth|gl_FragColor|sampler2D/);
  assert.match(cyreneScreenshotGLSL, /referenceSkinWeight\(source\)/, 'Blush must not change which original face texels are skin');
});

test('flat hair has a separate production path that bypasses bands and Ramp without replacing the texture', async () => {
  assert.equal(CYRENE_SCREENSHOT_LOOK.hairLighting, 'texture-only');
  assert.equal(Object.hasOwn(CYRENE_SCREENSHOT_LOOK, 'hairShadow'), false);
  assert.equal(Object.hasOwn(CYRENE_SCREENSHOT_LOOK, 'neutralHairShadow'), false);
  assert.match(cyreneScreenshotGLSL, /vec3 cyreneScreenshotHair\(vec3 base\)/);
  assert.equal(CYRENE_SCREENSHOT_LOOK.hairBrightness, 1.06);
  // Restore the small hair lift, with sufficient headroom for source highlights.
  for (const tint of [CYRENE_SCREENSHOT_LOOK.hairLight, CYRENE_SCREENSHOT_LOOK.neutralHairLight]) {
    assert.ok(tint.every(value => value * CYRENE_SCREENSHOT_LOOK.hairBrightness < 1));
  }
  assert.ok(cyreneScreenshotGLSL.includes(`return min(base * light * ${CYRENE_SCREENSHOT_LOOK.hairBrightness.toFixed(6)}, vec3(1.0));`));
  const f = await fixture();
  try {
    const shader = f.meshes[0].material.fragmentShader;
    assert.match(shader, /else if \(uReferenceLighting > \.5 && uScreenshotReference > \.5 && uIsHair > \.5\)/);
    assert.match(shader, /color = cyreneScreenshotHair\(mainSample\.rgb\);\s*lightingBand = 1\.0;/);
    assert.equal(f.materials.getDebugState().screenshotReference.hairLighting, 'texture-only');
  } finally { f.dispose(); }
});

test('restored skin lift remains subtle and only affects masked face/body skin paths', () => {
  const gain = CYRENE_SCREENSHOT_LOOK.skinBrightness;
  assert.equal(gain, 1.16);
  const lift = value => value * gain / (1 + (gain - 1) * value);
  const previousLift = value => value * 1.08 / (1 + .08 * value);
  assert.equal(lift(0), 0); assert.equal(lift(1), 1);
  for (const value of [.05, .2, .4, .6, .8, .98]) {
    assert.ok(lift(value) > previousLift(value) && lift(value) < 1);
    assert.ok(lift(value) - previousLift(value) < .025, 'Additional skin adjustment must remain subtle');
  }
  assert.ok(lift(.98) > lift(.58) && lift(.58) > lift(.54), 'Warm RGB order must remain intact');
  assert.ok(cyreneScreenshotGLSL.includes(`const float gain = ${gain.toFixed(6)};`));
  assert.match(cyreneScreenshotGLSL, /mix\(tinted, cyreneBrightenSkin\(tinted\), skin\)/);
  assert.match(cyreneScreenshotGLSL, /vec3 skinColor = cyreneBrightenSkin\(base \* mix\(/);
  const hair = cyreneScreenshotGLSL.split('vec3 cyreneScreenshotHair')[1].split('vec3 cyreneScreenshotSurface')[0];
  assert.doesNotMatch(hair, /cyreneBrightenSkin/);
  assert.doesNotMatch(cyreneScreenshotGLSL, /vec3 fabric = cyreneBrightenSkin/);
});

test('rollback restores the exact prior hair, skin and fabric colors, not just the brightness gains', () => {
  const { hairLight, neutralHairLight, faceTint, skinLight, skinShadow, clothLight, clothShadow } = CYRENE_SCREENSHOT_LOOK;
  assert.deepEqual({ hairLight, neutralHairLight, faceTint, skinLight, skinShadow, clothLight, clothShadow }, {
    hairLight: [.94, .54, .65], neutralHairLight: [.88, .78, .94], faceTint: [1.07, .77, .77],
    skinLight: [1.045, .72, .70], skinShadow: [.94, .60, .65],
    clothLight: [.79, .60, .85], clothShadow: [.64, .49, .72],
  });
});

test('only exact audited adult material names with matching roles opt into the new palette', () => {
  assert.deepEqual(records.map(cyreneScreenshotRole), ['hair', 'face', 'body', 'body', null, null, null]);
  for (const record of [null, {}, { sourceName: 'Cyrene_00_Mat_Hair', role: 'body' }, { sourceName: 'Cyrene_00_Mat_Body_D_copy', role: 'body' },
    { sourceName: '肌', role: 'body' }, { sourceName: '髪', role: 'hair' }, { sourceName: 'toString', role: 'body' }]) assert.equal(cyreneScreenshotRole(record), null);
  // Companions now have a separate, source-verified adaptation of this palette.
  assert.equal(validCompanionFeatures({ screenshotReference: true }), true);
  assert.equal(validCompanionFeatures({ rim: false, screenshotReference: false }), true);
});

test('production uniforms default to the screenshot for eligible materials, not Deco/Effect', async () => {
  const f = await fixture();
  try {
    const state = f.materials.getDebugState();
    assert.equal(state.renderFeatures.screenshotReference, true);
    assert.equal(state.screenshotReference.enabled, true);
    assert.equal(state.screenshotReference.id, CYRENE_SCREENSHOT_LOOK.id);
    assert.deepEqual(f.meshes.map(mesh => mesh.material.uniforms.uScreenshotReference.value), [1, 1, 1, 1, 0, 0, 0]);
    assert.deepEqual(f.meshes.map(mesh => mesh.material.userData.screenshotReferenceRole), records.map(cyreneScreenshotRole));
  } finally { f.dispose(); }
});

test('old reference and town paths remain selectable without changing lights, bloom or mesh geometry', async () => {
  const f = await fixture();
  try {
    f.materials.setLighting({ azimuth: 73, intensity: .8 });
    const light = f.materials.getLightingState(), geometry = f.meshes.map(mesh => mesh.geometry), state = f.materials.getDebugState();
    f.materials.setFeatures({ screenshotReference: false });
    assert.equal(f.materials.getDebugState().referenceLighting.enabled, true);
    assert.equal(f.materials.getDebugState().screenshotReference.enabled, false);
    assert.ok(f.meshes.every(mesh => mesh.material.uniforms.uScreenshotReference.value === 0));
    assert.deepEqual(f.materials.getLightingState(), light);
    f.materials.setFeatures({ screenshotReference: true, referenceLighting: false });
    assert.equal(f.materials.getDebugState().screenshotReference.enabled, false);
    assert.ok(f.meshes.every(mesh => mesh.material.uniforms.uReferenceLighting.value === 0));
    f.materials.setFeatures({ referenceLighting: true });
    assert.deepEqual(f.materials.getDebugState().renderFeatures, state.renderFeatures);
    assert.deepEqual(f.meshes.map(mesh => mesh.geometry), geometry);
    assert.deepEqual(f.materials.getLightingState(), light);
    assert.equal(f.materials.getDebugState().emissionPolicy, state.emissionPolicy);
  } finally { f.dispose(); }
});

test('manual face/ear blush stays independent of the screenshot palette and fallback reports it inactive', async () => {
  const f = await fixture();
  try {
    f.materials.setBlushWeights(.6, .8);
    const uniforms = f.meshes.map(mesh => mesh.material.uniforms);
    for (const enabled of [false, true]) {
      f.materials.setFeatures({ screenshotReference: enabled });
      assert.ok(uniforms.every(u => u.uBlushWeight.value === .6 && u.uEarBlushWeight.value === .8));
    }
    f.materials.useFallback('test');
    assert.equal(f.materials.getDebugState().screenshotReference.enabled, false);
    assert.ok(f.meshes.every(mesh => mesh.material.isMeshBasicMaterial));
  } finally { f.dispose(); }
});
