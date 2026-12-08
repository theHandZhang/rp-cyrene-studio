import * as THREE from 'three';
import { canonicalAttributeBytes, sha256Bytes } from '../resources/hair-outline-source.js';
import { FRONTLIT_DETAIL_MODEL, FRONTLIT_DETAIL_SOURCES } from './cyrene-frontlit-details.js';

// Original Body_S primitive indices, not world-space tests or atlas-wide skin detection.
// The real-asset test reconstructs these chains from the coincident Face boundary edges.
// The front-center position has two UV-split vertices; both must get weight 1.
const seam = Object.freeze([
  16732, 16734, 16738, 16739, 16741, 16753, 16755, 16756, 16758, 16759, 16762,
  16847, 16848, 16853, 16854, 16856, 16863, 16867, 16868, 16870, 16871, 16875,
]);
// (vertex, shortest rest-surface edge path to that seam, in millionths of a
// glTF unit, rounded once). Baked on the two naked-neck index islands only:
// Body_S triangles 17906..18000 and 18044..18138. Do not weld through clothes
// or use Euclidean distance through the head. The real-asset test rebakes all
// 132 island vertices independently. Runtime just expands these sparse rows.
const distances = Object.freeze([
  16733, 10178, 16735, 17449, 16737, 7036, 16740, 11960, 16751, 7604, 16752, 10551,
  16754, 5571, 16757, 4224, 16761, 2945, 16763, 2031, 16764, 5971, 16765, 8697,
  16766, 7219, 16767, 14499, 16768, 13904, 16777, 16735, 16849, 10178, 16850, 17449,
  16852, 7036, 16855, 11960, 16862, 7604, 16866, 5571, 16869, 4224, 16872, 10551,
  16873, 17519, 16874, 2945, 16876, 2031, 16877, 8697, 16878, 7219, 16879, 5971,
  16880, 14499, 16881, 13904, 16882, 16735,
]);
const widthMicrounits = 18000;
const source = FRONTLIT_DETAIL_SOURCES.Cyrene_00_Mat_Body_S;
export const CYRENE_NECK_SOURCE = Object.freeze({
  modelSha256: FRONTLIT_DETAIL_MODEL, material: 'Cyrene_00_Mat_Body_S', vertices: source.vertices, triangles: source.triangles,
  width: widthMicrounits / 1e6, seamVertices: seam.length, transitionVertices: distances.length / 2,
  maskSha256: '29edcf4e155844cb9af99fafbee551292efaa59a82ce0fe300a601b0a17e7ef0',
});
const requireValue = (ok, message) => { if (!ok) throw Error(`Neck blend: ${message}`); };

/** Pure sparse bake: leave zero everywhere except audited slots. Do not smooth
 * here: the fragment shader eases the *interpolated* linear weight exactly once. */
export function expandNeckBlend(vertexCount, seamVertices, distancePairs, width) {
  requireValue(Number.isSafeInteger(vertexCount) && vertexCount > 0 && Number.isSafeInteger(width) && width > 0,
    'invalid vertex count or width');
  requireValue(Array.isArray(seamVertices) && seamVertices.length > 0 && Array.isArray(distancePairs) && !(distancePairs.length % 2),
    'invalid sparse rows');
  const values = new Float32Array(vertexCount);
  function set(vertex, weight) {
    requireValue(Number.isSafeInteger(vertex) && vertex >= 0 && vertex < vertexCount && values[vertex] === 0,
      'invalid or duplicate sparse vertex');
    values[vertex] = weight;
  }
  for (const v of seamVertices) set(v, 1);
  for (let i = 0; i < distancePairs.length; i += 2) {
    const d = distancePairs[i + 1];
    requireValue(Number.isSafeInteger(d) && d > 0 && d < width, 'interior distance outside blend band');
    set(distancePairs[i], 1 - d / width);
  }
  return values;
}

/** Optional, fail-closed. Never install the attribute here, or modify a source
 * channel/skin/geometry. All work is done once at material setup, never per pose. */
export async function buildCyreneNeckBlend({ mesh, record, modelSha256 }) {
  const spec = CYRENE_NECK_SOURCE;
  if (record?.sourceName !== spec.material || record.role !== 'body' || record.renderer !== 'Body' || record.sourceSlot !== 1)
    return { enabled: false, reason: 'Not the audited adult Body_S neck slot' };
  try {
    requireValue(modelSha256 === spec.modelSha256 && mesh?.isSkinnedMesh && !Array.isArray(mesh.material)
      && mesh.material?.name === `WEB__${spec.material}`, 'model/material identity mismatch');
    const geometry = mesh.geometry, position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv'), index = geometry.index;
    requireValue(position?.count === spec.vertices && position.itemSize === 3 && uv?.count === spec.vertices && uv.itemSize === 2
      && index?.itemSize === 1 && index.count === 3 * spec.triangles && geometry.groups.length === 0 && geometry.drawRange.start === 0
      && (geometry.drawRange.count === Infinity || geometry.drawRange.count === index.count), 'primitive dimensions/draw range mismatch');
    for (const [name, attribute, encoding] of [['position', position, 'sha256-float32-le'], ['uv', uv, 'sha256-float32-le'],
      ['index', index, 'sha256-uint32-le']]) {
      requireValue(await sha256Bytes(canonicalAttributeBytes(attribute, encoding)) === source[name], `${name} fingerprint mismatch`);
    }
    const joints = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight'), bones = mesh.skeleton?.bones;
    requireValue(joints?.count === spec.vertices && weights?.count === spec.vertices && joints.itemSize === 4
      && weights.itemSize === 4 && Array.isArray(bones), 'missing skin binding');
    for (const v of seam) {
      let headWeight = 0;
      for (let c = 0; c < 4; c++) {
        const joint = joints.getComponent(v, c), weight = weights.getComponent(v, c);
        requireValue(Number.isInteger(joint) && joint >= 0 && joint < bones.length && Number.isFinite(weight) && weight >= 0,
          'invalid seam skin binding');
        if (bones[joint].name === 'Head_M') headWeight += weight;
        else requireValue(weight === 0, 'seam does not move with the face');
      }
      requireValue(headWeight === 1, 'seam does not move with the face');
    }
    const values = expandNeckBlend(spec.vertices, seam, distances, widthMicrounits);
    const attribute = new THREE.BufferAttribute(values, 1);
    requireValue(await sha256Bytes(canonicalAttributeBytes(attribute, 'sha256-float32-le')) === spec.maskSha256, 'sparse weight fingerprint mismatch');
    return { enabled: true, attribute, diagnostics: { status: 'ready', material: spec.material, modelSha256, maskSha256: spec.maskSha256,
      vertices: spec.vertices, seamVertices: spec.seamVertices, transitionVertices: spec.transitionVertices,
      zeroVertices: spec.vertices - spec.seamVertices - spec.transitionVertices, width: spec.width } };
  } catch (error) { return { enabled: false, reason: String(error.message ?? error) }; }
}
