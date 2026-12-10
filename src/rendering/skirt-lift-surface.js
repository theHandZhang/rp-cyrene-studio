import { BufferAttribute, BufferGeometry, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { skirtLiftFrame } from '../animation/hand-poses/skirt_lift.js';

// Read the verified dress once, after the native idle(0) sample. The source
// positions, skin, index and authored normals are never written to.
function restSurface(body, actor, { weights, faces }) {
  const base = body.geometry.attributes, skin = body.skeleton;
  const toActor = actor.matrixWorld.clone().invert().multiply(body.matrixWorld);
  const toBind = toActor.clone().multiply(body.bindMatrixInverse);
  const transforms = skin.bones.map((bone, j) =>
    toBind.clone().multiply(bone.matrixWorld).multiply(skin.boneInverses[j]).multiply(body.bindMatrix));
  const cache = new Map(), direction = new Vector3();
  function source(id) {
    if (cache.has(id)) return cache.get(id);
    const point = body.getVertexPosition(id, new Vector3()).applyMatrix4(toActor);
    const normal = new Vector3();
    for (let j = 0; j < 4; j++) {
      const w = base.skinWeight.getComponent(id, j);
      if (!w) continue;
      const m = transforms[base.skinIndex.getComponent(id, j)];
      normal.addScaledVector(direction.fromBufferAttribute(base.normal, id).transformDirection(m), w);
    }
    const result = { point, normal: normal.normalize() };
    cache.set(id, result);
    return result;
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(faces.flat());
  const positions = new Float32Array(weights.length * 3), normals = new Float32Array(positions.length);
  const p = new Vector3(), n = new Vector3();
  weights.forEach((row, i) => {
    p.setScalar(0); n.setScalar(0);
    for (const [id, w] of row) {
      const sample = source(id);
      p.addScaledVector(sample.point, w); n.addScaledVector(sample.normal, w);
    }
    p.toArray(positions, 3 * i); n.normalize().toArray(normals, 3 * i);
  });
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  // Includes both UV sets and the material-specific outline and shading masks.
  for (const [name, attr] of Object.entries(base)) {
    if (['position', 'normal', 'skinIndex', 'skinWeight', 'tangent'].includes(name)) continue;
    const array = new Float32Array(weights.length * attr.itemSize);
    weights.forEach((row, i) => {
      for (const [id, w] of row) for (let c = 0; c < attr.itemSize; c++)
        array[i * attr.itemSize + c] += w * attr.getComponent(id, c);
    });
    geometry.setAttribute(name, new BufferAttribute(array, attr.itemSize));
  }
  return geometry;
}

// Compile immutable relative morph targets once. Transport the original smooth
// shading normal by the local change in surface direction (including UV splits).
// During playback only two GPU weights change, never a CPU vertex buffer.
function compileMorphs(geometry, data, frames) {
  const { position, normal } = geometry.attributes;
  const scratch = new BufferGeometry();
  scratch.setIndex(geometry.index);
  const points = new Float32Array(position.array);
  scratch.setAttribute('position', new BufferAttribute(points, 3));
  scratch.computeVertexNormals();
  const reference = scratch.attributes.normal.clone();
  const a = new Vector3(), b = new Vector3(), q = new Quaternion();
  geometry.morphTargetsRelative = true;
  const morphs = geometry.morphAttributes;
  morphs.position = []; morphs.normal = [];
  for (const frame of frames) {
    const delta = data.sample(frame, new Float32Array(points.length));
    const normals = new Float32Array(points.length);
    for (let j = 0; j < points.length; j++) points[j] = position.array[j] + delta[j];
    scratch.computeVertexNormals();
    for (let i = 0; i < position.count; i++) {
      a.fromBufferAttribute(reference, i);
      b.fromBufferAttribute(scratch.attributes.normal, i);
      if (a.lengthSq() < .01 || b.lengthSq() < .01) continue;
      q.setFromUnitVectors(a.normalize(), b.normalize());
      a.fromBufferAttribute(normal, i);
      b.copy(a).applyQuaternion(q).sub(a).toArray(normals, i * 3);
    }
    morphs.position.push(new BufferAttribute(delta, 3));
    morphs.normal.push(new BufferAttribute(normals, 3));
  }
  scratch.dispose();
}

export function bindSkirtLiftSurface(actor, body, data) {
  const pelvis = actor.getObjectByName('Root_M');
  if (!pelvis?.isBone || !body?.isSkinnedMesh || body.geometry.attributes.position.count !== 5894)
    throw new Error('Missing verified skirt lift surface');
  actor.updateWorldMatrix(true, true);
  const original = body.geometry, layers = [];
  actor.traverse(node => {
    if (node.isMesh && node.geometry === original) layers.push(node);
  });
  const local = new Matrix4().copy(pelvis.matrixWorld).invert().multiply(actor.matrixWorld);
  const garment = restSurface(body, actor, data);
  const intact = new BufferGeometry(), omit = new Set(data.omit);
  intact.attributes = { ...original.attributes };
  intact.setIndex(Array.from(original.index.array).filter((_, i) => !omit.has(Math.floor(i / 3))));
  const frames = data.frameIndices.slice(1, -1);
  let patches = null, active = false;
  function prepare() {
    compileMorphs(garment, data, frames);
    data = null;
    patches = layers.map(layer => {
      const mesh = new Mesh(garment, layer.material);
      mesh.name = 'SkirtLift__' + layer.name;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(local);
      mesh.renderOrder = layer.renderOrder;
      mesh.frustumCulled = false;
      mesh.userData.avatarAuxiliary = true;
      pelvis.add(mesh);
      return mesh;
    });
  }
  function syncLayers() {
    if (!active) return;
    patches.forEach((mesh, i) => {
      mesh.material = layers[i].material;
      mesh.visible = body.visible && layers[i].visible;
      mesh.layers.mask = layers[i].layers.mask;
    });
  }
  function reset() {
    if (!active) return;
    active = false;
    layers.forEach((layer, i) => {
      layer.geometry = original;
      patches[i].visible = false;
    });
  }
  return {
    reset, syncLayers,
    update(state) {
      if (state.activePosture !== 'skirt_lift') return reset();
      const frame = skirtLiftFrame(state.bodyStage, state.stageTime);
      if (frame <= frames[0] - 1 || frame >= frames.at(-1) + 1) return reset();
      if (!patches) prepare();
      if (!active) {
        active = true;
        for (const layer of layers) layer.geometry = intact;
        syncLayers();
      }
      const t = frame - frames[0], i = Math.floor(t), fraction = t - i;
      for (const mesh of patches) {
        const weights = mesh.morphTargetInfluences;
        weights.fill(0);
        if (i >= 0) weights[i] = 1 - fraction;
        if (i + 1 < weights.length) weights[i + 1] = fraction;
      }
    },
    dispose() {
      reset();
      for (const mesh of patches ?? []) mesh.removeFromParent();
      intact.dispose(); garment.dispose();
    },
  };
}
