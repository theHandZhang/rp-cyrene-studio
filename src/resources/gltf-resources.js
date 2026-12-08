import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Own only resources created by one GLTF load, including late parser results.
 * Sets deduplicate shared instance geometry/textures.
 */
export function createGltfResourceOwner() {
  const resources = { geometries: new Set(), materials: new Set(), textures: new Set(), skeletons: new Set(), instances: new Set() };
  const released = new WeakSet(), closedImages = new WeakSet();
  let disposed = false;
  function release(value) {
    if (!value || released.has(value)) return;
    released.add(value);
    value.dispose?.();
    if (value.isTexture) {
      const images = Array.isArray(value.source?.data) ? value.source.data : [value.source?.data];
      for (const image of images) if (image && typeof image.close === 'function' && !closedImages.has(image)) {
        closedImages.add(image); image.close();
      }
    }
  }
  function add(kind, value) {
    if (!value) return;
    resources[kind].add(value);
    if (disposed) release(value);
  }
  function material(value) {
    if (!value) return;
    for (const entry of Object.values(value)) if (entry?.isTexture) add('textures', entry);
    for (const uniform of Object.values(value.uniforms ?? {})) {
      for (const entry of Array.isArray(uniform.value) ? uniform.value : [uniform.value]) if (entry?.isTexture) add('textures', entry);
    }
    add('materials', value);
  }
  function collect(value) {
    if (!value) return;
    if (Array.isArray(value)) { value.forEach(collect); return; }
    if (value.isTexture) { add('textures', value); return; }
    if (value.isMaterial) { material(value); return; }
    if (value.isBufferGeometry) { add('geometries', value); return; }
    if (value.isObject3D) {
      value.traverse((object) => {
        if (object.geometry) add('geometries', object.geometry);
        if (object.skeleton) add('skeletons', object.skeleton);
        if (object.isInstancedMesh) add('instances', object);
        if (object.material) (Array.isArray(object.material) ? object.material : [object.material]).forEach(material);
      });
    } else if (value.scene || value.scenes) collect(value.scenes ?? [value.scene]);
  }
  return {
    collect,
    getStats: () => ({ disposed, ...Object.fromEntries(Object.entries(resources).map(([key, values]) => [key, values.size])) }),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const values of Object.values(resources)) for (const value of values) release(value);
    },
  };
}

/** GLTFLoader tolerates failed textures by returning null: promote these to an
 * explicit resource error. Track partial/late dependency allocations on failure.
 */
export async function parseOwnedGltf(bytes, resourceBaseUrl, { ownership = createGltfResourceOwner() } = {}) {
  const failures = [];
  const manager = new LoadingManager();
  const origin = new URL(resourceBaseUrl).origin;
  manager.setURLModifier((url) => {
    const address = new URL(url, resourceBaseUrl);
    if (!['data:', 'blob:'].includes(address.protocol)
      && (!['http:', 'https:'].includes(address.protocol) || address.origin !== origin)) {
      throw new Error('GLTF references a non-local resource.');
    }
    return address.href;
  });
  manager.onError = (url) => failures.push(url);
  const loader = new GLTFLoader(manager);
  loader.register((parser) => {
    // Geometry is cached below mesh dependencies. A multi-primitive mesh can
    // reject after another primitive already allocated; observe those promises
    // too, including after the owner has been disposed by the outer parse error.
    const observedGeometry = new WeakSet();
    const loadGeometries = parser.loadGeometries.bind(parser);
    parser.loadGeometries = (primitives) => {
      try { return loadGeometries(primitives); }
      finally {
        for (const entry of Object.values(parser.primitiveCache)) {
          if (observedGeometry.has(entry.promise)) continue;
          observedGeometry.add(entry.promise);
          entry.promise.then((geometry) => ownership.collect(geometry), () => {});
        }
      }
    };
    // GLTFLoader plugin factory exposes its parser. Observe only the allocation
    // promises; never replace geometry, layout, material definitions or animation.
    const original = parser.getDependency.bind(parser);
    parser.getDependency = (type, index) => {
      const result = original(type, index);
      if (['mesh', 'scene', 'material', 'texture'].includes(type)) {
        result.then((value) => ownership.collect(value), () => {});
      }
      return result;
    };
    return { name: 'WEB_GLTF_RESOURCE_OWNERSHIP', afterRoot: (result) => { ownership.collect(result); } };
  });
  try {
    const gltf = await loader.parseAsync(bytes, resourceBaseUrl);
    ownership.collect(gltf);
    if (failures.length) throw new Error(`GLTF resource failed: ${failures.join(', ')}`);
    return { gltf, ownership };
  } catch (error) {
    ownership.dispose();
    throw error;
  }
}
