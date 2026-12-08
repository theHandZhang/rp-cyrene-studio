import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { renderPixelRatio, textureSamplingPolicy, sourceFloat, outlineStyle } from '../../src/rendering/render-policy.js';
import { facialFeatureIndices, sharedSkinnedMesh } from '../../src/rendering/avatar-render-geometry.js';
import { createAvatarRenderPipeline } from '../../src/rendering/avatar-render-pipeline.js';

test('quality changes rebuild same-size multisample targets; disposal is idempotent', () => {
  const disposedTargets = [];
  const originalDispose = THREE.WebGLRenderTarget.prototype.dispose;
  THREE.WebGLRenderTarget.prototype.dispose = function () { disposedTargets.push(this); return originalDispose.call(this); };
  try {
    const renderer = { getContext: () => ({ getExtension: () => null }), capabilities: { maxSamples: 4 } };
    const pipeline = createAvatarRenderPipeline(renderer, { isFallback: false });
    pipeline.resize(640, 800, 1, 'high');
    disposedTargets.length = 0;
    pipeline.resize(640, 800, 1, 'economy');
    assert.equal(disposedTargets.length, 1, 'equal-size sample changes must invalidate the GPU allocation');
    assert.equal(pipeline.getDebugState().msaaSamples, 2);
    pipeline.resize(640, 800, 1, 'economy');
    assert.equal(disposedTargets.length, 1, 'unchanged budgets must not reallocate');
    pipeline.resize(640, 800, 1, 'high');
    assert.equal(disposedTargets.length, 2);
    assert.equal(pipeline.getDebugState().msaaSamples, 4);
    disposedTargets.length = 0;
    pipeline.dispose(); pipeline.dispose();
    assert.equal(disposedTargets.length, 4, 'all four render targets dispose exactly once');
  } finally { THREE.WebGLRenderTarget.prototype.dispose = originalDispose; }
});

for (const quality of ['high', 'economy']) {
  test(`${quality}: spatial maps use mipmapped trilinear filtering, lookup rows never do`, () => {
    for (const property of ['_MainTex', '_LightMap', '_FaceExpression', '_OutlineColorTex']) {
      const policy = textureSamplingPolicy(property, 16, quality);
      assert.equal(policy.minFilter, THREE.LinearMipmapLinearFilter);
      assert.equal(policy.generateMipmaps, true);
      assert.equal(policy.magFilter, THREE.LinearFilter);
      assert.equal(policy.anisotropy, quality === 'high' ? 8 : 2);
    }
    for (const property of ['_DiffuseRampMultiTex', '_DiffuseCoolRampMultiTex', '_MaterialValuesLUT']) {
      const policy = textureSamplingPolicy(property, 16, quality);
      assert.equal(policy.minFilter, THREE.LinearFilter);
      assert.equal(policy.generateMipmaps, false);
      assert.equal(policy.anisotropy, 1);
    }
  });
}

test('render budget supersamples low-DPR displays without exceeding the high/economy caps', () => {
  assert.equal(renderPixelRatio('high', 1), 1.5);
  assert.equal(renderPixelRatio('high', 2), 2);
  assert.equal(renderPixelRatio('high', 3), 2);
  assert.equal(renderPixelRatio('economy', 3), 1);
  assert.equal(textureSamplingPolicy('_MainTex', 4).anisotropy, 4);
});

test('outlines use stronger role-specific CSS widths and preserve native width ratios', () => {
  assert.equal(outlineStyle('hair', { floats: { _OutlineWidth: .03 } }).widthCssPixels, 1.8);
  assert.equal(outlineStyle('body', { floats: { _OutlineWidth: .04 } }).widthCssPixels, 1.65);
  assert.equal(outlineStyle('face', { floats: { _OutlineWidth: .04 } }).widthCssPixels, 1.2);
  assert.equal(outlineStyle('hair', { floats: { _OutlineWidth: .015 } }).widthCssPixels, .9);
  assert.equal(outlineStyle('body', { floats: { _OutlineWidth: 0 } }).widthCssPixels, 0);
  assert.equal(outlineStyle('hair', { floats: { _OutlineWidth: -1 } }).widthCssPixels, 0);
});

test('Face silhouette does not inherit the zero body-style mask and white outline texels cannot wash ink out', () => {
  assert.equal(outlineStyle('face').useVertexWidthMask, false);
  for (const role of ['hair', 'body']) assert.equal(outlineStyle(role).useVertexWidthMask, true);
  for (const role of ['hair', 'body', 'face']) {
    const style = outlineStyle(role);
    assert.equal(style.textureBlend, 'multiply-white-neutral');
    assert.ok(style.linearColorGain > 0 && style.linearColorGain <= 1);
    assert.ok(style.facingLimit > .82 && style.facingLimit < 1);
  }
});

test('source floats preserve real zero and accept both extraction representations', () => {
  assert.equal(sourceFloat({ floats: { value: 0 } }, 'value', 1), 0);
  assert.equal(sourceFloat({ floats: [{ Key: 'value', Value: .828 }] }, 'value'), .828);
  assert.equal(sourceFloat({ floats: [{ name: 'value', value: .35 }] }, 'value'), .35);
  assert.equal(sourceFloat({}, 'missing', .1), .1);
  assert.equal(sourceFloat({ floats: { value: 'invalid' } }, 'value', .2), .2);
});

function fixture(parts) {
  const geometry = new THREE.BufferGeometry();
  const boneNames = [...new Set(parts.flatMap((part) => part.names))];
  const bones = boneNames.map((name) => Object.assign(new THREE.Bone(), { name }));
  const indices = [], uv = [], joints = [], weights = [], positions = [];
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p];
    for (let v = 0; v < 3; v++) {
      const names = part.names.slice(0, 4);
      positions.push(p + v / 10, 0, 0);
      uv.push(...(part.uv ?? [.6, .9]));
      for (let k = 0; k < 4; k++) { joints.push(boneNames.indexOf(names[k] ?? boneNames[0])); weights.push(k < names.length ? 1 / names.length : 0); }
      indices.push(p * 3 + v);
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  return { geometry, skeleton: new THREE.Skeleton(bones) };
}

test('feature selector keeps eyebrows and audited upper-lash islands, never iris/skin/lips', () => {
  const { geometry, skeleton } = fixture([
    { names: ['eyebrow_Inn_L', 'eyebrow_Mid_L'], uv: [.34, .83] },
    { names: ['eyebrow_Out_R'] },
    { names: ['Head_M', 'eyeup_M_L', 'eyeconner_out_L'], uv: [.85, .76] },
    { names: ['eyeEnd_L'] },
    { names: ['eyeEnd_01_R'] },
    { names: ['Head_M', 'brow_M', 'eyeup_M_R'] },
    { names: ['Head_M', 'lipUpper_M'] },
    { names: ['eyeup_M_R'], uv: [.05, .60] },
  ]);
  const before = [...geometry.index.array];
  const result = facialFeatureIndices(geometry, skeleton);
  assert.equal(result.browTriangles, 2);
  assert.equal(result.lashTriangles, 1);
  assert.deepEqual(result.indices, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...geometry.index.array], before, 'selector mutated source geometry');
});

test('feature selector rejects entire skin-connected islands rather than partial eye-weight triangles', () => {
  const { geometry, skeleton } = fixture([{ names: ['eyeup_M_L'] }, { names: ['lipUpper_M'] }]);
  geometry.setIndex([0, 1, 2, 2, 4, 5]);
  assert.equal(facialFeatureIndices(geometry, skeleton).indices.length, 0);
  assert.equal(facialFeatureIndices(new THREE.BufferGeometry(), null).indices.length, 0);
});

test('auxiliary mesh shares the animated skeleton/morph state, not a frozen pose clone', () => {
  const { geometry, skeleton } = fixture([{ names: ['eyebrow_Inn_L'] }]);
  const source = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  source.bind(skeleton);
  source.morphTargetInfluences = [0]; source.morphTargetDictionary = { correction: 0 };
  const subset = geometry.clone();
  const mesh = sharedSkinnedMesh(source, subset, source.material, 'test-overlay');
  assert.equal(mesh.skeleton, source.skeleton);
  assert.equal(mesh.parent, source);
  assert.equal(mesh.morphTargetInfluences, source.morphTargetInfluences);
  assert.equal(mesh.geometry, subset);
  assert.equal(mesh.userData.avatarAuxiliary, true);
  assert.equal(mesh.frustumCulled, false);
});
