import * as THREE from 'three';
import { canonicalAttributeBytes, sha256Bytes } from '../resources/hair-outline-source.js';

// Original compact Mini PMX-to-glTF primitive indices. 颜+ has the same face
// topology but zero opacity: it is not the owner of the displayed face texels.
export const MINI_NECK_SOURCE = Object.freeze({
  modelSha256: '68af9fcb059bb26f06080de15765eb1a2a6812b6c62d74daab03f50819547fb1',
  sourceSha256: '8de595a45b889fc032dfd535f26f5eddb52c848c4c23aa1d27ca245c95cf5267',
  maskSha256: 'ab7a0faa1c61c920d196d5f9ef8da0090bbff57952c3ec8f6c9d6e0fc4fc6b3f', width: .017,
});
const face = Object.freeze({ slot: 0, material: '颜', texture: '颜.png', role: 'face', vertices: 1405, triangles: 2482,
  position: 'adaad844a001c422a940a02d1ec522b443de8ce11ce61edcb7518cb2ec1e1db8',
  uv: '8d71a174a45d059d257a3e115118ce37f84a6f3ba69b099a6caba0c6e93d3b7e', index: 'd67e6d9a311772c9832af652a257b4d5ceefd2dc1846facd2e4a6ab3863257d5' });
const skin = Object.freeze({ slot: 10, material: '肌', texture: '衣.png', role: 'body', vertices: 4316, triangles: 6802,
  position: '6ef0a430e2b46f036e0d74475c37cae1462054342e94f15615287bd6fdc5522d',
  uv: '36cd42f497aedd22157b81e17a4d73ae91cf99ea59b7e58fe221965fd6459cfe', index: '143fbefefafe1e7aa883200d8c936f615b895c240e558fa5e8e2c5ff70610aac' });
// From each ear toward the midline. The center skin vertex 996 corresponds
// to TWO face UVs, not their average (which is in a different atlas region).
const chains = [
  { skin: [980, 1006, 1000, 999, 1004, 994, 993, 996], face: [784, 785, 1061, 1059, 1123, 1069, 1068, 1066] },
  { skin: [1225, 1246, 1240, 1241, 1244, 1238, 1236, 996], face: [94, 93, 384, 381, 459, 391, 389, 388] },
];
// (vertex, edge-path distance in millionths of a rest glTF unit), baked over
// this model's connected upper-body surface. Clipped entries at 17000 are the
// ZERO-weight third corners of affected triangles: they still need safe face UVs.
const width = 17000;
const footprint = [
  966, 17000, 967, 17000, 968, 17000, 969, 16280, 971, 15953, 972, 17000, 977, 9015, 978, 10305,
  979, 6242, 980, 0, 981, 15310, 982, 17000, 983, 17000, 984, 6825, 985, 17000, 986, 17000,
  987, 7509, 992, 5487, 993, 0, 994, 0, 995, 3822, 996, 0, 997, 3244, 998, 3803, 999, 0,
  1000, 0, 1004, 0, 1005, 3913, 1006, 0, 1007, 7979, 1214, 17000, 1215, 17000, 1216, 17000,
  1218, 16280, 1221, 9015, 1222, 10305, 1223, 6242, 1224, 15310, 1225, 0, 1226, 17000,
  1227, 6825, 1228, 17000, 1229, 17000, 1230, 17000, 1231, 7509, 1235, 5487, 1236, 0,
  1237, 3822, 1238, 0, 1239, 3244, 1240, 0, 1241, 0, 1244, 0, 1245, 3913, 1246, 0,
];
const requireValue = (ok, message) => { if (!ok) throw Error(`Mini neck blend: ${message}`); };

/** Extend only the verified source FACE-boundary UVs a short distance down the
 * neck. Interpolate segment endpoints in the ipsilateral source atlas, then fold
 * positive-X samples into the same half as negative X. Shader unfolds per pixel
 * (with continuous UV derivatives), never interpolates across the center split. */
export function projectMiniNeckUv(point, path, atlas, mirror) {
  requireValue(path.length >= 2 && path.length === atlas.length, 'invalid seam path');
  let best = Infinity, result;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i], b = path[i + 1], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len2 = dx * dx + dy * dy + dz * dz, x = point.x - a.x, y = point.y - a.y, z = point.z - a.z;
    requireValue(Number.isFinite(len2) && len2 > 0, 'degenerate seam segment');
    const t = Math.min(1, Math.max(0, (x * dx + y * dy + z * dz) / len2));
    const dd = (x - t * dx) ** 2 + (y - t * dy) ** 2 + (z - t * dz) ** 2;
    if (dd >= best) continue;
    best = dd;
    const u = atlas[i].x + t * (atlas[i + 1].x - atlas[i].x);
    result = [mirror ? 1 - u : u, atlas[i].y + t * (atlas[i + 1].y - atlas[i].y)];
  }
  requireValue(Number.isFinite(best) && result?.every(Number.isFinite), 'invalid seam projection');
  return result;
}

async function verifiedBinding(bindings, spec) {
  const matches = bindings.filter(b => b.record?.mesh === 0 && b.record.primitive === spec.slot);
  requireValue(matches.length === 1, `${spec.material} primitive missing or ambiguous`);
  const { mesh, record, sourceMaterial } = matches[0], g = mesh?.geometry, map = sourceMaterial?.map;
  requireValue(record.material === spec.slot && record.materialName === spec.material && record.role === spec.role
    && record.sourceTextureName === spec.texture && record.alphaMode === 'OPAQUE' && record.sourceAlpha === 1
    && record.vertexCount === spec.vertices && record.triangleCount === spec.triangles && record.indicesSha256 === spec.index,
  `${spec.material} source identity mismatch`);
  requireValue(mesh.isSkinnedMesh && mesh.material === sourceMaterial && sourceMaterial?.name === spec.material && sourceMaterial.opacity === 1
    && !sourceMaterial.transparent && map?.isTexture && map.name === spec.texture && !map.flipY && map.colorSpace === THREE.SRGBColorSpace,
  `${spec.material} material/texture mismatch`);
  requireValue(g?.attributes?.position?.count === spec.vertices && g.attributes.position.itemSize === 3 && g.attributes.uv?.count === spec.vertices
    && g.attributes.uv.itemSize === 2 && g.index?.count === 3 * spec.triangles && g.index.itemSize === 1 && g.groups.length === 0
    && g.drawRange.start === 0 && (g.drawRange.count === Infinity || g.drawRange.count === g.index.count), `${spec.material} geometry mismatch`);
  for (const [name, attr, encoding] of [['position', g.attributes.position, 'sha256-float32-le'], ['uv', g.attributes.uv, 'sha256-float32-le'],
    ['index', g.index, 'sha256-uint32-le']]) requireValue(await sha256Bytes(canonicalAttributeBytes(attr, encoding)) === spec[name], `${spec.material} ${name} mismatch`);
  return matches[0];
}

function checkSeamDeformation(mesh, vertices) {
  const g = mesh.geometry, count = g.attributes.position.count, joints = g.attributes.skinIndex, weights = g.attributes.skinWeight;
  const head = mesh.skeleton?.bones.find(b => (b.userData.name ?? b.name) === '頭');
  requireValue(head && joints?.count === count && joints.itemSize === 4 && weights?.count === count && weights.itemSize === 4
    && g.morphTargetsRelative && g.morphAttributes.position?.length === 81, 'missing original skin/morph binding');
  for (const v of vertices) {
    let total = 0;
    for (let c = 0; c < 4; c++) {
      const j = joints.getComponent(v, c), w = weights.getComponent(v, c);
      requireValue(Number.isSafeInteger(j) && mesh.skeleton.bones[j] && Number.isFinite(w) && w >= 0 && (!w || mesh.skeleton.bones[j] === head),
        'seam no longer owned by head'); total += w;
    }
    requireValue(total === 1, 'incomplete head ownership');
  }
  for (const attr of g.morphAttributes.position) {
    requireValue(attr?.count === count && attr.itemSize === 3, 'morph dimensions mismatch');
    for (const v of vertices) requireValue(attr.getX(v) === 0 && attr.getY(v) === 0 && attr.getZ(v) === 0, 'morph moves the seam');
  }
  return head;
}

/** Call only after the original GLB + PMX source sidecar have been authenticated.
 * No extra resources, mutation or per-frame topology work. A mismatch disables
 * this local enhancement only, not the previous companion lighting. */
export async function buildMiniNeckBlend({ id, modelSha256, sourceSha256, bindings } = {}) {
  try {
    const spec = MINI_NECK_SOURCE;
    requireValue(id === 'mini-cyrene' && modelSha256 === spec.modelSha256 && sourceSha256 === spec.sourceSha256 && Array.isArray(bindings), 'asset identity mismatch');
    const [fb, sb] = await Promise.all([verifiedBinding(bindings, face), verifiedBinding(bindings, skin)]);
    const f = fb.mesh.geometry, s = sb.mesh.geometry;
    const skinSeeds = new Set(chains.flatMap(r => r.skin)), faceSeeds = new Set(chains.flatMap(r => r.face));
    requireValue(checkSeamDeformation(sb.mesh, skinSeeds) === checkSeamDeformation(fb.mesh, faceSeeds), 'different head bindings');
    const paths = chains.map(({ skin: ks, face: kf }) => {
      const points = ks.map(v => new THREE.Vector3().fromBufferAttribute(s.attributes.position, v));
      const uv = kf.map((v, i) => {
        requireValue(points[i].distanceToSquared(new THREE.Vector3().fromBufferAttribute(f.attributes.position, v)) < 4e-12, 'face/skin seam split');
        return new THREE.Vector2().fromBufferAttribute(f.attributes.uv, v);
      });
      return { points, uv };
    });
    const values = new Float32Array(skin.vertices * 3), point = new THREE.Vector3();
    for (let i = 0; i < footprint.length; i += 2) {
      const v = footprint[i], weight = 1 - footprint[i + 1] / width;
      point.fromBufferAttribute(s.attributes.position, v);
      const mirror = point.x > 0, { points, uv } = paths[Number(mirror)];
      values.set([weight, ...projectMiniNeckUv(point, points, uv, mirror)], v * 3);
    }
    const attribute = new THREE.BufferAttribute(values, 3);
    requireValue(await sha256Bytes(canonicalAttributeBytes(attribute, 'sha256-float32-le')) === spec.maskSha256, 'packed field fingerprint mismatch');
    return { enabled: true, mesh: sb.mesh, faceMesh: fb.mesh, faceMaterial: fb.sourceMaterial, attribute,
      diagnostics: { status: 'ready', modelSha256, maskSha256: spec.maskSha256, width: spec.width,
        vertices: skin.vertices, seamVertices: 15, transitionVertices: 25, zeroVertices: 4276, uvFootprintVertices: 55, transitionTriangles: 76 } };
  } catch (error) { return { enabled: false, reason: String(error.message ?? error) }; }
}
