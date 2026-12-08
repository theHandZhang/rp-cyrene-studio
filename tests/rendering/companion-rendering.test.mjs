import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COMPANION_STENCIL, COMPANION_LIGHTING, companionSurfaceTag, companionOutlineStyle, validCompanionFeatures } from '../../src/rendering/companion-render-policy.js';
import { bindCompanionRenderSource, loadCompanionRenderSource } from '../../src/resources/companion-render-source.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';

const hash = 'a'.repeat(64);
function fixture({ roles = ['body', 'hair', 'face', 'feature'], transparent = false, edgeEnabled = true, edgeSize = .618, bloomEligible = false } = {}) {
  const root = new THREE.Group(), bone = new THREE.Bone(); bone.name = '頭'; root.add(bone);
  const skeleton = new THREE.Skeleton([bone]); const associations = new Map(); const json = { meshes: [{ primitives: [] }], materials: [] };
  const primitives = [], meshes = [];
  roles.forEach((role, i) => {
    const geometry = new THREE.BoxGeometry(.2, .3, .1); const n = geometry.attributes.position.count;
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
    const weights = new Float32Array(n * 4); for (let j = 0; j < n; j++) weights[j * 4] = 1;
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
    geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3)]; geometry.morphTargetsRelative = true;
    const material = new THREE.MeshBasicMaterial({ color: 0xd9a0c8, transparent, opacity: transparent ? .2 : 1, depthWrite: !transparent }); material.name = `material-${i}`;
    const mesh = new THREE.SkinnedMesh(geometry, material); mesh.bind(skeleton); root.add(mesh); meshes.push(mesh);
    associations.set(mesh, { meshes: 0, primitives: i }); json.materials.push({ name: material.name }); json.meshes[0].primitives.push({ material: i });
    primitives.push({ mesh: 0, primitive: i, material: i, materialName: material.name, vertexCount: n, sourceVertexCount: n,
      role, edgeEnabled: edgeEnabled && ['body', 'hair', 'face'].includes(role), edgeSize, edgeScale: Array(n).fill(1), edgeColor: [.502, 0, .251, 1],
      featureKind: role === 'feature' ? 'brow' : null, bloomEligible });
  });
  const gltf = { scene: root, parser: { associations, json } }, source = { schemaVersion: 1, id: 'mini-cyrene', modelSha256: hash, primitives };
  return { root, bone, skeleton, meshes, gltf, source };
}
function install(options = {}, materialOptions = {}) {
  const f = fixture(options); const resources = createGltfResourceOwner(); resources.collect(f.root);
  const renderSource = { status: 'ready', ...bindCompanionRenderSource(f.gltf, f.source, { id: 'mini-cyrene', modelSha256: hash }), sha256: 'b'.repeat(64) };
  const before = f.meshes.map(m => ({ geometry: m.geometry, position: [...m.geometry.attributes.position.array], morph: m.morphTargetInfluences }));
  const materials = installCompanionMaterials({ id: 'mini-cyrene', root: f.root, resources, renderSource, hasStencil: true, maxAnisotropy: 8, ...materialOptions });
  return { ...f, resources, materials, before };
}
const allOff = { toon: false, rim: false, outlines: false, innerContours: false, hairBlend: false, emission: false };

test('companions remain black depth occluders in adult surface diffusion, even with their own emission enabled', () => {
  const f = install({ bloomEligible: true, roles: ['body', 'hair'] });
  try {
    const beauty = f.meshes.map(m => m.material);
    assert.equal(f.materials.setFeatures({ emission: true }), true);
    f.materials.setRenderPass('emission'); const emission = f.meshes.map(m => m.material);
    assert.ok(emission.every(m => m.isShaderMaterial && m.uniforms.uEmissionGain.value > 0));
    f.materials.setRenderPass('diffusion');
    assert.ok(f.meshes.every(m => m.material.isMeshBasicMaterial && m.material.color.getHex() === 0 && m.material.depthTest));
    assert.ok(f.meshes.flatMap(m => m.children).every(m => !m.visible));
    f.materials.setRenderPass('emission'); assert.deepEqual(f.meshes.map(m => m.material), emission);
    f.materials.setRenderPass('beauty'); assert.deepEqual(f.meshes.map(m => m.material), beauty);
  } finally { f.materials.dispose(); f.resources.dispose(); }
});

test('companion tags cannot match adult exact role or low-bit hair occlusion masks', () => {
  const values = Object.values(COMPANION_STENCIL).flatMap(tags => [tags.other, tags.body, tags.hair, tags.face]);
  assert.equal(new Set(values).size, 8);
  for (const tag of values) { assert.equal(tag & 3, 0); assert.ok(![0, 1, 3, 5].includes(tag)); }
  for (const id of ['mini-cyrene', 'mem']) for (const role of ['body', 'hair', 'face', 'eye', 'feature', 'effect', 'other']) assert.equal(companionSurfaceTag(id, role) & 0xc0, COMPANION_STENCIL[id].actor);
});
test('render feature patches are atomic booleans and never execute getters', () => {
  let touched = false; const bad = { get rim() { touched = true; return true; } };
  for (const value of [bad, [], null, {}, { rim: 1 }, { missing: true }, new Date()]) assert.equal(validCompanionFeatures(value), false);
  assert.equal(touched, false); assert.equal(validCompanionFeatures({ rim: false, outlines: true }), true);
});
test('edge styles respect source material flags and exclude mouth/effect/eye interiors', () => {
  assert.equal(companionOutlineStyle('mem', { role: 'body', edgeEnabled: true, edgeSize: .618 }).widthCssPixels, 1.35);
  for (const role of ['eye', 'feature', 'effect', 'other']) assert.equal(companionOutlineStyle('mem', { role, edgeEnabled: true, edgeSize: .618 }).enabled, false);
  assert.equal(companionOutlineStyle('mem', { role: 'body', edgeEnabled: false, edgeSize: 1 }).enabled, false);
});
test('source identity, exact primitive coverage, material names and edge values are checked', () => {
  const f = fixture(); const context = { id: 'mini-cyrene', modelSha256: hash };
  assert.equal(bindCompanionRenderSource(f.gltf, f.source, context).bindings.length, 4);
  for (const mutate of [s => s.modelSha256 = 'bad', s => s.primitives.pop(), s => s.primitives[0].materialName = 'wrong', s => s.primitives[0].edgeScale[0] = NaN, s => s.primitives[0].edgeScale.pop(), s => s.primitives.push(s.primitives[0]), s => s.primitives[0].role = 'unknown']) {
    const bad = structuredClone(f.source); mutate(bad); assert.throws(() => bindCompanionRenderSource(f.gltf, bad, context));
  }
});
test('unknown model identity performs no render-source fetch', async () => {
  let requested = false; const f = fixture();
  const result = await loadCompanionRenderSource({ id: 'mini-cyrene', modelSha256: hash, gltf: f.gltf, baseUrl: 'http://localhost/', fetchImpl: async () => { requested = true; throw new Error('must not fetch'); } });
  assert.equal(result.status, 'unsupported'); assert.equal(requested, false);
});
test('auxiliary hulls share exact geometry/skeleton/morph buffers and preserve original positions', () => {
  const { meshes, materials, before, resources } = install();
  const debug = materials.getState(); assert.equal(debug.status, 'enhanced'); assert.equal(debug.sharedAuxiliaryGeometry, true); assert.equal(debug.outlineCount, 3); assert.equal(debug.featureOverlayCount, 1);
  for (const [i, mesh] of meshes.entries()) {
    assert.deepEqual([...mesh.geometry.attributes.position.array], before[i].position);
    for (const child of mesh.children) { assert.equal(child.geometry, mesh.geometry); assert.equal(child.skeleton, mesh.skeleton); assert.equal(child.morphTargetInfluences, mesh.morphTargetInfluences); assert.equal(child.material.stencilWriteMask, 0); }
  }
  const exterior = meshes[0].children.find(c => c.renderOrder === 10);
  assert.equal(exterior.material.stencilFuncMask, 0xc0); assert.equal(exterior.material.stencilRef, 0x40);
  materials.dispose(); assert.ok(meshes.every(mesh => !mesh.children.length)); resources.dispose();
});
test('mini face outline accepts the neck/body while retaining depth and visible face rejection', () => {
  for (const id of ['mini-cyrene', 'mem']) {
    const { meshes, materials, resources } = install({}, { id });
    const face = meshes[2].children.find(child => child.renderOrder === 10).material;
    assert.equal(face.stencilFunc, THREE.NotEqualStencilFunc);
    assert.equal(face.stencilWriteMask, 0); assert.equal(face.depthTest, true); assert.equal(face.depthFunc, THREE.LessEqualDepth);
    assert.equal(face.depthWrite, false); assert.equal(face.side, THREE.BackSide);
    assert.equal(face.stencilRef, id === 'mini-cyrene' ? COMPANION_STENCIL[id].face : COMPANION_STENCIL[id].actor);
    assert.equal(face.stencilFuncMask, id === 'mini-cyrene' ? 255 : 0xc0);
    if (id === 'mini-cyrene') {
      const accepts = value => (value & face.stencilFuncMask) !== (face.stencilRef & face.stencilFuncMask);
      assert.equal(accepts(COMPANION_STENCIL[id].face), false);
      assert.equal(accepts(COMPANION_STENCIL[id].body), true);
      for (const mesh of meshes.slice(0, 2)) assert.equal(mesh.children.find(child => child.renderOrder === 10).material.stencilFuncMask, 0xc0);
    }
    materials.dispose(); resources.dispose();
  }
});
test('mini fringe width is thin, source-scaled and unavailable on other roles or actors', () => {
  const source = { role: 'hair', edgeEnabled: true, edgeSize: .618 };
  const style = companionOutlineStyle('mini-cyrene', source);
  assert.equal(style.faceBoundaryWidthCssPixels, 1.10);
  assert.ok(style.faceBoundaryWidthCssPixels < style.widthCssPixels);
  assert.equal(companionOutlineStyle('mini-cyrene', { ...source, edgeSize: .309 }).faceBoundaryWidthCssPixels, .55);
  assert.equal(companionOutlineStyle('mini-cyrene', { ...source, edgeSize: 0 }).faceBoundaryWidthCssPixels, 0);
  assert.equal(companionOutlineStyle('mem', source).faceBoundaryWidthCssPixels, 0);
  for (const role of ['body', 'face', 'eye', 'feature', 'effect', 'other']) {
    assert.equal(companionOutlineStyle('mini-cyrene', { ...source, role }).faceBoundaryWidthCssPixels, 0);
  }
});
test('mini fringe accepts only its own face/eye stencil, retaining depth, source ink and shared geometry', () => {
  const f = install();
  const [fringe] = f.meshes[1].children.filter(child => child.userData.companionContour === 'hair-face');
  assert.ok(fringe); const m = fringe.material;
  assert.equal(m.stencilFunc, THREE.EqualStencilFunc); assert.equal(m.stencilRef, COMPANION_STENCIL['mini-cyrene'].face);
  assert.equal(m.stencilFuncMask, 255); assert.equal(m.stencilWriteMask, 0);
  assert.equal(m.stencilFail, THREE.KeepStencilOp); assert.equal(m.stencilZFail, THREE.KeepStencilOp); assert.equal(m.stencilZPass, THREE.KeepStencilOp);
  for (const tag of [0, 1, 3, 5, ...Object.values(COMPANION_STENCIL['mini-cyrene']), ...Object.values(COMPANION_STENCIL.mem)]) {
    assert.equal((tag & m.stencilFuncMask) === m.stencilRef, tag === COMPANION_STENCIL['mini-cyrene'].face);
  }
  assert.equal(m.depthTest, true); assert.equal(m.depthFunc, THREE.LessEqualDepth); assert.equal(m.depthWrite, false);
  assert.equal(m.side, THREE.BackSide); assert.equal(fringe.renderOrder, 12);
  assert.equal(fringe.geometry, f.meshes[1].geometry); assert.equal(fringe.skeleton, f.skeleton);
  assert.equal(fringe.morphTargetInfluences, f.meshes[1].morphTargetInfluences);
  const inner = f.meshes[1].children.find(child => child.userData.companionContour === 'inner');
  assert.ok(m.uniforms.uInk.value.equals(inner.material.uniforms.uInk.value));
  assert.equal(m.uniforms.uDepthBias.value, .00065);
  f.materials.setViewport(1600, 1800, 2);
  assert.equal(m.uniforms.uWidthPixels.value, 2.2); assert.deepEqual(m.uniforms.uResolution.value.toArray(), [1600, 1800]);
  const camera = new THREE.PerspectiveCamera(); f.materials.updateCamera(camera); assert.equal(m.uniforms.uPerspective.value, 1);
  f.materials.updateCamera(new THREE.OrthographicCamera()); assert.equal(m.uniforms.uPerspective.value, 0);
  f.materials.dispose(); f.resources.dispose();
});
test('mini fringe follows existing contour switches, beauty-only pass and local fallback', () => {
  const f = install(), fringe = f.meshes[1].children.find(child => child.userData.companionContour === 'hair-face');
  const enabled = expected => { assert.equal(fringe.visible, expected); assert.equal(f.materials.getState().hairFaceOutline.enabled, expected); };
  enabled(true);
  f.materials.setFeatures({ innerContours: false }); enabled(false);
  f.materials.setFeatures({ innerContours: true, outlines: false }); enabled(false);
  f.materials.setFeatures({ outlines: true, referenceLighting: false, hairBlend: false }); enabled(true);
  f.materials.setRenderPass('emission'); enabled(false);
  f.materials.setRenderPass('beauty'); enabled(true);
  f.materials.useFallback('test'); enabled(false);
  f.materials.dispose(); assert.equal(fringe.parent, null); f.resources.dispose();
});
test('no fringe is created without verified, opaque, enabled mini hair and stencil', () => {
  for (const [options, materials] of [
    [{}, { id: 'mem' }], [{}, { hasStencil: false }], [{}, { renderSource: { status: 'fallback' } }],
    [{ transparent: true }, {}], [{ edgeEnabled: false }, {}], [{ edgeSize: 0 }, {}], [{ roles: ['face', 'body'] }, {}],
  ]) {
    const f = install(options, materials);
    assert.equal(f.materials.getState().hairFaceOutline.meshCount, 0);
    assert.equal(f.materials.getState().hairFaceOutline.enabled, false);
    f.materials.dispose(); f.resources.dispose();
  }
});
test('mini hair lighting is bound only to the supported reference profile and leaves original normals intact', () => {
  for (const id of ['mini-cyrene', 'mem']) {
    const f = install({}, { id }), normal = [...f.meshes[1].geometry.attributes.normal.array];
    assert.equal(f.materials.getState().hairLighting.enabled, id === 'mini-cyrene');
    assert.equal(f.materials.getState().hairLighting.active, id === 'mini-cyrene');
    f.materials.setFeatures({ referenceLighting: false }); assert.equal(f.materials.getState().hairLighting.active, false);
    assert.deepEqual([...f.meshes[1].geometry.attributes.normal.array], normal);
    f.materials.useFallback('test'); assert.equal(f.materials.getState().jawOutline.enabled, false);
    f.materials.dispose(); f.resources.dispose();
  }
});

test('shared light gains reach actual shaders; face warmth is decoded once and never receives body shade or rim', () => {
  for (const id of ['mini-cyrene', 'mem']) {
    const { meshes, materials, resources } = install({}, { id });
    const [body, hair, face] = meshes.map(mesh => mesh.material.uniforms);
    for (const u of [body, hair, face]) {
      assert.equal(u.uShadowGain.value, .76); assert.equal(u.uLitGain.value, .86);
      assert.deepEqual(u.uBandEdges.value.toArray(), COMPANION_LIGHTING.bandEdges);
      assert.deepEqual(u.uRampScaleOffset.value.toArray(), [1.25, -.32]);
      assert.equal(u.uToon.value, 1);
      assert.deepEqual(u.uLightView.value.toArray(), new THREE.Vector3(-.35, .52, .78).normalize().toArray());
    }
    assert.equal(body.uIsFace.value, 0); assert.equal(hair.uHairBias.value, -.18); assert.equal(body.uHairBias.value, 0);
    assert.equal(face.uIsFace.value, 1); assert.equal(face.uRim.value, 0);
    assert.deepEqual(face.uFaceLight.value.toArray(), new THREE.Color().setRGB(1, .97, .96, THREE.SRGBColorSpace).toArray());
    materials.setFeatures({ toon: false }); assert.equal(face.uToon.value, 0); assert.equal(body.uToon.value, 0);
    materials.setFeatures(allOff); assert.ok(meshes.every(mesh => mesh.material.isMeshBasicMaterial));
    assert.ok(meshes.every(mesh => mesh.material.color.equals(new THREE.Color(0xd9a0c8))));
    materials.dispose(); resources.dispose();
  }
});

test('rim is beauty-only; emission preserves black alpha/depth and disables every shell', () => {
  const { meshes, materials, resources } = install();
  materials.setFeatures({ ...allOff, rim: true }); materials.setRenderPass('beauty'); assert.ok(meshes[0].material.uniforms.uRim.value > 0);
  assert.equal(meshes[0].material.uniforms.uOpaque.value, 1, 'OPAQUE/MASK coverage must not inherit unused texture alpha');
  materials.setRenderPass('emission'); assert.equal(meshes[0].material.color.getHex(), 0); assert.equal(meshes[0].material.depthTest, true); assert.ok(meshes.flatMap(m => m.children).every(c => c.visible === false));
  assert.equal(materials.setFeatures({ emission: true }), false);
  materials.setRenderPass('beauty'); assert.equal(materials.getState().features.rim, true);
  materials.dispose(); resources.dispose();
});
test('transparent parts keep source alpha/depth and remain after brow overlays', () => {
  const { meshes, materials, resources } = install({ transparent: true });
  for (const mesh of meshes) { assert.equal(mesh.material.transparent, true); assert.equal(mesh.material.opacity, .2); assert.equal(mesh.material.depthWrite, false); assert.equal(mesh.renderOrder, 40); assert.equal(mesh.children.length, 0); }
  assert.equal(materials.getState().outlineCount, 0); materials.dispose(); resources.dispose();
});
test('no stencil means no unsafe outlines or hair overlay; shading remains supported', () => {
  const { materials, resources } = install({}, { hasStencil: false });
  const d = materials.getState(); assert.equal(d.available.outlines, false); assert.equal(d.available.hairBlend, false); assert.equal(d.available.rim, true);
  materials.dispose(); resources.dispose();
});
test('viewport scales CSS line width once and camera updates perspective / face gate', () => {
  const { root, meshes, materials, resources } = install();
  materials.setViewport(1000, 800, 2);
  const outer = meshes[0].children.find(c => c.renderOrder === 10); assert.equal(outer.material.uniforms.uWidthPixels.value, 3);
  assert.deepEqual(outer.material.uniforms.uResolution.value.toArray(), [1000, 800]);
  const camera = new THREE.PerspectiveCamera(42, 1.25, .01, 30); camera.position.set(0, 0, 3); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); root.updateMatrixWorld(true); materials.updateCamera(camera);
  assert.equal(outer.material.uniforms.uPerspective.value, 1); assert.ok(materials.getState().featureOpacity > .17);
  camera.position.z = -3; camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); materials.updateCamera(camera); assert.equal(materials.getState().featureOpacity, 0);
  materials.dispose(); resources.dispose();
});
test('shader fallback affects only owned materials and can still render both passes', () => {
  const { meshes, materials, resources } = install();
  const state = materials.getState(); materials.useFallback('injected');
  assert.equal(materials.getState().status, 'original-color'); assert.equal(materials.getState().reason, 'injected');
  assert.ok(meshes.every(m => m.material.isMeshBasicMaterial)); assert.ok(meshes.flatMap(m => m.children).every(c => !c.visible));
  assert.equal(materials.setFeatures({ rim: true }), false); assert.equal(state.status, 'enhanced');
  materials.setRenderPass('emission'); assert.ok(meshes.every(m => m.material.color.getHex() === 0));
  materials.dispose(); resources.dispose();
});
