import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FACE_BLUSH_AREA, faceBlushAreaAvailable, faceBlushAreaGuard, expandedFaceBlushMask, faceBlushAreaGLSL } from '../../src/rendering/face-blush-area.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
function bindingFixture() {
  return { details: { enabled: true, kind: 'face', diagnostics: { status: 'ready', vertices: [1110, 92, 0] } },
    record: { role: 'face', sourceName: 'Cyrene_00_Mat_Face' },
    binding: { sourceName: FACE_BLUSH_AREA.sourceName, sourcePathID: FACE_BLUSH_AREA.sourcePathID,
      sha256: FACE_BLUSH_AREA.sourceSha256, colorSpace: 'linear', scale: [1, 1], offset: [0, 0], width: 1024, height: 1024, wrapU: 0, wrapV: 0 },
    texture: { image: { width: 1024, height: 1024 }, flipY: false, colorSpace: '' } };
}

test('selected C constants are immutable and preserve the approved wider sampling scale', () => {
  assert.equal(FACE_BLUSH_AREA.id, 'wide-c'); assert.deepEqual(FACE_BLUSH_AREA.scale, [1.24, 1.16]);
  assert.deepEqual(FACE_BLUSH_AREA.centers, [[.334891, .489628], [.664132, .489628]]);
  assert.equal(FACE_BLUSH_AREA.softCap, .55); assert.equal(FACE_BLUSH_AREA.texelStep, 4 / 1024);
  assert.ok(Object.isFrozen(FACE_BLUSH_AREA));
  for (const value of Object.values(FACE_BLUSH_AREA)) if (Array.isArray(value)) assert.ok(Object.isFrozen(value));
  assert.ok(FACE_BLUSH_AREA.centers.every(Object.isFrozen));
});

test('area binding requires verified skin plus the exact declared texture/ST/dimensions', () => {
  assert.equal(faceBlushAreaAvailable(bindingFixture()), true);
  for (const section of ['details', 'record', 'binding', 'texture']) {
    const f = bindingFixture(); delete f[section]; assert.equal(faceBlushAreaAvailable(f), false);
  }
  assert.equal(faceBlushAreaAvailable(), false);
});

test('unknown skin/material/texture identities fail closed rather than broadening arbitrary surfaces', () => {
  const mutations = [
    f => { f.details.enabled = false; }, f => { f.details.kind = 'flowers'; },
    f => { f.details.diagnostics.status = 'disabled'; }, f => { f.details.diagnostics.vertices[0] = 1111; },
    f => { f.record.role = 'hair'; }, f => { f.record.sourceName = 'unknown'; },
    f => { f.binding.sourceName = 'other'; }, f => { f.binding.sourcePathID = '1'; },
    f => { f.binding.sha256 = '0'.repeat(64); }, f => { f.binding.colorSpace = 'srgb'; },
    f => { f.binding.scale[0] = 2; }, f => { f.binding.offset[1] = .1; },
    f => { f.binding.width = 512; }, f => { f.binding.height = 512; }, f => { f.binding.wrapU = 1; }, f => { f.binding.wrapV = 1; },
    f => { f.texture.image.width = 512; }, f => { f.texture.image.height = 512; },
    f => { f.texture.flipY = true; }, f => { f.texture.colorSpace = 'srgb'; },
  ];
  for (const mutate of mutations) { const f = bindingFixture(); mutate(f); assert.equal(faceBlushAreaAvailable(f), false); }
});

test('nose midline, upper eye region and lower face do not trigger additional sampling', () => {
  for (const uv of [[.5, .49], [.44, .49], [.56, .49], [.33, .4], [.67, .452], [.33, .6], [.67, .8]]) {
    near(faceBlushAreaGuard(...uv), 0);
    assert.equal(expandedFaceBlushMask(.1, uv, () => { throw Error('Protected pixel sampled'); }), .1);
  }
  for (const value of [NaN, Infinity, -Infinity]) assert.equal(faceBlushAreaGuard(value, .5), 0);
});

test('high native detail samples are unchanged and skip all 25 soft taps', () => {
  for (const raw of [.55, .6, .8, 1]) for (const uv of FACE_BLUSH_AREA.centers) {
    assert.equal(expandedFaceBlushMask(raw, uv, () => { throw Error('Native high detail sampled'); }), raw);
  }
});

test('positive normalized kernel expands only soft contribution, never removes native redness', () => {
  const uv = FACE_BLUSH_AREA.centers[0]; let calls = 0;
  near(faceBlushAreaGuard(...uv), 1);
  near(expandedFaceBlushMask(.05, uv, () => { calls++; return .2; }), .2); assert.equal(calls, 25);
  near(expandedFaceBlushMask(.4, uv, () => .2), .4);
  near(expandedFaceBlushMask(.05, uv, () => 1), .55);
  near(expandedFaceBlushMask(0, uv, () => 0), 0);
  assert.equal(FACE_BLUSH_AREA.kernel.reduce((a, b) => a + b, 0) ** 2, 256);
});

test('soft sampling uses C centers/scales and four-source-texel offsets without transforming original UV', () => {
  for (const uv of [[.38, .51], [.62, .51]]) {
    const original = [...uv], samples = [];
    expandedFaceBlushMask(0, uv, (u, v) => { samples.push([u, v]); return .1; });
    assert.deepEqual(uv, original); assert.equal(samples.length, 25);
    const center = uv[0] < .5 ? [.334891, .489628] : [.664132, .489628];
    near(samples[12][0], center[0] + (uv[0] - center[0]) / 1.24);
    near(samples[12][1], center[1] + (uv[1] - center[1]) / 1.16);
    near(samples[24][0] - samples[0][0], 16 / 1024);
    near(samples[24][1] - samples[0][1], 16 / 1024);
  }
});

test('soft halo remains bounded and continuous at protection windows', () => {
  for (let i = 0; i <= 100; i++) for (let j = 0; j <= 100; j++) {
    const uv = [i / 100, j / 100], safe = faceBlushAreaGuard(...uv), value = expandedFaceBlushMask(.1, uv, () => .4);
    assert.ok(safe >= 0 && safe <= 1); assert.ok(value >= .1 && value <= .4);
  }
  for (const u of [.39, .43, .57, .61]) assert.ok(Math.abs(faceBlushAreaGuard(u + 1e-6, .5) - faceBlushAreaGuard(u - 1e-6, .5)) < .001);
});

test('GLSL has bounded source-R taps and cannot change alpha, depth, UV attributes or emission', () => {
  assert.match(faceBlushAreaGLSL, /rawCheek >= 0\.550000/);
  assert.match(faceBlushAreaGLSL, /uFaceBlushAreaScale/);
  assert.match(faceBlushAreaGLSL, /min\(value, 0\.550000\)/);
  assert.match(faceBlushAreaGLSL, /return max\(rawCheek, sum \/ 256\.0 \* safe\)/);
  assert.doesNotMatch(faceBlushAreaGLSL, /gl_FragColor|gl_FragDepth|gl_FragCoord|discard|uEarBlushWeight|uBlushWeight|uEmission/);
});

test('production material gates C outside verified source and retains diagnostics/fallback honesty', async () => {
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry(), original = new THREE.MeshBasicMaterial();
  original.name = 'WEB__Cyrene_00_Mat_Face'; const mesh = new THREE.Mesh(geometry, original); root.add(mesh);
  const materials = await installAvatarMaterials({ root, manifest: { materials: [{ name: original.name, sourceName: 'Cyrene_00_Mat_Face', role: 'face' }] },
    baseUrl: 'http://localhost/', renderer: { getContext: () => ({ STENCIL_BITS: 0, getParameter: () => 0 }), capabilities: { getMaxAnisotropy: () => 1 } } });
  try {
    assert.equal(mesh.material.uniforms.uFaceBlushArea.value, 0);
    assert.deepEqual(mesh.material.uniforms.uFaceBlushAreaScale.value.toArray(), [1.24, 1.16]);
    assert.equal(materials.getDebugState().blushArea.available, false); assert.equal(materials.getDebugState().blushArea.enabled, false);
    assert.match(mesh.material.fragmentShader, /uFaceBlushArea > \.5 && uFaceBlushLinearFade > \.5 && uBlushWeight > 0\.0/);
    assert.match(mesh.material.fragmentShader, /vFrontlitDetail\.x > \.5 && vEarBlush\.x < \.5 && uFeatureOverlay < \.5/);
    materials.setBlushWeights(1, 1); assert.equal(materials.getDebugState().blushArea.enabled, false);
    materials.useFallback('test'); assert.equal(materials.getDebugState().blushArea.enabled, false);
  } finally { materials.dispose(); geometry.dispose(); original.dispose(); }
});
