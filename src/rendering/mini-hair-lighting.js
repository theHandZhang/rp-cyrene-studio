import * as THREE from 'three';

// Mini's PMX strand normals contain sharp lighting changes across otherwise
// continuous-looking hair sheets. Use a broad head-local volume for DIFFUSE
// lighting only. Source normals, outlines, skinned positions, UVs and morphs stay
// untouched. This is a Web approximation, not recovered game hair normals.
export const MINI_HAIR_VOLUME = Object.freeze({ blend: .92, band: Object.freeze([.48, .76]) });

export function createMiniHairLighting({ id, head, bindings = [] }) {
  const center = new THREE.Vector3(), inverseRadiiSquared = new THREE.Vector3(1, 1, 1);
  const viewToHead = new THREE.Matrix4(), normalToView = new THREE.Matrix3(), working = new THREE.Matrix4();
  const bounds = new THREE.Box3(), point = new THREE.Vector3();
  let enabled = false, vertices = 0;
  if (id === 'mini-cyrene' && head) {
    head.updateWorldMatrix(true, false);
    const worldToHead = new THREE.Matrix4().copy(head.matrixWorld).invert();
    for (const { mesh, record } of bindings) {
      if (record.role !== 'hair' || !mesh.geometry.getAttribute('position')) continue;
      mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
        mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(worldToHead);
        if (![point.x, point.y, point.z].every(Number.isFinite)) { vertices = -1; break; }
        bounds.expandByPoint(point); vertices++;
      }
      if (vertices < 0) break;
    }
    if (vertices > 0 && !bounds.isEmpty()) {
      const radii = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5);
      if ([radii.x, radii.y, radii.z].every(v => Number.isFinite(v) && v > 1e-5)) {
        bounds.getCenter(center); inverseRadiiSquared.set(1 / radii.x ** 2, 1 / radii.y ** 2, 1 / radii.z ** 2); enabled = true;
      }
    }
  }
  const uniforms = {
    uHairVolumeBlend: { value: enabled ? MINI_HAIR_VOLUME.blend : 0 },
    uHairVolumeCenter: { value: center }, uHairVolumeInverseRadiiSquared: { value: inverseRadiiSquared },
    uHairViewToHead: { value: viewToHead }, uHairNormalToView: { value: normalToView },
    uHairVolumeBand: { value: new THREE.Vector2(...MINI_HAIR_VOLUME.band) },
  };
  return {
    uniforms,
    updateCamera(camera) {
      if (!enabled) return;
      head.updateWorldMatrix(true, false);
      viewToHead.copy(head.matrixWorld).invert().multiply(camera.matrixWorld);
      normalToView.getNormalMatrix(working.copy(camera.matrixWorldInverse).multiply(head.matrixWorld));
    },
    getState() { return { enabled, blend: uniforms.uHairVolumeBlend.value, vertices, center: center.toArray(),
      band: [...MINI_HAIR_VOLUME.band], policy: 'Head-local ellipsoid diffuse normal regularization; original shading/outline normals and source buffers unchanged; reference-lighting only' }; },
  };
}
