import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createAvatarRenderPipeline } from '../../src/rendering/avatar-render-pipeline.js';
import { installOpticalOccluder } from '../../scripts/lib/optical-occluder.mjs';
import { SURFACE_POLISH_PROFILES, surfacePolishComposite } from '../../src/rendering/surface-polish.js';
import { FRONTLIT_DIFFUSION, frontlitDiffusionComposite } from '../../src/rendering/frontlit-diffusion.js';

function harness({ background = new THREE.Color('#667788'), fallback = false, throwEmission = false, throwDiffusion = false, diffusion = false, withOccluder = true } = {}) {
  const scene = new THREE.Scene(); scene.background = background;
  const camera = new THREE.OrthographicCamera();
  const root = new THREE.Group(); scene.add(root);
  const source = new THREE.MeshBasicMaterial({ color: '#eeccaa', alphaTest: .5, map: new THREE.Texture() });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), source); root.add(mesh);
  const occluder = withOccluder ? installOpticalOccluder(mesh) : null;
  const draws = [], passHistory = [];
  let pass = 'beauty', target = null, clearAlpha = .3, clearColor = new THREE.Color('#345678'), fail = throwEmission;
  const initialColor = clearColor.clone(); let failDiffusion = throwDiffusion;
  const materials = { isFallback: fallback, diffusion,
    getSurfaceDiffusionState() { return { enabled: this.diffusion }; },
    setRenderPass(value) { pass = value; passHistory.push(value); } };
  const renderer = {
    getContext: () => ({ getExtension: () => null }), capabilities: { maxSamples: 4 },
    info: { autoReset: true, reset() {} },
    getClearColor: (out) => out.copy(clearColor), getClearAlpha: () => clearAlpha,
    setClearColor(color, alpha) { clearColor.set(color); clearAlpha = alpha; },
    setRenderTarget(value) { target = value; },
    render(renderedScene) {
      if (renderedScene !== scene) { draws.push({ quad: true, target, material: renderedScene.children[0].material }); return; }
      draws.push({ pass, target, background: scene.background, clearColor: clearColor.clone(), clearAlpha,
        color: mesh.material.color.clone(), alphaTest: mesh.material.alphaTest, map: mesh.material.map,
        visible: mesh.visible && root.visible, depthWrite: mesh.material.depthWrite,
        depthTest: mesh.material.depthTest, stencilRef: mesh.material.stencilRef });
      if (fail && pass === 'emission') { fail = false; throw new Error('Synthetic draw failure'); }
      if (failDiffusion && pass === 'diffusion') { failDiffusion = false; throw new Error('Synthetic diffusion failure'); }
    },
  };
  const pipeline = createAvatarRenderPipeline(renderer, materials, occluder);
  return { scene, camera, mesh, source, occluder, pipeline, renderer, materials, draws, passHistory, background, initialColor,
    target: () => target, pass: () => pass,
    dispose() { pipeline.dispose(); occluder?.dispose(); mesh.geometry.dispose(); source.map.dispose(); source.dispose(); } };
}

test('disabled bloom skips all three unnecessary passes and never samples cached glow on re-enable', () => {
  const h = harness(); let emissionEnabled = true;
  h.materials.getEmissionState = () => ({ enabled: emissionEnabled });
  try {
    h.pipeline.render(h.scene, h.camera);
    const originalBloom = h.draws.at(-1).material.uniforms.uBloom.value;
    h.draws.length = 0; h.passHistory.length = 0; emissionEnabled = false;
    h.pipeline.render(h.scene, h.camera);
    assert.deepEqual(h.passHistory, ['beauty', 'beauty']);
    assert.equal(h.draws.length, 2); assert.equal(h.pipeline.getDebugState().bloom.enabled, false);
    const black = h.draws.at(-1).material.uniforms.uBloom.value;
    assert.notEqual(black, originalBloom); assert.deepEqual([...black.image.data], [0, 0, 0, 255]);
    h.materials.diffusion = true; h.draws.length = 0;
    h.pipeline.render(h.scene, h.camera);
    assert.equal(h.draws.at(-1).material.uniforms.uBloom.value, black);
    assert.deepEqual(h.draws.filter(d => !d.quad).map(d => d.pass), ['beauty', 'diffusion']);
    emissionEnabled = true; h.draws.length = 0;
    h.pipeline.render(h.scene, h.camera);
    assert.equal(h.draws.at(-1).material.uniforms.uBloom.value, originalBloom);
    assert.deepEqual(h.draws.filter(d => !d.quad).map(d => d.pass), ['beauty', 'emission', 'diffusion']);
  } finally { h.dispose(); }
});

test('pipeline sends auxiliary geometry to both passes, preserving black alpha/depth rather than global bloom', () => {
  const h = harness();
  try {
    h.pipeline.render(h.scene, h.camera);
    const [beauty, emission] = h.draws.filter((row) => !row.quad);
    assert.equal(beauty.pass, 'beauty'); assert.ok(beauty.color.equals(h.source.color));
    assert.equal(emission.pass, 'emission'); assert.equal(emission.color.getHex(), 0);
    assert.equal(emission.map, beauty.map); assert.equal(emission.alphaTest, beauty.alphaTest);
    assert.equal(emission.visible, true); assert.equal(emission.depthWrite, true); assert.equal(emission.depthTest, true);
    assert.equal(emission.stencilRef, 0); assert.equal(beauty.stencilRef, 0);
    assert.notEqual(beauty.target, emission.target); assert.equal(h.draws.filter(row => row.quad).length, 3);
    assert.ok(h.mesh.material.color.equals(h.source.color)); assert.equal(h.pass(), 'beauty');
  } finally { h.dispose(); }
});

test('solid and texture scene backgrounds plus nonblack clear colors are excluded only from emission', () => {
  for (const background of [new THREE.Color('#778899'), new THREE.Texture(), null]) {
    const h = harness({ background });
    try {
      h.pipeline.render(h.scene, h.camera);
      const [beauty, emission] = h.draws.filter((row) => !row.quad);
      assert.equal(beauty.background, background); assert.ok(beauty.clearColor.equals(h.initialColor));
      assert.equal(emission.background, null); assert.equal(emission.clearColor.getHex(), 0); assert.equal(emission.clearAlpha, 0);
      assert.equal(h.scene.background, background);
      assert.ok(h.renderer.getClearColor(new THREE.Color()).equals(h.initialColor)); assert.equal(h.renderer.getClearAlpha(), .3);
    } finally { h.dispose(); background?.dispose?.(); }
  }
});

test('exception restores beauty materials, background, target and renderer state for retry', () => {
  const h = harness({ throwEmission: true });
  try {
    assert.throws(() => h.pipeline.render(h.scene, h.camera), /Synthetic draw failure/);
    assert.equal(h.scene.background, h.background); assert.equal(h.pass(), 'beauty');
    assert.ok(h.mesh.material.color.equals(h.source.color)); assert.equal(h.target(), null);
    assert.equal(h.renderer.info.autoReset, true);
    assert.ok(h.renderer.getClearColor(new THREE.Color()).equals(h.initialColor)); assert.equal(h.renderer.getClearAlpha(), .3);
    h.pipeline.render(h.scene, h.camera); assert.equal(h.pass(), 'beauty');
  } finally { h.dispose(); }
});

test('original avatar fallback renders source beauty directly, never stale emission', () => {
  const h = harness({ fallback: true });
  try {
    h.occluder.setRenderPass('emission');
    h.pipeline.render(h.scene, h.camera);
    assert.equal(h.draws.length, 1); assert.ok(h.draws[0].color.equals(h.source.color));
    assert.equal(h.scene.background, h.background); assert.equal(h.draws[0].target, null);
  } finally { h.dispose(); }
});

test('two-argument pipeline renders a single actor', () => {
  const h = harness({ withOccluder: false });
  try {
    h.pipeline.resize(800, 600, 1.5, 'economy');
    h.pipeline.render(h.scene, h.camera);
    assert.deepEqual(h.passHistory, ['beauty', 'emission', 'beauty']);
    assert.equal(h.pipeline.getDebugState().msaaSamples, 2);
    assert.equal(h.pipeline.getDebugState().bloom.width, 400);
  } finally { h.dispose(); }
});

test('pipeline teardown is idempotent and later renders are no-ops', () => {
  const h = harness(); h.pipeline.dispose(); h.pipeline.dispose(); h.pipeline.render(h.scene, h.camera);
  assert.equal(h.draws.length, 0); h.dispose();
});

test('frontlit adds a separate lazy masked pass; foreground occluders cannot donate or receive light', () => {
  const h = harness();
  try {
    h.pipeline.resize(1040, 1280, 2);
    h.pipeline.render(h.scene, h.camera);
    assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.allocated, false);
    const oldComposite = h.draws.at(-1).material;
    h.draws.length = 0; h.passHistory.length = 0; h.materials.diffusion = true;
    h.pipeline.render(h.scene, h.camera);
    assert.deepEqual(h.passHistory, ['beauty', 'emission', 'diffusion', 'beauty']);
    const [beauty, emission, surface] = h.draws.filter(d => !d.quad);
    assert.equal(surface.color.getHex(), 0); assert.equal(surface.alphaTest, beauty.alphaTest);
    assert.equal(surface.depthWrite, true); assert.equal(surface.stencilRef, 0);
    assert.equal(surface.background, null); assert.equal(surface.clearColor.getHex(), 0); assert.equal(surface.clearAlpha, 0);
    assert.notEqual(surface.target, emission.target); assert.equal(surface.target.width, 1040); assert.equal(surface.target.height, 1280);
    assert.equal(surface.target.samples, 4); assert.equal(h.draws.filter(d => d.quad).length, 5);
    assert.notEqual(h.draws.at(-1).material, oldComposite);
    assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.blurWidth, 520);
    h.draws.length = 0; h.materials.diffusion = false;
    h.pipeline.render(h.scene, h.camera);
    assert.equal(h.draws.at(-1).material, oldComposite, 'Other styles must use the unchanged original composite program');
    assert.equal(h.draws.filter(d => !d.quad).length, 2);
    assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.enabled, false);
    h.materials.diffusion = true; h.pipeline.resize(1040, 1280, 2, 'economy');
    h.pipeline.render(h.scene, h.camera);
    assert.equal(h.draws.filter(d => d.pass === 'diffusion').at(-1).target.samples, 2);
  } finally { h.dispose(); }
});

test('diffusion failure restores beauty, clear state and render targets before retry', () => {
  const h = harness({ diffusion: true, throwDiffusion: true });
  try {
    assert.throws(() => h.pipeline.render(h.scene, h.camera), /Synthetic diffusion failure/);
    assert.equal(h.scene.background, h.background); assert.equal(h.pass(), 'beauty');
    assert.ok(h.mesh.material.color.equals(h.source.color)); assert.equal(h.target(), null);
    assert.equal(h.renderer.info.autoReset, true);
    assert.ok(h.renderer.getClearColor(new THREE.Color()).equals(h.initialColor)); assert.equal(h.renderer.getClearAlpha(), .3);
    h.pipeline.render(h.scene, h.camera); assert.equal(h.pass(), 'beauty');
    h.materials.isFallback = true; h.draws.length = 0;
    h.pipeline.render(h.scene, h.camera);
    assert.equal(h.draws.length, 1); assert.equal(h.draws[0].target, null);
    assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.enabled, false);
  } finally { h.dispose(); }
});

test('allocated diffusion targets are reused and disposed exactly once', () => {
  const h = harness({ diffusion: true }); const targets = new Set();
  try {
    h.pipeline.resize(640, 800, 1); h.pipeline.render(h.scene, h.camera);
    for (const draw of h.draws) if (draw.target) targets.add(draw.target);
    assert.equal(targets.size, 7);
    const counts = new Map([...targets].map(t => [t, 0]));
    for (const target of targets) target.addEventListener('dispose', () => counts.set(target, counts.get(target) + 1));
    for (let i = 0; i < 4; i++) { h.materials.diffusion = i % 2 === 0; h.pipeline.render(h.scene, h.camera); }
    assert.ok(h.draws.every(d => !d.target || targets.has(d.target)), 'Style switches must not grow targets');
    h.pipeline.dispose(); h.pipeline.dispose();
    assert.ok([...counts.values()].every(n => n === 1));
  } finally { h.dispose(); }
});

test('classic highlight-only never adds a diffusion pass, allocates fresh targets, or samples stale warm glow', () => {
  const h = harness(); let profile = SURFACE_POLISH_PROFILES.classic;
  h.materials.getSurfaceDiffusionState = () => ({ ...profile.diffusion, enabled: profile.diffusion.strength > 0, tintLinear: [1,1,1] });
  try {
    h.pipeline.resize(640,800,1); h.pipeline.render(h.scene,h.camera);
    const original = h.draws.at(-1).material;
    assert.deepEqual(h.draws.filter(d => !d.quad).map(d => d.pass), ['beauty','emission']);
    assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.allocated, false);
    assert.equal(h.pipeline.getDebugState().bloom.enabled, true);
    profile = SURFACE_POLISH_PROFILES.warm; h.pipeline.render(h.scene,h.camera);
    assert.notEqual(h.draws.at(-1).material, original);
    profile = SURFACE_POLISH_PROFILES.classic; h.draws.length = 0; h.pipeline.render(h.scene,h.camera);
    assert.equal(h.draws.at(-1).material, original);
    assert.deepEqual(h.draws.filter(d => !d.quad).map(d => d.pass), ['beauty','emission']);
    assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.enabled, false);
  } finally { h.dispose(); }
});

test('tinted profiles reuse targets but never overwrite the accepted frontlit composite or strength', () => {
  const h = harness({ diffusion: true }); let profile = null, tint = [1, .7, .5];
  h.materials.getSurfaceDiffusionState = () => profile ? { ...profile.diffusion, enabled: true, tintLinear: tint } : { enabled: true };
  try {
    h.pipeline.resize(800, 1000, 2); h.pipeline.render(h.scene, h.camera);
    const original = h.draws.at(-1).material, targets = new Set(h.draws.filter(d => d.target).map(d => d.target));
    assert.equal(original.fragmentShader, frontlitDiffusionComposite);
    let tintMaterial;
    for (const id of ['daylight', 'sunset', 'daylight']) {
      profile = SURFACE_POLISH_PROFILES[id]; tint = id === 'sunset' ? [1, .7, .5] : [.9, .94, 1];
      h.pipeline.render(h.scene, h.camera); const material = h.draws.at(-1).material;
      assert.equal(material.fragmentShader, surfacePolishComposite); assert.notEqual(material, original);
      if (tintMaterial) assert.equal(material, tintMaterial); tintMaterial = material;
      assert.equal(material.uniforms.uDiffusionStrength.value, profile.diffusion.strength);
      assert.equal(material.uniforms.uDiffusionMaxLift.value, profile.diffusion.maxLift);
      assert.deepEqual(material.uniforms.uDiffusionTint.value.toArray(), tint);
      assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.id, profile.diffusion.id);
      assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.mode, 'light-tinted');
      assert.equal(original.uniforms.uDiffusionStrength.value, FRONTLIT_DIFFUSION.strength);
    }
    assert.ok(h.draws.every(d => !d.target || targets.has(d.target)), 'Two more styles must not create more render targets');
    profile = null; h.pipeline.render(h.scene, h.camera);
    assert.equal(h.draws.at(-1).material, original); assert.equal(h.pipeline.getDebugState().surfaceDiffusionPipeline.id, FRONTLIT_DIFFUSION.id);
    let disposed = 0; tintMaterial.addEventListener('dispose', () => disposed++);
    h.pipeline.dispose(); h.pipeline.dispose(); assert.equal(disposed, 1);
  } finally { h.dispose(); }
});
