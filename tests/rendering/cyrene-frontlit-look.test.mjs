import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CYRENE_FRONTLIT_LOOK, cyreneFrontlitGLSL, cyreneFrontlitInkGLSL } from '../../src/rendering/cyrene-frontlit-look.js';
import { FRONTLIT_DIFFUSION, frontlitDiffusionGLSL, frontlitDiffusionComposite } from '../../src/rendering/frontlit-diffusion.js';
import { createHairDetailMaterial } from '../../src/rendering/hair-detail-material.js';
import { createOcclusionOutlineMaterial } from '../../src/rendering/occlusion-outline-material.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';
import { validCompanionFeatures } from '../../src/rendering/companion-render-policy.js';

const records = [
  ['Cyrene_00_Mat_Hair', 'hair'], ['Cyrene_00_Mat_Face', 'face'],
  ['Cyrene_00_Mat_Body_D', 'body'], ['Cyrene_00_Mat_Body_S', 'body'],
  ['Cyrene_00_Mat_Deco_D', 'body'], ['Cyrene_00_Mat_Effect_D', 'body'],
  ['unknown', 'body'], ['Cyrene_00_Mat_Hair', 'body'],
].map(([sourceName, role], i) => ({ name: `test-${i}`, sourceName, role }));
async function fixture(stencil = false) {
  const root = new THREE.Group();
  const meshes = records.map(record => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.material.name = record.name; root.add(mesh); return mesh;
  });
  const originals = meshes.map(mesh => mesh.material);
  const materials = await installAvatarMaterials({ root, manifest: { materials: records }, baseUrl: 'http://localhost/',
    renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => stencil ? 8 : 0 }), capabilities: { getMaxAnisotropy: () => 1 } } });
  return { meshes, materials, uniforms: meshes.map(m => m.material.uniforms),
    dispose() { materials.dispose(); meshes.forEach(m => m.geometry.dispose()); originals.forEach(m => m.dispose()); } };
}

test('three-view front-lit recipe is immutable, opt-in, adult-only and explicitly approximate', () => {
  const look = CYRENE_FRONTLIT_LOOK;
  assert.deepEqual(look.characters, ['cyrene']); assert.equal(look.referenceImages.length, 3);
  assert.deepEqual(look.referenceImages, ['StarRail_Image_1793631819.png', 'StarRail_Image_1793631836.png', 'StarRail_Image_1793631860.png']);
  assert.ok(Object.isFrozen(look));
  for (const value of Object.values(look)) if (Array.isArray(value)) {
    assert.ok(Object.isFrozen(value));
    if (typeof value[0] === 'number') assert.ok(value.length === 3 && value.every(v => Number.isFinite(v) && v > 0 && v < 1.5));
  }
  assert.match(look.policy, /heuristic, not an extracted mask/);
  assert.equal(validCompanionFeatures({ frontlitReference: true }), true, 'Companions accept the flag through their own separately audited adapter');
});

test('new shader retains texture detail and source masks, not screen filters or invented face shading', () => {
  assert.doesNotMatch(cyreneFrontlitGLSL, /discard|gl_FragDepth|gl_FragColor|sampler2D|gl_FragCoord/);
  const face = cyreneFrontlitGLSL.split('vec3 cyreneFrontlitFace')[1].split('vec3 cyreneFrontlitFeatureInk')[0];
  assert.match(face, /referenceSkinWeight\(source\)/); assert.doesNotMatch(face, /normalWorld|dot\(/);
  const hair = cyreneFrontlitGLSL.split('vec3 cyreneFrontlitHair')[1].split('vec3 cyreneFrontlitFabric')[0];
  assert.match(hair, /dot\(normalWorld, lightWorld\)/); assert.match(hair, /base \* tint/);
  assert.doesNotMatch(hair, /texture2D|uLightMap|texture\(/);
  assert.match(cyreneFrontlitGLSL, /referenceSurface\(base, ramp, band, 0\.0, 0\.0\)/);
  assert.match(cyreneFrontlitGLSL, /cyreneClothWeight\(base\) \* \(1\.0 - skin\)/);
});

test('warm stays the installed default; only audited adult materials enable the new uniform', async () => {
  const f = await fixture();
  try {
    const state = f.materials.getDebugState();
    assert.equal(state.renderFeatures.frontlitReference, false);
    assert.equal(state.frontlitReference.enabled, false); assert.equal(state.screenshotReference.enabled, true);
    assert.ok(f.uniforms.every(u => u.uFrontlitReference.value === 0));
    f.materials.setFeatures({ frontlitReference: true });
    assert.deepEqual(f.uniforms.map(u => u.uFrontlitReference.value), [1, 1, 1, 1, 0, 0, 0, 0]);
    assert.equal(f.materials.getDebugState().frontlitReference.id, CYRENE_FRONTLIT_LOOK.id);
    assert.equal(f.materials.getDebugState().frontlitReference.enabled, true);
    assert.equal(f.materials.getDebugState().screenshotReference.enabled, false, 'Do not misreport the old palette as active');
    assert.ok(f.meshes[0].material.fragmentShader.includes(cyreneFrontlitGLSL));
    assert.match(f.meshes[0].material.fragmentShader, /uFrontlitReference > \.5 \? cyreneFrontlitFabric/);
  } finally { f.dispose(); }
});

test('both existing master switches gate the new recipe, with exact warm/town restoration', async () => {
  const f = await fixture();
  try {
    for (const flag of ['screenshotReference', 'referenceLighting']) {
      f.materials.setFeatures({ frontlitReference: true, [flag]: false });
      assert.ok(f.uniforms.every(u => u.uFrontlitReference.value === 0));
      assert.equal(f.materials.getDebugState().frontlitReference.enabled, false);
      f.materials.setFeatures({ [flag]: true }); assert.equal(f.uniforms[0].uFrontlitReference.value, 1);
    }
    f.materials.setFeatures({ frontlitReference: false });
    assert.ok(f.uniforms.every(u => u.uFrontlitReference.value === 0));
    assert.equal(f.materials.getDebugState().screenshotReference.enabled, true);
  } finally { f.dispose(); }
});

test('palette toggles preserve geometry, light controls, alpha/depth/stencil, textures, emission and blush uniforms', async () => {
  const f = await fixture();
  try {
    f.materials.setBlushWeights(.6, .8); f.materials.setLighting({ azimuth: 72, intensity: .8 });
    const snapshot = () => ({
      light: f.materials.getLightingState(),
      geometry: f.meshes.map(m => m.geometry),
      state: f.meshes.map(m => ({ side: m.material.side, transparent: m.material.transparent, depthTest: m.material.depthTest,
        depthWrite: m.material.depthWrite, stencil: m.material.stencilRef,
        // No other existing uniform is owned by the front-lit switch.
        uniforms: Object.fromEntries(Object.entries(m.material.uniforms).filter(([key]) => key !== 'uFrontlitReference').map(([key, u]) => [key, u.value])) })),
      emission: f.materials.getDebugState().emissionPolicy,
    });
    const before = snapshot();
    for (const enabled of [true, false, true]) { f.materials.setFeatures({ frontlitReference: enabled }); assert.deepEqual(snapshot(), before); }
    f.materials.useFallback('injected failure');
    assert.equal(f.materials.getDebugState().frontlitReference.enabled, false);
    assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial));
  } finally { f.dispose(); }
});

test('linear palette has brighter light than shadow and white cloth is not tinted purple in the light', () => {
  const p = CYRENE_FRONTLIT_LOOK;
  for (const prefix of ['hair', 'skin', 'cloth']) assert.ok(p[`${prefix}Light`].every((v, i) => v > p[`${prefix}Shadow`][i]));
  assert.ok(Math.max(...p.clothLight) - Math.min(...p.clothLight) < .05);
  assert.ok(p.clothShadow[2] > p.clothShadow[0] && p.clothShadow[2] > p.clothShadow[1]);
  assert.ok(p.hairLight[0] > p.hairLight[2] && p.hairLight[2] > p.hairLight[1]);
});

test('front-lit contour tint shares one gate through all auxiliary ink passes, with exact restoration', async () => {
  const f = await fixture(true);
  const extra = [];
  try {
    const outlines = [];
    f.meshes.forEach(m => m.traverse(n => { if (n.userData.avatarOutline) outlines.push(n.material); }));
    assert.ok(outlines.length >= 4);
    const hair = outlines.find(m => m.userData.outlineStyle.role === 'hair');
    for (const material of [createHairDetailMaterial(hair), createOcclusionOutlineMaterial(hair, 'hair')]) {
      extra.push(material);
      assert.equal(material.uniforms.uFrontlitInk, hair.uniforms.uFrontlitInk);
      assert.equal(material.uniforms.uFrontlitInkColor, hair.uniforms.uFrontlitInkColor);
      assert.ok(material.fragmentShader.includes(cyreneFrontlitInkGLSL));
    }
    const before = outlines.map(m => ({ ink: m.uniforms.uOutlineColor.value.toArray(), width: m.uniforms.uWidthPixels.value,
      gain: m.uniforms.uOutlineGain.value, stencil: m.stencilRef, depth: m.depthWrite }));
    for (const enabled of [true, false, true, false]) {
      f.materials.setFeatures({ frontlitReference: enabled });
      assert.equal(hair.uniforms.uFrontlitInk.value, Number(enabled));
      assert.deepEqual(outlines.map(m => ({ ink: m.uniforms.uOutlineColor.value.toArray(), width: m.uniforms.uWidthPixels.value,
        gain: m.uniforms.uOutlineGain.value, stencil: m.stencilRef, depth: m.depthWrite })), before);
      for (const material of outlines) if (!material.userData.frontlitInkEligible) assert.equal(material.uniforms.uFrontlitInk.value, 0);
    }
    f.materials.setFeatures({ frontlitReference: true, referenceLighting: false });
    assert.equal(hair.uniforms.uFrontlitInk.value, 0);
  } finally { extra.forEach(m => m.dispose()); f.dispose(); }
});

test('surface diffusion is lazy, opt-in and gated by both reference masters, emission and fallback', async () => {
  const f = await fixture();
  try {
    assert.ok(Object.isFrozen(FRONTLIT_DIFFUSION));
    assert.ok(FRONTLIT_DIFFUSION.maxLift > 0 && FRONTLIT_DIFFUSION.maxLift < .05);
    assert.equal(f.materials.getSurfaceDiffusionState().enabled, false);
    f.materials.setFeatures({ frontlitReference: true });
    assert.equal(f.materials.getSurfaceDiffusionState().enabled, true);
    for (const flag of ['referenceLighting', 'screenshotReference', 'emission', 'frontlitReference']) {
      f.materials.setFeatures({ [flag]: false }); assert.equal(f.materials.getSurfaceDiffusionState().enabled, false);
      f.materials.setFeatures({ [flag]: true }); assert.equal(f.materials.getSurfaceDiffusionState().enabled, true);
    }
    f.materials.setRenderPass('diffusion');
    assert.ok(f.uniforms.every(u => u.uSurfaceDiffusionPass.value === 1 && u.uEmissionPass.value === 0));
    f.materials.setRenderPass('emission');
    assert.ok(f.uniforms.every(u => u.uSurfaceDiffusionPass.value === 0 && u.uEmissionPass.value === 1));
    f.materials.setRenderPass('beauty');
    assert.ok(f.uniforms.every(u => u.uSurfaceDiffusionPass.value === 0 && u.uEmissionPass.value === 0));
    f.materials.useFallback('test'); assert.equal(f.materials.getSurfaceDiffusionState().enabled, false);
  } finally { f.dispose(); }
});

test('diffusion packs energy/receiver separately; it is not a whole-frame luminance bloom or alpha blur', () => {
  assert.match(frontlitDiffusionGLSL, /referenceSkinWeight\(source\)/);
  assert.match(frontlitDiffusionGLSL, /cyreneSleeveClothWeight\(source\)/);
  assert.match(frontlitDiffusionGLSL, /vec3\(highlight \* mask, mask, 0\.0\)/);
  assert.match(frontlitDiffusionComposite, /texture2D\(uSurfaceSource, vUv\)\.g/);
  assert.doesNotMatch(frontlitDiffusionComposite, /base\.a\s*[+*\/-]?=|texture2D\(uBeauty, vUv\s*[+-]/);
  assert.match(frontlitDiffusionComposite, /max\(vec3\(base\.a\) - base\.rgb, vec3\(0\.0\)\)/);
});

test('warm lash ink uses only the established audited feature islands, never iris/skin or a broad UV rectangle', async () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 2,0,0, 3,0,0, 2,1,0, 4,0,0, 5,0,0, 4,1,0], 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 27 }, (_, i) => i % 3 === 2 ? 1 : 0), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: 18 }, (_, i) => i % 2 ? .83 : .34), 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: 36 }, (_, i) => i % 4 ? 0 : Math.floor(i / 12)), 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: 36 }, (_, i) => i % 4 ? 0 : 1), 4));
  geometry.setIndex([0,1,2,3,4,5,6,7,8]);
  const bones = ['eyebrow_Inn_L', 'eyeEnd_L', 'Head_M'].map(name => Object.assign(new THREE.Bone(), { name }));
  const original = new THREE.MeshBasicMaterial(); original.name = 'audited-face';
  const mesh = new THREE.SkinnedMesh(geometry, original), root = new THREE.Group();
  root.add(...bones, mesh); const skeleton = new THREE.Skeleton(bones); mesh.bind(skeleton);
  const materials = await installAvatarMaterials({ root, baseUrl: 'http://localhost/',
    manifest: { materials: [{ name: original.name, sourceName: 'Cyrene_00_Mat_Face', role: 'face' }] },
    renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => 8 }), capabilities: { getMaxAnisotropy: () => 1 } } });
  try {
    assert.deepEqual([...geometry.getAttribute('avatarFeatureInk').array], [1,1,1,0,0,0,0,0,0]);
    materials.setFeatures({ frontlitReference: true });
    const overlay = mesh.children.find(n => n.name.startsWith('APPROX_HAIR_FEATURES'));
    assert.ok(overlay); assert.equal(overlay.material.uniforms.uFrontlitReference.value, 1);
    assert.equal(overlay.geometry.getAttribute('avatarFeatureInk').getX(3), 0);
    assert.match(mesh.material.fragmentShader, /if \(vFeatureInk > \.5\) color = cyreneFrontlitFeatureInk/);
    materials.setFeatures({ frontlitReference: false });
    assert.equal(overlay.material.uniforms.uFrontlitReference.value, 0);
  } finally { materials.dispose(); geometry.dispose(); original.dispose(); skeleton.dispose(); }
});
