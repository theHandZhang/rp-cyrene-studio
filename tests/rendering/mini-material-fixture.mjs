import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { pngDimensions } from '../../scripts/lib/render-output.mjs';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';
import { loadCompanionRenderSource } from '../../src/resources/companion-render-source.js';

const model = new URL('../../public/assets/companions-v1/mini-cyrene/model.glb', import.meta.url);
const sidecar = new URL('../../public/assets/companions-render-v1/mini-cyrene.json', import.meta.url);
export const real = { skip: (!existsSync(model) || !existsSync(sidecar)) && 'Requires the local mini GLB and verified PMX sidecar.' };

export async function fixture() {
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
  const prepare = () => loadCompanionRenderSource({ id: 'mini-cyrene', modelSha256, gltf,
    baseUrl: 'http://localhost/', fetchImpl: async () => new Response(source) });
  return { resources, root: gltf.scene, prepare };
}
