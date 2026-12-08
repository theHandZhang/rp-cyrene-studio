import * as THREE from 'three';

export const MINI_SKIRT_MODEL_SHA256 = '68af9fcb059bb26f06080de15765eb1a2a6812b6c62d74daab03f50819547fb1';
const ROWS = 7, COLUMNS = 16;
const MAX_ANGLE = Math.PI * 25 / 180;
const CLEARANCE = .003;
const MAX_PASSES = 18;
const EPSILON = 1e-10;
const nameOf = node => node.userData?.name || node.name;

/** A deterministic, source-bound Web garment clearance correction, not MMD physics.
 * Only sixteen inner-skirt and thirteen corresponding lower-coat root quaternions
 * are written. Their source-authored layer order moves together. Source vertices,
 * skin weights, inverse binds, body/face bones and animation time remain untouched.
 * All measurements are in the lower-body bone's coordinate system, so actor/world
 * placement and camera cannot change the correction. Unselected/paused poses are
 * idempotent: there is no integration clock, velocity, or accumulated rotation.
 */
export function createMiniSkirtClearance({ root, modelSha256, clips = [] } = {}) {
  let disposed = false, enabled = true, reason = null;
  let columns, lower, colliders, vertices, samples;
  let last = null;
  const fail = message => { throw new Error(message); };
  try {
    if (modelSha256 !== MINI_SKIRT_MODEL_SHA256) fail('skirt source model identity mismatch');
    if (!root?.traverse) fail('skirt source root missing');
    const bones = new Map(), meshes = [];
    root.traverse(node => {
      if (node.isBone) { const name = nameOf(node); if (bones.has(name)) fail(`duplicate source bone: ${name}`); bones.set(name, node); }
      if (node.isSkinnedMesh && !node.userData?.companionAuxiliary && !node.userData?.avatarAuxiliary) meshes.push(node);
    });
    lower = bones.get('下半身'); if (!lower) fail('source lower-body bone missing');
    const skirt = new Map(), garmentIds = new Set(), coatBones = new Set();
    columns = Array.from({ length: COLUMNS }, (_, column) => {
      const chain = Array.from({ length: ROWS }, (_, row) => {
        const bone = bones.get(`裙_${row}_${column}`);
        if (!bone) fail(`source skirt bone missing: ${row}/${column}`);
        if (bone.quaternion.angleTo(new THREE.Quaternion()) > 1e-6) fail('source skirt rest rotation mismatch');
        skirt.set(bone, column); garmentIds.add(bone.uuid);
        return bone;
      });
      chain.forEach((bone, row) => { if (bone.parent !== (row ? chain[row - 1] : lower)) fail('source skirt hierarchy mismatch'); });
      return { root: chain[0], chain, rest: chain[0].quaternion.clone(), pivot: chain[0].position.clone(), axis: new THREE.Vector3(), angle: 0, rotation: new THREE.Quaternion() };
    });
    // These source coat chains are also unanimated. Moving matching lower-coat
    // roots with the skirt keeps the inner layer behind the outer layer, instead
    // of replacing thigh clipping with a white patch through the purple coat.
    for (let column = 2; column <= 14; column++) {
      let parent = lower;
      for (let row = 0; row < 10; row++) {
        const bone = bones.get(`外套_${row}_${column}`);
        if (!bone || bone.parent !== parent || bone.quaternion.angleTo(new THREE.Quaternion()) > 1e-6) fail('source coat hierarchy or rest rotation mismatch');
        garmentIds.add(bone.uuid); coatBones.add(bone);
        if (row === 0) columns[column].coat = { root: bone, rest: bone.quaternion.clone() };
        parent = bone;
      }
    }
    if (columns[2].coat.root.position.distanceTo(new THREE.Vector3(.0698992, .028554, .0634538)) > 3e-5) fail('source coat anchor mismatch');
    const coatCoverage = [];
    for (const mesh of meshes) {
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      if (!position || !skinIndex || !skinWeight) continue;
      let count = 0;
      for (let index = 0; index < position.count; index++) {
        let weight = 0;
        for (let component = 0; component < 4; component++) if (coatBones.has(mesh.skeleton.bones[skinIndex.getComponent(index, component)])) weight += skinWeight.getComponent(index, component);
        if (weight > .00001) count++;
      }
      if (count) coatCoverage.push(`${position.count}:${count}`);
    }
    if (coatCoverage.sort().join('|') !== ['1324:226', '1240:226', '2893:130', '558:558'].sort().join('|')) fail('exact source lower-coat primitive coverage mismatch');
    for (const clip of clips) for (const track of clip.tracks ?? []) {
      const target = THREE.PropertyBinding.parseTrackName(track.name).nodeName;
      if (garmentIds.has(target) || /^(裙|外套)_\d+_\d+$/.test(target ?? '')) fail('source animation already owns garment bones');
    }
    const center = columns.reduce((sum, column) => sum.add(column.pivot), new THREE.Vector3()).multiplyScalar(1 / COLUMNS);
    for (const column of columns) {
      const radial = column.pivot.clone().sub(center); radial.y = 0;
      if (radial.length() < .025 || radial.length() > .12) fail('source skirt root dimensions mismatch');
      radial.normalize(); column.axis.set(-radial.z, 0, radial.x);
    }
    if (Math.abs(columns[0].pivot.y - .00062102079) > 2e-5 || Math.abs(columns[0].pivot.z - .0717070922) > 2e-5) fail('source skirt anchor mismatch');
    const bodyMeshes = meshes.filter(mesh => mesh.geometry.attributes.position?.count === 4316 && mesh.geometry.index?.count === 20406);
    if (bodyMeshes.length !== 1) fail('exact source skin primitive missing or ambiguous');
    const body = bodyMeshes[0];
    const lowerReference = body.skeleton.boneInverses[body.skeleton.bones.indexOf(lower)];
    colliders = ['左', '右'].map(side => {
      const thigh = bones.get(`${side}足D`), knee = bones.get(`${side}ひざD`);
      if (!thigh || !knee) fail('source leg chain missing');
      const thighIndex = body.skeleton.bones.indexOf(thigh), kneeIndex = body.skeleton.bones.indexOf(knee);
      if (thighIndex < 0 || kneeIndex < 0) fail('source skin leg binding missing');
      const thighBind = body.skeleton.boneInverses[thighIndex].clone().invert();
      const kneeBind = body.skeleton.boneInverses[kneeIndex].clone().invert();
      const start = new THREE.Vector3().setFromMatrixPosition(thighBind), end = new THREE.Vector3().setFromMatrixPosition(kneeBind);
      const axis = end.clone().sub(start), length = axis.length(); axis.normalize();
      if (Math.abs(length - .32836222) > 2e-4) fail('source thigh length mismatch');
      const bins = Array.from({ length: 10 }, () => ({ count: 0, radius: 0 }));
      const { position, skinIndex, skinWeight } = body.geometry.attributes;
      const point = new THREE.Vector3();
      for (let index = 0; index < position.count; index++) {
        let weight = 0;
        for (let component = 0; component < 4; component++) if (skinIndex.getComponent(index, component) === thighIndex) weight += skinWeight.getComponent(index, component);
        if (weight < .25) continue;
        point.fromBufferAttribute(position, index).applyMatrix4(body.bindMatrix).sub(start);
        const t = point.dot(axis) / length;
        if (t < 0 || t > 1) continue;
        const radius = point.addScaledVector(axis, -t * length).length();
        const bin = bins[Math.min(9, Math.floor(t * 10))]; bin.count++; bin.radius = Math.max(bin.radius, radius);
      }
      if (bins.slice(2).some(bin => bin.count < 5 || bin.radius < .035 || bin.radius > .085)) fail('source thigh surface profile mismatch');
      // The source has no .25+ thigh-weight surface samples in its first two bins;
      // extend the first measured upper-thigh radius, never invent a larger pelvis.
      bins[0].radius = bins[1].radius = bins[2].radius;
      return { side, thigh, knee, bins, length, restStart: start.clone().applyMatrix4(lowerReference), restAxis: end.clone().applyMatrix4(lowerReference).sub(start.clone().applyMatrix4(lowerReference)), start: new THREE.Vector3(), end: new THREE.Vector3(), axis: new THREE.Vector3(), axisLengthSq: 0 };
    });
    vertices = []; samples = [];
    const geometrySeen = new Set(), pointKeys = new Map(), sampleKeys = new Set();
    const addSample = entries => {
      const key = entries.map(([vertex, weight]) => `${vertex.id}:${weight}`).sort().join('|');
      if (!sampleKeys.has(key)) { sampleKeys.add(key); samples.push(entries); }
    };
    let affectedMeshes = 0;
    for (const mesh of meshes) {
      const geometry = mesh.geometry;
      if (geometrySeen.has(geometry)) continue;
      geometrySeen.add(geometry);
      const { position, skinIndex, skinWeight } = geometry.attributes;
      if (!position || !skinIndex || !skinWeight || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4) continue;
      const hasSkirt = Array.from({ length: position.count }, (_, index) => {
        let total = 0;
        for (let component = 0; component < 4; component++) if (skirt.has(mesh.skeleton.bones[skinIndex.getComponent(index, component)])) total += skinWeight.getComponent(index, component);
        return total;
      });
      if (!hasSkirt.some(weight => weight > .01)) continue;
      affectedMeshes++;
      if (![383, 400].includes(position.count)) fail('unexpected source material has skirt influence');
      const selected = new Set();
      const triangles = [];
      const index = geometry.index;
      if (!index) fail('source skirt primitive is not indexed');
      for (let i = 0; i < index.count; i += 3) {
        const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        if (ids.some(id => hasSkirt[id] > .05)) { triangles.push(ids); ids.forEach(id => selected.add(id)); }
      }
      const byIndex = new Map();
      for (const index of selected) {
        const bindings = Array.from({ length: 4 }, (_, component) => {
          const boneIndex = skinIndex.getComponent(index, component), bone = mesh.skeleton.bones[boneIndex];
          return { bone, inverse: mesh.skeleton.boneInverses[boneIndex], weight: skinWeight.getComponent(index, component), column: skirt.get(bone) ?? -1 };
        }).filter(binding => binding.weight > 0);
        const key = [position.getX(index), position.getY(index), position.getZ(index), ...bindings.flatMap(binding => [nameOf(binding.bone), binding.weight])].join(',');
        let vertex = pointKeys.get(key);
        if (!vertex) {
          vertex = { id: vertices.length, mesh, index, bindings, restPoint: new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(mesh.bindMatrix).applyMatrix4(lowerReference), base: new THREE.Vector3(), parts: new Map(), point: new THREE.Vector3() };
          for (const binding of bindings) if (binding.column >= 0 && !vertex.parts.has(binding.column)) vertex.parts.set(binding.column, { weight: 0, offset: new THREE.Vector3(), rotated: new THREE.Vector3(), derivative: new THREE.Vector3() });
          vertices.push(vertex); pointKeys.set(key, vertex);
        }
        byIndex.set(index, vertex);
      }
      for (const ids of triangles) {
        const v = ids.map(id => byIndex.get(id));
        v.forEach(vertex => addSample([[vertex, 1]]));
        addSample(v.map(vertex => [vertex, 1 / 3]));
        for (let i = 0; i < 3; i++) addSample([[v[i], .5], [v[(i + 1) % 3], .5]]);
      }
    }
    if (affectedMeshes !== 3 || vertices.length < 200 || samples.length < 500) fail('exact source skirt primitive coverage mismatch');
  } catch (error) { reason = error.message ?? String(error); enabled = false; }

  const lowerInverse = new THREE.Matrix4(), matrix = new THREE.Matrix4(), raw = new THREE.Vector3(), value = new THREE.Vector3();
  const samplePoint = new THREE.Vector3(), closest = new THREE.Vector3(), normal = new THREE.Vector3();
  const gradient = new Float64Array(COLUMNS), increments = new Float64Array(COLUMNS);
  function restore() {
    if (disposed || reason || !columns) return false;
    last = null;
    for (const column of columns) { column.root.quaternion.copy(column.rest); column.coat?.root.quaternion.copy(column.coat.rest); column.angle = 0; }
    root.updateMatrixWorld(true);
    return true;
  }
  function preparePose() {
    restore(); lowerInverse.copy(lower.matrixWorld).invert();
    for (const collider of colliders) {
      collider.start.setFromMatrixPosition(collider.thigh.matrixWorld).applyMatrix4(lowerInverse);
      collider.end.setFromMatrixPosition(collider.knee.matrixWorld).applyMatrix4(lowerInverse);
      collider.axis.copy(collider.end).sub(collider.start); collider.axisLengthSq = collider.axis.lengthSq();
    }
    for (const vertex of vertices) {
      vertex.base.set(0, 0, 0);
      for (const part of vertex.parts.values()) { part.weight = 0; part.offset.set(0, 0, 0); }
      // Mesh.getVertexPosition applies the current native morph before skinning;
      // using the base class avoids applying the skeletal transform twice.
      THREE.Mesh.prototype.getVertexPosition.call(vertex.mesh, vertex.index, raw);
      raw.applyMatrix4(vertex.mesh.bindMatrix);
      for (const binding of vertex.bindings) {
        matrix.multiplyMatrices(binding.bone.matrixWorld, binding.inverse);
        value.copy(raw).applyMatrix4(matrix).applyMatrix4(lowerInverse);
        if (binding.column < 0) vertex.base.addScaledVector(value, binding.weight);
        else {
          const part = vertex.parts.get(binding.column);
          part.weight += binding.weight;
          part.offset.addScaledVector(value.sub(columns[binding.column].pivot), binding.weight);
        }
      }
    }
  }
  function evaluateVertices() {
    for (const column of columns) column.rotation.setFromAxisAngle(column.axis, column.angle);
    for (const vertex of vertices) {
      vertex.point.copy(vertex.base);
      for (const [columnIndex, part] of vertex.parts) {
        const column = columns[columnIndex];
        part.rotated.copy(part.offset).applyQuaternion(column.rotation);
        part.derivative.crossVectors(column.axis, part.rotated);
        vertex.point.addScaledVector(column.pivot, part.weight).add(part.rotated);
      }
    }
  }
  function contact(collider, point) {
    const t = THREE.MathUtils.clamp(value.copy(point).sub(collider.start).dot(collider.axis) / collider.axisLengthSq, 0, 1);
    closest.copy(collider.start).addScaledVector(collider.axis, t);
    normal.copy(point).sub(closest); const distance = normal.length();
    normal.multiplyScalar(1 / Math.max(distance, EPSILON));
    const bin = Math.min(9, Math.floor(t * 10));
    // Linear interpolation between measured bin maxima, with upper-thigh extension.
    const next = Math.min(9, bin + 1), blend = t * 10 - bin;
    const radius = THREE.MathUtils.lerp(collider.bins[bin].radius, collider.bins[next].radius, blend);
    return radius + CLEARANCE - distance;
  }
  function inspect(generateIncrements) {
    let maximum = 0, count = 0;
    if (generateIncrements) increments.fill(0);
    for (const sample of samples) {
      if (!sample.restDepth) {
        const rest = new THREE.Vector3();
        for (const [vertex, weight] of sample) rest.addScaledVector(vertex.restPoint, weight);
        // Bind geometry is the source rest reference, NOT the animated pose at
        // installation. Circumscribed thigh profiles can overlap a clean fitted
        // garment at rest. Preserve that authored fit and correct only additional
        // penetration caused by animation, avoiding permanent side/back flare.
        sample.restDepth = colliders.map(collider => Math.max(0, contact({ ...collider, start: collider.restStart, axis: collider.restAxis, axisLengthSq: collider.restAxis.lengthSq() }, rest)));
      }
      samplePoint.set(0, 0, 0);
      for (const [vertex, weight] of sample) samplePoint.addScaledVector(vertex.point, weight);
      for (let colliderIndex = 0; colliderIndex < colliders.length; colliderIndex++) {
        const collider = colliders[colliderIndex];
        const penetration = contact(collider, samplePoint) - sample.restDepth[colliderIndex];
        if (penetration <= 1e-8) continue;
        maximum = Math.max(maximum, penetration); count++;
        if (!generateIncrements) continue;
        gradient.fill(0);
        for (const [vertex, weight] of sample) for (const [column, part] of vertex.parts) gradient[column] += weight * normal.dot(part.derivative);
        let norm = 0;
        for (let column = 0; column < COLUMNS; column++) { gradient[column] = Math.max(0, gradient[column]); norm += gradient[column] ** 2; }
        if (norm < EPSILON) continue;
        for (let column = 0; column < COLUMNS; column++) increments[column] = Math.max(increments[column], penetration * gradient[column] / norm);
      }
    }
    return { maximum, count };
  }
  function update() {
    if (disposed || reason) return false;
    preparePose(); evaluateVertices();
    const before = inspect(false); let after = before, passes = 0;
    for (; enabled && passes < MAX_PASSES && after.maximum > .00008; passes++) {
      inspect(true); let changed = false;
      const target = columns.map((column, index) => Math.min(MAX_ANGLE, column.angle + Math.min(.06, increments[index] * 1.015)));
      // An outward-only neighboring floor prevents isolated narrow spikes; it
      // cannot pull an already-cleared panel back through the leg.
      for (let column = 0; column < COLUMNS; column++) {
        const next = Math.max(target[column], target[(column + 15) % 16] * .30, target[(column + 1) % 16] * .30);
        if (next > columns[column].angle + 1e-10) changed = true;
        columns[column].angle = next;
      }
      evaluateVertices(); after = inspect(false);
      if (!changed) break;
    }
    for (const column of columns) column.root.quaternion.copy(column.rest).premultiply(column.rotation);
    for (const column of columns) if (column.coat) column.coat.root.quaternion.copy(column.coat.rest).premultiply(column.rotation);
    root.updateMatrixWorld(true);
    last = { iterations: passes, sampleCount: samples.length, vertexCount: vertices.length,
      penetrationBefore: before.maximum, penetrationAfter: after.maximum,
      contactsBefore: before.count, contactsAfter: after.count,
      maximumAngle: Math.max(...columns.map(column => column.angle)),
      saturatedColumns: columns.flatMap((column, index) => column.angle >= MAX_ANGLE - 1e-8 ? [index] : []) };
    return true;
  }
  return {
    update,
    restore,
    resetForCapture() {
      if (disposed || reason) return false;
      enabled = true;
      // update() restores the skirt and coat roots before solving the idle pose.
      return update();
    },
    setEnabled(value) {
      if (disposed || reason || typeof value !== 'boolean') return false;
      enabled = value;
      update();
      return true;
    },
    getState() {
      return { available: !reason, enabled: enabled && !disposed, disposed, reason,
        modelSha256: MINI_SKIRT_MODEL_SHA256, method: 'source-rest-referenced thigh clearance / coordinated native skirt and lower-coat roots',
        units: 'source lower-body local meters; angles radians', clearance: CLEARANCE, angleLimit: MAX_ANGLE,
        ...(last ?? {}), rootAngles: columns?.map((column, index) => ({ name: `裙_0_${index}`, angle: column.angle })) ?? [],
        coatAngles: columns?.flatMap((column, index) => column.coat ? [{ name: `外套_0_${index}`, angle: column.angle }] : []) ?? [],
        controlledRootCount: reason ? 0 : 29, sourceSkirtBoneCount: 112, sourceCoatBoneCount: 130,
        profiles: colliders?.map(collider => ({ side: collider.side, length: collider.length, bins: collider.bins.map(bin => ({ ...bin })) })) ?? [] };
    },
    dispose() { if (disposed) return; if (!reason) restore(); disposed = true; enabled = false; },
  };
}
