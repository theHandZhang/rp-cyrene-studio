import { Matrix3, Matrix4, Vector3 } from 'three';
import { SULKY_TUNING } from '../animation/sulky-expression.js';

// buildFrontlitDetails verifies the Face model, topology, UVs and both raw lip
// islands. Its geometry label is independent of which lighting style is active.
export function bindSulkyLipInk(mesh, details) {
  if (!details?.enabled || details.kind !== 'face' || mesh.name !== 'Face_2' || mesh.parent?.name !== 'Face') return null;
  const mask = details.attribute, { skinIndex, skinWeight, avatarFrontlitDetail } = mesh.geometry.attributes;
  const { bones, boneInverses } = mesh.skeleton, name = SULKY_TUNING.cornerCrease.bone;
  const joint = bones.findIndex(b => b.name === name), corner = bones[joint], inverse = boneInverses[joint];
  if (mask !== avatarFrontlitDetail || !corner?.isBone || corner.parent?.name !== 'joint_face'
    || bones.some((b, i) => i !== joint && b.name === name) || !inverse?.isMatrix4) return null;
  // Only 14 vertices of the character-left ink strip have a positive weight
  // for this joint. Reject a mismatched binding instead of stretching skin.
  let count = 0;
  for (let i = 0; i < mask.count; i++) {
    if (mask.getY(i) !== 1) continue;
    for (let k = 0; k < 4; k++) if (skinIndex.getComponent(i, k) === joint && skinWeight.getComponent(i, k) > 0) {
      if (i !== 1435 + count) return null;
      count++;
    }
  }
  if (count !== 14) return null;
  const faceRoot = corner.parent, rootInverse = boneInverses[bones.indexOf(faceRoot)];
  if (!rootInverse?.isMatrix4) return null;
  // Model-front (+Z) in face-root bind space. Keep the ink on the closed skin
  // rather than burying its upper stroke. This is a physical offset, not a
  // camera/depth bias: skin, hair and accessories still occlude it normally.
  const bindFront = new Vector3().setFromMatrixColumn(new Matrix4().multiplyMatrices(rootInverse, mesh.bindMatrix), 2);
  const faceBasis = new Matrix3(), clearance = new Vector3(), axisScale = new Vector3(1, 1, 1);
  const uniforms = { uLipInkJoint: { value: -1 }, uLipInkMatrix: { value: new Matrix4() } };
  return {
    // Called after scene matrices have been updated. Use the same bone palette
    // convention as Three. Adding the weighted target delta to *local* Y keeps
    // blends exact even when the other face has a different corner scale.
    update(weight, deltaY) {
      if (!(weight > 0) || !(deltaY > 0) || !(corner.scale.y > 0)) { uniforms.uLipInkJoint.value = -1; return; }
      uniforms.uLipInkJoint.value = joint;
      axisScale.y = 1 + weight * deltaY / corner.scale.y;
      const virtual = uniforms.uLipInkMatrix.value.copy(corner.matrixWorld).scale(axisScale).multiply(inverse);
      clearance.copy(bindFront).applyMatrix3(faceBasis.setFromMatrix4(faceRoot.matrixWorld))
        .multiplyScalar(weight * SULKY_TUNING.cornerCrease.surfaceClearance);
      virtual.elements[12] += clearance.x;
      virtual.elements[13] += clearance.y;
      virtual.elements[14] += clearance.z;
    },
    attach(material, hasMaskDeclaration = false) {
      material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader.replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>
          ${hasMaskDeclaration ? '' : 'attribute vec3 avatarFrontlitDetail;'}
          uniform float uLipInkJoint;
          uniform mat4 uLipInkMatrix;`).replace('#include <skinbase_vertex>', `#include <skinbase_vertex>
          #ifdef USE_SKINNING
            if (uLipInkJoint >= 0.0 && avatarFrontlitDetail.y > 0.5) {
              if (skinIndex.x == uLipInkJoint) boneMatX = uLipInkMatrix;
              if (skinIndex.y == uLipInkJoint) boneMatY = uLipInkMatrix;
              if (skinIndex.z == uLipInkJoint) boneMatZ = uLipInkMatrix;
              if (skinIndex.w == uLipInkJoint) boneMatW = uLipInkMatrix;
            }
          #endif`);
      };
      // The basic fallback must not share an unpatched program with the body.
      material.customProgramCacheKey = () => 'cyrene-sulky-lip-ink-v1';
    },
  };
}
