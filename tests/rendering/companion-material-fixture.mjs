import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { pngDimensions } from '../../scripts/lib/render-output.mjs';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';
import { loadCompanionRenderSource } from '../../src/resources/companion-render-source.js';

export function companionFixture(id) {
  const model = new URL('../../public/assets/companions-v1/' + id + '/model.glb', import.meta.url);
  const sidecar = new URL('../../public/assets/companions-render-v1/' + id + '.json', import.meta.url);
  const real = { skip: (!existsSync(model) || !existsSync(sidecar)) && 'Requires the local companion GLB and verified PMX sidecar.' };
  return { real, fixture: () => load(id, model, sidecar) };
}

async function load(id, model, sidecar) {
  const bytes = readFileSync(model), source = readFileSync(sidecar);
  const modelSha256 = createHash('sha256').update(bytes).digest('hex');
  // Keep real GLB associations, geometry and PNG header dimensions, without a DOM image decoder.
  const loader = new GLTFLoader().register(parser => ({ name: 'NO_TEST_IMAGE_IO', loadTexture: async index => {
    const image = parser.json.images[parser.json.textures[index].source];
    const texture = new THREE.Texture(); texture.name = image.name;
    if (image.mimeType === 'image/png') {
      const view = await parser.getDependency('bufferView', image.bufferView);
      texture.image = pngDimensions(Buffer.from(view));
    }
    texture.flipY = false; texture.colorSpace = THREE.SRGBColorSpace; return texture;
  } }));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const resources = createGltfResourceOwner(); resources.collect(gltf.scene);
  const prepare = () => loadCompanionRenderSource({ id, modelSha256, gltf,
    baseUrl: 'http://localhost/', fetchImpl: async () => new Response(source) });
  return { resources, root: gltf.scene, prepare };
}

export function compile(material) {
  const { vertexShader, fragmentShader, uniforms } = material.isShaderMaterial ? material : THREE.ShaderLib.basic;
  const shader = { vertexShader, fragmentShader, uniforms: { ...uniforms } };
  material.onBeforeCompile(shader);
  return shader;
}

export function assertUntinted(mesh) {
  const { uniforms } = compile(mesh.material);
  assert.equal(mesh.material.defines?.MINI_FACE_BLUSH, undefined, mesh.name);
  assert.equal(mesh.material.defines?.MEM_FACE_BLUSH, undefined, mesh.name);
  assert.equal(uniforms.uCheekWeight, undefined, mesh.name);
  assert.equal(uniforms.uMiniBlushMap, undefined, mesh.name);
  assert.equal(uniforms.uMemBlushMap, undefined, mesh.name);
}
