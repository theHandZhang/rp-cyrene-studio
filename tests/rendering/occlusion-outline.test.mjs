import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createOcclusionOutlineMaterial, createHairSidewallRepairMaterial, occlusionStencil, OCCLUSION_OUTLINE_RECIPE } from '../../src/rendering/occlusion-outline-material.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';
import { contourVertexShader } from '../../src/rendering/hair-detail-material.js';

function exterior(role, width = role === 'hair' ? 1.8 : 1.65) {
  return { userData: { outlineStyle: { widthCssPixels: width } }, uniforms: {
    uOutlineColor: { value: new THREE.Color(.2, .1, .2) }, uOutlineTex: { value: new THREE.Texture() },
    uOutlineST: { value: new THREE.Vector4(1, 1, 0, 0) }, uOutlineMix: { value: .28 },
    uOutlineGain: { value: .82 }, uVertexWidthMask: { value: 1 },
  } };
}
const accepts = (policy, reference) => (reference & policy.stencilFuncMask) === (policy.stencilRef & policy.stencilFuncMask);

test('supplementary stencil covers Body-on-Body and Hair-on-ear/skin without painting background or duplicating Hair-on-Hair', () => {
  for (const [role, expected] of [['body', [1]], ['hair', [1, 5]]]) {
    const policy = occlusionStencil(role);
    assert.deepEqual([0, 1, 3, 5].filter((ref) => accepts(policy, ref)), expected);
    assert.equal(policy.stencilFunc, THREE.EqualStencilFunc);
    assert.equal(policy.stencilWriteMask, 0);
    for (const key of ['stencilFail', 'stencilZFail', 'stencilZPass']) assert.equal(policy[key], THREE.KeepStencilOp);
  }
  for (const role of ['face', 'deco', 'unknown']) assert.throws(() => occlusionStencil(role), /Unsupported/);
});

test('occlusion materials retain physical depth rejection and opaque source-colored ink', () => {
  for (const role of ['body', 'hair']) {
    const source = exterior(role), material = createOcclusionOutlineMaterial(source, role);
    assert.equal(material.side, THREE.BackSide);
    assert.equal(material.depthTest, true); assert.equal(material.depthWrite, true);
    assert.equal(material.depthFunc, THREE.LessEqualDepth); assert.equal(material.transparent, false);
    assert.equal(material.uniforms.uDepthBiasWorld.value, OCCLUSION_OUTLINE_RECIPE[role].depthBiasWorld);
    assert.ok(material.uniforms.uDepthBiasWorld.value > 0);
    for (const key of ['uOutlineColor', 'uOutlineTex', 'uOutlineST', 'uOutlineMix', 'uOutlineGain']) {
      assert.notEqual(material.uniforms[key], source.uniforms[key]);
      assert.equal(material.uniforms[key].value, source.uniforms[key].value);
    }
    material.dispose(); source.uniforms.uOutlineTex.value.dispose();
  }
});

test('only the hash-bound sidewall material can fill its missing background-facing edge, with depth rejection retained', () => {
  const source = exterior('hair'), material = createHairSidewallRepairMaterial(source);
  assert.equal(material.stencilWrite, false);
  assert.equal(material.side, THREE.BackSide);
  assert.equal(material.depthTest, true); assert.equal(material.depthFunc, THREE.LessEqualDepth); assert.equal(material.depthWrite, true);
  assert.equal(material.userData.occlusionOutlineStyle.scope, 'audited-ear-front-sidewall');
  assert.ok(material.uniforms.uDepthBiasWorld.value > 0);
  material.dispose(); source.uniforms.uOutlineTex.value.dispose();
});

test('source width scaling preserves half-width and zero-width declarations', () => {
  for (const role of ['body', 'hair']) {
    const base = role === 'hair' ? 1.8 : 1.65;
    for (const scale of [0, .5, 1, 2]) {
      const source = exterior(role, base * scale), material = createOcclusionOutlineMaterial(source, role);
      assert.ok(Math.abs(material.userData.occlusionOutlineStyle.widthCssPixels - OCCLUSION_OUTLINE_RECIPE[role].widthCssPixels * scale) < 1e-12);
      assert.equal(material.uniforms.uWidthPixels.value, material.userData.occlusionOutlineStyle.widthCssPixels);
      material.dispose(); source.uniforms.uOutlineTex.value.dispose();
    }
  }
});

test('shared shader explicitly skins native Hair directions or morphed Body normals and biases only depth', () => {
  const hair = contourVertexShader({ nativeDirection: true, uniformWidthMask: true });
  const body = contourVertexShader({ nativeDirection: false, uniformWidthMask: true });
  assert.match(hair, /vec3 objectNormal = avatarOutlineDirection/);
  assert.doesNotMatch(body, /avatarOutlineDirection/);
  assert.match(body, /<morphnormal_vertex>/);
  for (const shader of [hair, body]) {
    assert.match(shader, /<skinnormal_vertex>/); assert.match(shader, /<skinning_vertex>/);
    assert.match(shader, /length\(viewDirection.xy\)/);
    assert.match(shader, /mvPosition.xyz \+ vec3\(0.0, 0.0, -uDepthBiasWorld\)/);
    assert.match(shader, /gl_Position.z = biased.z \/ biased.w \* gl_Position.w/);
    assert.doesNotMatch(shader, /<defaultnormal_vertex>/, 'BackSide must not reverse the authored extrusion direction');
  }
});

async function installation({ verifiedHair = true, zeroWidth = false, stencil = true } = {}) {
  const root = new THREE.Group();
  const records = [], originals = [];
  for (const role of ['body', 'hair', 'face']) {
    const geometry = new THREE.BoxGeometry();
    geometry.setAttribute('color_1', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4).fill(.5), 4));
    if (verifiedHair && role === 'hair') geometry.setAttribute('avatarOutlineDirection', geometry.attributes.normal.clone());
    const material = new THREE.MeshBasicMaterial({ name: `test-${role}` });
    const mesh = new THREE.Mesh(geometry, material); mesh.name = role; root.add(mesh); originals.push(mesh);
    records.push({ name: material.name, role, floats: { _OutlineWidth: zeroWidth ? 0 : role === 'hair' ? .03 : .04 } });
  }
  const materials = await installAvatarMaterials({ root, manifest: { materials: records }, baseUrl: 'http://localhost/',
    renderer: { getContext: () => ({ STENCIL_BITS: 3415, getParameter: () => stencil ? 8 : 0 }), capabilities: { getMaxAnisotropy: () => 8 } },
    hairOutlineSource: { status: verifiedHair ? 'verified' : 'disabled', enabled: verifiedHair } });
  const contours = () => { const result = []; root.traverse((o) => { if (o.name.startsWith('OCCLUSION_CONTOUR__')) result.push(o); }); return result; };
  return { root, materials, originals, contours, dispose() { materials.dispose(); for (const mesh of originals) mesh.geometry.dispose(); } };
}

test('installation adds only the missing roles and viewport changes multiply CSS widths exactly once', async () => {
  const f = await installation();
  try {
    assert.deepEqual(f.contours().map((mesh) => mesh.material.userData.occlusionOutlineStyle.role), ['body', 'hair']);
    for (const mesh of f.contours()) assert.equal(mesh.geometry, mesh.parent.geometry);
    for (const ratio of [2, 1, 1.5, 2]) {
      f.materials.setViewport(800 * ratio, 700 * ratio, ratio);
      for (const mesh of f.contours()) {
        assert.equal(mesh.material.uniforms.uWidthPixels.value, mesh.material.userData.occlusionOutlineStyle.widthCssPixels * ratio);
        assert.deepEqual(mesh.material.uniforms.uResolution.value.toArray(), [800 * ratio, 700 * ratio]);
      }
    }
  } finally { f.dispose(); }
});

test('outline and supplementary switches, emission and fallback never leave stray contours enabled', async () => {
  const f = await installation();
  try {
    f.materials.setRenderPass('beauty'); assert.ok(f.contours().every((mesh) => mesh.visible));
    f.materials.setFeatures({ occlusionOutlines: false }); f.materials.setRenderPass('beauty');
    assert.ok(f.contours().every((mesh) => !mesh.visible));
    f.materials.setFeatures({ occlusionOutlines: true, outlines: false }); f.materials.setRenderPass('beauty');
    assert.ok(f.contours().every((mesh) => !mesh.visible));
    f.materials.setFeatures({ outlines: true }); f.materials.setRenderPass('emission');
    assert.ok(f.contours().every((mesh) => !mesh.visible));
    f.materials.setRenderPass('beauty'); assert.ok(f.contours().every((mesh) => mesh.visible));
    f.materials.useFallback('test'); f.materials.setRenderPass('beauty');
    assert.ok(f.contours().every((mesh) => !mesh.visible));
    assert.equal(f.materials.getDebugState().occlusionOutline.enabled, false);
  } finally { f.dispose(); }
});

test('unverified Hair disables its new pass but retains Body; missing stencil disables all supplementary shells', async () => {
  for (const options of [{ verifiedHair: false }, { stencil: false }]) {
    const f = await installation(options);
    try { assert.deepEqual(f.contours().map((m) => m.material.userData.occlusionOutlineStyle.role), options.stencil === false ? [] : ['body']); }
    finally { f.dispose(); }
  }
});

test('zero source width never draws unexpanded backface fills', async () => {
  const f = await installation({ zeroWidth: true });
  try {
    f.materials.setRenderPass('beauty');
    assert.ok(f.contours().every((m) => !m.visible));
    assert.equal(f.materials.getDebugState().occlusionOutline.enabled, false);
  }
  finally { f.dispose(); }
});

test('disposal removes supplemental meshes once without disposing shared source geometry', async () => {
  const f = await installation();
  let disposedGeometry = 0, disposedMaterial = 0;
  for (const mesh of f.originals) mesh.geometry.addEventListener('dispose', () => disposedGeometry++);
  for (const mesh of f.contours()) mesh.material.addEventListener('dispose', () => disposedMaterial++);
  f.materials.dispose(); f.materials.dispose();
  assert.equal(f.contours().length, 0); assert.equal(disposedMaterial, 2); assert.equal(disposedGeometry, 0);
  f.dispose();
});
