import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { installAvatarMaterials } from '../../src/rendering/avatar-materials.js';
import { CHARACTER_STYLE_PRESETS, applyCharacterStyle } from '../../src/rendering/character-style.js';

const model = new URL('../../public/assets/cyrene-reactions-v12/avatar.glb', import.meta.url);
const manifestFile = new URL('manifest.json', model);
const real = { skip: (!existsSync(model) || !existsSync(manifestFile)) && 'Requires the local private adult v12 model and manifest.' };
const renderer = { getContext: () => ({ STENCIL_BITS: 8, getParameter: () => 8 }), capabilities: { getMaxAnisotropy: () => 1 } };
const bodyName = 'Cyrene_00_Mat_Body_S';
const usesNeck = material => material.defines?.CYRENE_NECK_BLEND === 1;

test('a Body_S lookalike gets neither the attribute nor the shader variant, with or without outlines', async () => {
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry(), original = new THREE.MeshBasicMaterial();
  original.name = `WEB__${bodyName}`;
  const mesh = new THREE.Mesh(geometry, original); root.add(mesh);
  const record = { name: original.name, sourceName: bodyName, role: 'body', renderer: 'Body', sourceSlot: 1 };
  const materials = await installAvatarMaterials({ root, renderer, baseUrl: 'http://localhost/', manifest: { materials: [record] } });
  try {
    for (const outlines of [true, false]) {
      materials.setFeatures({ outlines, frontlitReference: true }); materials.setRenderPass('beauty');
      assert.equal(materials.getDebugState().neckBlend.enabled, false);
      assert.ok(materials.getDebugState().neckBlend.reason);
      assert.equal(geometry.getAttribute('avatarNeckBlend'), undefined);
      mesh.traverse(o => { if (o.isMesh) assert.equal(usesNeck(o.material), false); });
    }
    // The endpoints use one face recipe. Only diffusion reception fades out;
    // donor energy must stay unchanged even where it blurs outside this band.
    const { fragmentShader: fs } = mesh.material;
    assert.match(fs, /color = avatarFaceFill\(color, mainSample\.rgb\)/);
    assert.match(fs, /controlledLightColor\(avatarFaceFill\(mainSample\.rgb, mainSample\.rgb\), 1\.0\)/);
    assert.match(fs, /source\.g \*= 1\.0 - neckFill;/);
    assert.doesNotMatch(fs, /source(?:\.r|\.rg|\.rgb)? \*= 1\.0 - neckFill/);
    const blend = fs.indexOf('color = mix(color, faceLit, neckFill)');
    assert.ok(blend > fs.indexOf('color = surfacePolishHighlight') && blend > fs.indexOf('gl_FragColor = vec4(source, coverage)'));
    assert.match(fs, /#ifdef CYRENE_NECK_BLEND\s+if \(neckFill > 0\.0\)/);
  } finally { materials.dispose(); original.dispose(); geometry.dispose(); }
});

test('actual GLB installs the variant on Body_S beauty only and shares the live face fill across all seven presets', real, async t => {
  const bytes = readFileSync(model), modelSha256 = createHash('sha256').update(bytes).digest('hex');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  // Keep the actual loader, primitive association, bind geometry and records.
  // This is a routing test; texture decoding and pixel comparisons belong to GPU QA.
  const noPixels = () => new THREE.Texture({ width: 1, height: 1 });
  const loader = new GLTFLoader().register(() => ({ name: 'NO_TEST_TEXTURE_IO', loadTexture: async () => noPixels() }));
  const { scene: root, parser } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  t.mock.method(THREE.TextureLoader.prototype, 'loadAsync', async () => noPixels());
  const sources = [];
  root.traverse(o => { if (o.isMesh) sources.push({ mesh: o, original: o.material, geometry: o.geometry, index: o.geometry.index }); });
  const materials = await installAvatarMaterials({ root, renderer, baseUrl: 'http://localhost/', manifest,
    modelIdentity: { modelSha256, modelJson: parser.json, parserAssociations: parser.associations } });
  try {
    const active = sources.filter(({ mesh }) => usesNeck(mesh.material));
    assert.deepEqual(active.map(({ original }) => original.name), [`WEB__${bodyName}`]);
    const body = active[0].mesh, weights = body.geometry.getAttribute('avatarNeckBlend');
    const face = sources.find(({ original }) => original.name === 'WEB__Cyrene_00_Mat_Face').mesh.material;
    assert.equal(weights.itemSize, 1); assert.ok(weights.version === 0);
    assert.ok(weights.array.some(w => w > 0 && w < 1));
    for (const { mesh, geometry, index } of sources) {
      assert.equal(mesh.geometry, geometry); assert.equal(geometry.index, index);
      if (mesh !== body) assert.equal(geometry.getAttribute('avatarNeckBlend'), undefined);
      mesh.traverse(o => { if (o.userData.avatarAuxiliary) assert.equal(usesNeck(o.material), false); });
    }
    const actor = { id: 'cyrene', getViewState: materials.getViewState, setRenderFeatures: materials.setFeatures,
      setSurfacePolish: materials.setSurfacePolish, setLighting: materials.setLighting, resetLighting: materials.resetLighting };
    for (const { id } of CHARACTER_STYLE_PRESETS) {
      assert.equal(applyCharacterStyle(actor, id), true);
      assert.equal(usesNeck(body.material), true);
      assert.equal(materials.getDebugState().neckBlend.enabled, true);
      materials.setLighting({ color: '#cd86ee', intensity: .73, azimuth: 167, shadowBrightness: .25 });
      for (const key of ['uReferenceLighting', 'uScreenshotReference', 'uFrontlitReference', 'uFaceLight', 'uFaceGain', 'uLightingColor', 'uLightingIntensity']) {
        assert.deepEqual(body.material.uniforms[key].value, face.uniforms[key].value, `${id}/${key}`);
      }
      assert.equal(body.geometry.getAttribute('avatarNeckBlend'), weights);
      assert.equal(body.material.uniforms.uIsFace.value, 0, 'Body must never acquire face-only details or blush');
      assert.equal(body.material.uniforms.uLaurelEmission.value, 0);
    }
    materials.useFallback('routing test');
    assert.equal(materials.getDebugState().neckBlend.enabled, false);
    assert.equal(body.material.isMeshBasicMaterial, true); assert.equal(usesNeck(body.material), false);
  } finally { materials.dispose(); }
});
