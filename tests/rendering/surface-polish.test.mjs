import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SURFACE_POLISH_PROFILES, SURFACE_POLISH_POLICY, surfacePolishProfile, surfacePolishMatchesRecipe, validSurfacePolish, normalizedLightTint, surfacePolishGLSL, surfacePolishComposite } from '../../src/rendering/surface-polish.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';
import { CYRENE_SCREENSHOT_LOOK } from '../../src/rendering/cyrene-screenshot-look.js';
import { CYRENE_FRONTLIT_LOOK } from '../../src/rendering/cyrene-frontlit-look.js';
import { FRONTLIT_DIFFUSION } from '../../src/rendering/frontlit-diffusion.js';
import { validCompanionFeatures } from '../../src/rendering/companion-render-policy.js';

const records = [
  ['Cyrene_00_Mat_Hair', 'hair'], ['Cyrene_00_Mat_Face', 'face'], ['Cyrene_00_Mat_Body_D', 'body'], ['Cyrene_00_Mat_Body_S', 'body'],
  ['Cyrene_00_Mat_Deco_D', 'body'], ['Cyrene_00_Mat_Effect_D', 'body'], ['unknown', 'body'], ['Cyrene_00_Mat_Hair', 'body'],
].map(([sourceName, role], i) => ({ name: `polish-${i}`, sourceName, role }));
async function fixture(known = true) {
  const root = new THREE.Group(), selected = known ? records : [records[6]];
  const originals = [], meshes = selected.map(record => {
    const original = new THREE.MeshBasicMaterial(); original.name = record.name; originals.push(original);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), original); root.add(mesh); return mesh;
  });
  const materials = await installAvatarMaterials({ root, manifest: { materials: selected }, baseUrl: 'http://localhost/',
    renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => 0 }), capabilities: { getMaxAnisotropy: () => 1 } } });
  return { root, meshes, materials, uniforms: meshes.map(m => m.material.uniforms),
    dispose() { materials.dispose(); meshes.forEach(m => m.geometry.dispose()); originals.forEach(m => m.dispose()); } };
}

test('six explicit frozen profiles preserve old day/sunset and bound new optical strength; classic never diffuses', () => {
  assert.deepEqual(Object.keys(SURFACE_POLISH_PROFILES), ['daylight', 'sunset', 'warm', 'moonlight', 'stage', 'classic']);
  assert.ok(Object.isFrozen(SURFACE_POLISH_PROFILES));
  for (const [id, p] of Object.entries(SURFACE_POLISH_PROFILES)) {
    assert.equal(surfacePolishProfile(id), p); assert.ok(Object.isFrozen(p)); assert.ok(Object.isFrozen(p.diffusion)); assert.ok(Object.isFrozen(p.threshold));
    assert.ok(p.highlightKnee > .6 && p.highlightKnee < .9);
    assert.ok(p.threshold[0] > 0 && p.threshold[0] < p.threshold[1] && p.threshold[1] < 1);
    if (id === 'classic') {
      assert.equal(p.diffusion.maxLift, 0); assert.equal(p.diffusion.strength, 0); assert.equal(p.referenceLighting, false);
    } else {
      assert.ok(p.diffusion.maxLift > 0 && p.diffusion.maxLift < FRONTLIT_DIFFUSION.maxLift);
      assert.ok(p.diffusion.strength > 0 && p.diffusion.strength < FRONTLIT_DIFFUSION.strength);
      assert.equal(p.referenceLighting, true);
    }
    assert.equal(p.litOnly, id === 'stage');
    assert.equal(p.diffusion.mode, 'light-tinted');
  }
  assert.deepEqual(SURFACE_POLISH_PROFILES.daylight.diffusion, { id:'daylight-light-tinted-diffusion-v1', mode:'light-tinted', strength:.10, maxLift:.035, stepCssPixels:2.8 });
  assert.deepEqual(SURFACE_POLISH_PROFILES.sunset.diffusion, { id:'sunset-light-tinted-diffusion-v1', mode:'light-tinted', strength:.085, maxLift:.030, stepCssPixels:3.2 });
  assert.equal(SURFACE_POLISH_PROFILES.daylight.highlightKnee, .78); assert.equal(SURFACE_POLISH_PROFILES.sunset.highlightKnee, .76);
  assert.deepEqual(SURFACE_POLISH_PROFILES.daylight.threshold, [.28,.72]); assert.deepEqual(SURFACE_POLISH_PROFILES.sunset.threshold, [.24,.64]);
  assert.ok(SURFACE_POLISH_PROFILES.moonlight.diffusion.maxLift < SURFACE_POLISH_PROFILES.warm.diffusion.maxLift);
  assert.match(SURFACE_POLISH_POLICY, /No new face\/iris\/blush\/ink/);
  assert.equal(validCompanionFeatures({ surfacePolish: true }), false);
});

test('enum validation rejects objects, inherited names and getters without executing user properties', () => {
  let touched = false;
  for (const value of [undefined, null, true, 1, NaN, {}, [], '', '__proto__', 'constructor', 'unknown', 'frontlit', { get id() { touched = true; return 'daylight'; } }]) {
    assert.equal(validSurfacePolish(value), false); assert.equal(surfacePolishProfile(value), null);
  }
  for (const value of ['off', ...Object.keys(SURFACE_POLISH_PROFILES)]) assert.equal(validSurfacePolish(value), true);
  assert.equal(touched, false);
});

test('light tint normalization preserves chromaticity; black stays finite and zero', () => {
  for (const color of [[1,.6,.4], [.2,.3,.5], [0,0,0], [0,.1,0]]) {
    const before = [...color], normalized = normalizedLightTint(color);
    assert.deepEqual(color, before); assert.ok(normalized.every(Number.isFinite));
    assert.ok(normalized.every(v => v >= 0 && v <= 1));
    if (Math.max(...color) > 0) { assert.equal(Math.max(...normalized), 1); color.forEach((v, i) => assert.ok(Math.abs(v - normalized[i] * Math.max(...color)) < 1e-10)); }
    else assert.deepEqual(normalized, [0,0,0]);
  }
});

test('audited hair/body only opt in; face, shared decoration atlases, unknowns and role mismatches stay off', async () => {
  const f = await fixture();
  try {
    assert.equal(f.materials.getDebugState().surfacePolish.profile, 'off'); assert.equal(f.materials.getDebugState().surfacePolish.enabled, false);
    assert.ok(f.uniforms.every(u => u.uSurfacePolish.value === 0));
    for (const id of Object.keys(SURFACE_POLISH_PROFILES)) {
      f.materials.setFeatures({ referenceLighting: id !== 'classic', screenshotReference: id !== 'classic' });
      assert.equal(f.materials.setSurfacePolish(id), true);
      assert.deepEqual(f.uniforms.map(u => u.uSurfacePolish.value), [1,0,1,1,0,0,0,0]);
      assert.equal(f.materials.getDebugState().surfacePolish.profile, id);
      assert.equal(f.uniforms[0].uSurfacePolishKnee.value, SURFACE_POLISH_PROFILES[id].highlightKnee);
      assert.deepEqual(f.uniforms[0].uSurfacePolishThreshold.value.toArray(), [...SURFACE_POLISH_PROFILES[id].threshold]);
      assert.equal(f.uniforms[0].uSurfacePolishLitOnly.value, id === 'stage' ? 1 : 0);
    }
    f.materials.setSurfacePolish('off'); assert.ok(f.uniforms.every(u => u.uSurfacePolish.value === 0));
  } finally { f.dispose(); }
});

test('both reference masters gate polishing and frontlit always keeps its accepted recipe/optics', async () => {
  const f = await fixture();
  try {
    f.materials.setSurfacePolish('daylight');
    for (const flag of ['referenceLighting', 'screenshotReference']) {
      f.materials.setFeatures({ [flag]: false });
      assert.equal(f.materials.getDebugState().surfacePolish.enabled, false);
      assert.ok(f.uniforms.every(u => u.uSurfacePolish.value === 0));
      f.materials.setFeatures({ [flag]: true }); assert.equal(f.materials.getDebugState().surfacePolish.enabled, true);
    }
    f.materials.setFeatures({ frontlitReference: true });
    const state = f.materials.getDebugState(); assert.equal(state.surfacePolish.enabled, false); assert.equal(state.frontlitReference.id, CYRENE_FRONTLIT_LOOK.id);
    assert.deepEqual(f.materials.getSurfaceDiffusionState(), { ...FRONTLIT_DIFFUSION, enabled: true });
    f.materials.setFeatures({ frontlitReference: false }); assert.equal(f.materials.getDebugState().surfacePolish.enabled, true);
    f.materials.setFeatures({ emission: false });
    assert.equal(f.materials.getDebugState().surfacePolish.enabled, true, 'Optical switch must not disable highlight shaping');
    assert.equal(f.materials.getSurfaceDiffusionState().enabled, false);
  } finally { f.dispose(); }
});

test('custom light edits update diffusion tint immediately without altering selected profile or original palettes', async () => {
  const f = await fixture(), warm = JSON.stringify(CYRENE_SCREENSHOT_LOOK), frontlit = JSON.stringify(CYRENE_FRONTLIT_LOOK);
  try {
    f.materials.setSurfacePolish('sunset');
    for (const color of ['#ffe0c2', '#c4d7ff', '#000000']) {
      assert.equal(f.materials.setLighting({ color, intensity: .6 }), true);
      const s = f.materials.getSurfaceDiffusionState();
      assert.deepEqual(s.tintLinear, normalizedLightTint(new THREE.Color(color).toArray())); assert.equal(s.mode, 'light-tinted');
      assert.equal(f.materials.getDebugState().surfacePolish.profile, 'sunset');
    }
    assert.equal(JSON.stringify(CYRENE_SCREENSHOT_LOOK), warm); assert.equal(JSON.stringify(CYRENE_FRONTLIT_LOOK), frontlit);
  } finally { f.dispose(); }
});

test('profile toggles do not mutate light, ink, geometry, existing uniforms or alpha/depth/stencil', async () => {
  const f = await fixture();
  try {
    f.materials.setBlushWeights(.4,.7); f.materials.setLighting({ azimuth: 40, color: '#ffe0c2' });
    const snapshot = () => ({ lighting: f.materials.getLightingState(),
      state: f.meshes.map(m => ({ geometry: m.geometry, material: m.material, depth: m.material.depthWrite, stencil: m.material.stencilRef,
        alpha: m.material.transparent, side: m.material.side,
        uniforms: Object.fromEntries(Object.entries(m.material.uniforms).filter(([key]) => !key.startsWith('uSurfacePolish')).map(([key,u]) => [key, u.value])) })) });
    const before = snapshot();
    for (const id of ['daylight', 'sunset', 'off', 'daylight', 'off']) { assert.equal(f.materials.setSurfacePolish(id), true); assert.deepEqual(snapshot(), before); }
  } finally { f.dispose(); }
});

test('unsupported models, invalid requests, fallback and disposal cannot claim an active enhancement', async () => {
  const unsupported = await fixture(false), f = await fixture();
  try {
    assert.equal(unsupported.materials.getDebugState().surfacePolish.available, false);
    assert.equal(unsupported.materials.setSurfacePolish('daylight'), false);
    assert.equal(unsupported.materials.setSurfacePolish('off'), true);
    f.materials.setSurfacePolish('daylight'); const before = f.materials.getDebugState().surfacePolish;
    for (const invalid of [null, {}, 'frontlit', '__proto__']) { assert.equal(f.materials.setSurfacePolish(invalid), false); assert.deepEqual(f.materials.getDebugState().surfacePolish, before); }
    f.materials.useFallback('test'); assert.equal(f.materials.getDebugState().surfacePolish.enabled, false); assert.equal(f.materials.setSurfacePolish('sunset'), false);
    f.materials.dispose(); assert.equal(f.materials.getDebugState().surfacePolish.enabled, false); assert.equal(f.materials.setSurfacePolish('off'), false);
  } finally { unsupported.dispose(); f.dispose(); }
});

test('recipe gating covers all profiles without silently turning reference-off into classic enhancement', () => {
  for (const id of ['off', ...Object.keys(SURFACE_POLISH_PROFILES)]) for (const referenceLighting of [false,true])
    for (const screenshotReference of [false,true]) for (const frontlitReference of [false,true]) {
      const features = { referenceLighting, screenshotReference, frontlitReference }, before = { ...features };
      const expected = id === 'off' ? false : id === 'classic' ? !referenceLighting : referenceLighting && screenshotReference && !frontlitReference;
      assert.equal(surfacePolishMatchesRecipe(id, features), expected, `${id}/${JSON.stringify(features)}`);
      assert.deepEqual(features, before);
    }
});

test('classic keeps native lighting, ignores dormant reference flags and never enables surface diffusion', async () => {
  const f = await fixture();
  try {
    f.materials.setSurfacePolish('classic'); assert.equal(f.materials.getDebugState().surfacePolish.enabled, false);
    f.materials.setFeatures({ referenceLighting: false, screenshotReference: false });
    assert.equal(f.materials.getDebugState().surfacePolish.enabled, true);
    assert.equal(f.materials.getSurfaceDiffusionState().enabled, false);
    assert.equal(f.materials.getSurfaceDiffusionState().strength, 0);
    const flags = f.uniforms.map(u => u.uSurfacePolish.value);
    for (const emission of [false,true]) {
      f.materials.setFeatures({ emission, screenshotReference: true, frontlitReference: true });
      assert.deepEqual(f.uniforms.map(u => u.uSurfacePolish.value), flags);
      assert.equal(f.materials.getDebugState().surfacePolish.enabled, true);
      assert.equal(f.materials.getSurfaceDiffusionState().enabled, false);
    }
    f.materials.setFeatures({ referenceLighting: true });
    assert.equal(f.materials.getDebugState().surfacePolish.enabled, false);
    assert.equal(f.materials.getDebugState().frontlitReference.enabled, true);
  } finally { f.dispose(); }
});

test('stage masks source and receiving surfaces by the light band; other profiles use the exact unchanged mask', () => {
  assert.match(surfacePolishGLSL, /if \(uSurfacePolishLitOnly > \.5\) return mask \* smoothstep\(\.25, \.85, band\)/);
  assert.match(surfacePolishGLSL, /return mask;/);
  assert.ok(SURFACE_POLISH_PROFILES.stage.litOnly);
  for (const [id,p] of Object.entries(SURFACE_POLISH_PROFILES)) if (id !== 'stage') assert.equal(p.litOnly, false);
});

test('shader preserves channel ratios, uses source masks, and keeps tinting out of alpha and base-image blur', async () => {
  const f = await fixture();
  try {
    const fragment = f.meshes[0].material.fragmentShader;
    assert.ok(fragment.indexOf('color = controlledLightColor') < fragment.indexOf('color = surfacePolishHighlight'));
    assert.match(fragment, /uSurfacePolish > \.5 && uIsFace < \.5/);
    assert.match(surfacePolishGLSL, /color \* mix\(1\.0, shoulder \/ peak, mask\)/);
    assert.match(surfacePolishGLSL, /referenceSkinWeight\(source\)/);
    assert.match(surfacePolishComposite, /uDiffusionTint \* base\.a - base\.rgb/);
    assert.doesNotMatch(surfacePolishComposite, /base\.a\s*[+*\/-]?=|texture2D\(uBeauty, vUv\s*[+-]/);
  } finally { f.dispose(); }
});
