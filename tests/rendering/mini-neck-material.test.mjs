import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';
import { loadCompanionRenderSource, COMPANION_RENDER_SOURCES } from '../../src/resources/companion-render-source.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { applyCharacterStyle, CHARACTER_STYLE_PRESETS } from '../../src/rendering/character-style.js';

const model = new URL('../../public/assets/companions-v1/mini-cyrene/model.glb', import.meta.url);
const sidecar = new URL('../../public/assets/companions-render-v1/mini-cyrene.json', import.meta.url);
const real = { skip: (!existsSync(model) || !existsSync(sidecar)) && 'Requires the local mini GLB and verified PMX sidecar.' };
const hasBand = mat => mat.defines?.MINI_NECK_BLEND === 1;

async function fixture() {
  const bytes = readFileSync(model), source = readFileSync(sidecar);
  const modelSha256 = createHash('sha256').update(bytes).digest('hex');
  // No image decoding or WebGL in the unit test; retain the actual image names,
  // factors, primitive associations, UVs, morphs and skeleton from the GLB.
  const loader = new GLTFLoader().register(parser => ({ name: 'NO_TEST_IMAGE_IO', loadTexture: async index => {
    const texture = new THREE.Texture(); texture.name = parser.json.images[parser.json.textures[index].source].name;
    texture.flipY = false; texture.colorSpace = THREE.SRGBColorSpace; return texture;
  } }));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const resources = createGltfResourceOwner(); resources.collect(gltf.scene);
  const prepare = () => loadCompanionRenderSource({ id: 'mini-cyrene', modelSha256, gltf,
    baseUrl: 'http://localhost/', fetchImpl: async () => new Response(source) });
  return { resources, root: gltf.scene, prepare };
}

test('an unverified skin or Mem never inherits a neck variant, even from another actor', () => {
  for (const id of ['mini-cyrene', 'mem']) {
    const root = new THREE.Group(), resources = createGltfResourceOwner();
    const material = new THREE.MeshBasicMaterial({ map: new THREE.Texture() }); material.name = '肌';
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material); root.add(mesh); resources.collect(root);
    const record = { role: 'body', materialName: '肌', edgeEnabled: false, edgeScale: Array(mesh.geometry.attributes.position.count).fill(1) };
    const renderSource = { status: 'ready', sha256: COMPANION_RENDER_SOURCES[id].sha256, bindings: [{ mesh, sourceMaterial: material, record }],
      neckBlend: { enabled: true, mesh, faceMesh: mesh, attribute: new THREE.Float32BufferAttribute(mesh.geometry.attributes.position.array, 3) } };
    const materials = installCompanionMaterials({ id, root, resources, renderSource });
    try {
      assert.equal(mesh.geometry.getAttribute('miniNeckBlend'), undefined); assert.equal(hasBand(mesh.material), false);
      assert.equal(materials.getState().neckBlend?.enabled, id === 'mini-cyrene' ? false : undefined);
    } finally { materials.dispose(); resources.dispose(); }
  }
});

test('a wrong face atlas disables only the optional mini correction, not the verified companion materials', real, async () => {
  const { root, resources, prepare } = await fixture();
  try {
    root.traverse(o => { if (o.isMesh && o.material.name === '颜') o.material.map.name = 'unverified face atlas'; });
    const source = await prepare();
    assert.equal(source.status, 'ready'); assert.equal(source.neckBlend.enabled, false); assert.ok(source.neckBlend.reason);
    const materials = installCompanionMaterials({ id: 'mini-cyrene', root, resources, renderSource: source });
    try {
      assert.equal(materials.getState().status, 'enhanced'); assert.equal(materials.getState().neckBlend.enabled, false);
      root.traverse(o => { if (o.isMesh) assert.equal(hasBand(o.material), false); });
    } finally { materials.dispose(); }
  } finally { resources.dispose(); }
});

test('real mini samples the actual face map on its upper neck and preserves switches, blush, ink and all other parts', real, async () => {
  const { root, resources, prepare } = await fixture();
  const source = await prepare(); assert.equal(source.status, 'ready'); assert.equal(source.neckBlend.enabled, true, source.neckBlend.reason);
  const { mesh: skin, faceMesh: face, attribute } = source.neckBlend;
  const materials = installCompanionMaterials({ id: 'mini-cyrene', root, resources, renderSource: source, hasStencil: true });
  try {
    const beauty = skin.material, faceMat = face.material;
    const u = beauty.uniforms, f = faceMat.uniforms;
    assert.equal(attribute.itemSize, 3); assert.equal(skin.geometry.getAttribute('miniNeckBlend'), attribute);
    assert.equal(u.uMiniNeckFaceMap.value, f.uMap.value); assert.equal(u.uMiniNeckFaceMap.value.name, '颜.png');
    assert.notEqual(u.uMap.value, u.uMiniNeckFaceMap.value); assert.equal(u.uMap.value.name, '衣.png');
    assert.deepEqual(u.uMiniNeckFaceColor.value, f.uBaseColor.value); assert.deepEqual(u.uMiniNeckFaceTransform.value, f.uMapTransform.value);
    const optedIn = [];
    root.traverse(o => { if (o.isMesh && hasBand(o.material)) optedIn.push(o); }); assert.deepEqual(optedIn, [skin]);
    for (const { mesh } of source.bindings) if (mesh !== skin) assert.equal(mesh.geometry.getAttribute('miniNeckBlend'), undefined);
    assert.equal(materials.getState().jawOutline.enabled, true);
    assert.ok(face.children.some(o => o.material?.stencilFunc === THREE.NotEqualStencilFunc && o.material.depthTest));
    const actor = { id: 'mini-cyrene', getViewState: () => ({ characterRender: materials.getViewState(), lighting: materials.getLightingState() }),
      setRenderFeatures: materials.setFeatures, resetLighting: materials.resetLighting, setLighting: materials.setLighting };
    for (const { id } of CHARACTER_STYLE_PRESETS) {
      assert.equal(applyCharacterStyle(actor, id), true, id); assert.equal(materials.getState().neckBlend.enabled, true);
      materials.setLighting({ azimuth: -83, intensity: .72, color: '#db95cd', shadowBrightness: .32 });
      for (const key of ['uReferenceLighting', 'uScreenshotReference', 'uFrontlitReference', 'uFaceLight', 'uLightingColor', 'uLightingIntensity'])
        assert.deepEqual(u[key].value, f[key].value, `${id}/${key}`);
      assert.equal(u.uIsFace.value, 0); assert.equal(u.uRim.value > 0, true); assert.equal(f.uRim.value, 0);
    }
    materials.setFaceBlush(1);
    const shaders = [beauty, faceMat].map(mat => {
      const shader = { vertexShader: mat.vertexShader, fragmentShader: mat.fragmentShader, uniforms: {} };
      mat.onBeforeCompile(shader); return shader;
    });
    assert.equal(shaders[0].uniforms.uCheekWeight, undefined); assert.equal(shaders[1].uniforms.uCheekWeight.value, 1);
    for (const pass of ['emission', 'diffusion']) {
      materials.setRenderPass(pass); assert.equal(hasBand(skin.material), false); assert.equal(skin.material.color.getHex(), 0);
    }
    materials.setRenderPass('beauty'); materials.setFeatures({ toon: false, rim: true });
    assert.equal(skin.material, beauty); assert.equal(u.uToon.value, 0); assert.equal(materials.getState().neckBlend.enabled, false);
    assert.match(beauty.fragmentShader, /if \(uToon > \.5 && uEmissionPass < \.5\)/);
    materials.setFeatures({ rim: false }); assert.equal(skin.material.isMeshBasicMaterial, true); assert.equal(skin.material.map, u.uMap.value);
    materials.useFallback('original-color fallback'); assert.equal(hasBand(skin.material), false); assert.equal(materials.getState().neckBlend.enabled, false);
  } finally { materials.dispose(); resources.dispose(); }
});
