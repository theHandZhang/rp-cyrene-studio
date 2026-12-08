import * as THREE from 'three';
import { canonicalAttributeBytes, sha256Bytes } from '../resources/hair-outline-source.js';

// Read-only runtime classification of the unchanged adult GLB. These masks are
// Web ownership labels, not newly discovered source shader channels.
export const FRONTLIT_DETAIL_MODEL = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
const source = (kind, vertices, triangles, position, uv, index, mask) => Object.freeze({ kind, vertices, triangles, position, uv, index, mask });
export const FRONTLIT_DETAIL_SOURCES = Object.freeze({
  Cyrene_00_Mat_Face: source('face', 3172, 4248,
    '1f1ed7d72e9a1c1d7d223811ce421a51f9ccf0248ff487329f9ccc12e15d3993',
    '5d4900d197cf13ba9307773b1d79952860cac820ccc7d5bbdfba1bea9ee264db',
    '925cd0d8f693001f3f7169ae4ed148b91d60072707257c07686163e4701111eb',
    'e83aadff70838c1a13eed85dd06f7a959a4789e10ca66d338bf76b337c0bc783'),
  Cyrene_00_Mat_Body_S: source('flowers', 20464, 22341,
    '59e0c8c1951994712113b73f5c622c4e58c6121af428bf2e18efaf2f4432d18f',
    '4864084c8c65cdf8822f1454fea72b6e59f54dfb175f2c92f07eb35986cc44ce',
    'b289cd144db092c1d03ca1ed005f47853f55f3ae2d4e43b2074a7f045df04751',
    '58544711c3ab7e31bac7485494e03bf3e960d83807e4ba40ef7bac4b3aeec824'),
  Cyrene_00_Mat_Effect_D: source('veil', 2977, 2889,
    'd2ceb34537f72d103382eaca25ac74db72c8fe8730b28a24b027d2b94c654d82',
    '069b487d7b199f6eb44313c3d999c01df2f03419258a070c4eec7aa4e58e9731',
    '0a140bdf6701456e9f41312f26c897a8cd6310a98adf78708ede1651cbf37c52',
    '611c0cd56f2af8b16f1c8c21e92bb2a66fb7b25a0590f707837bb8d87bf9e707'),
});
const requireValue = (ok, message) => { if (!ok) throw Error(`Frontlit detail: ${message}`); };

/** Whole raw-index components only; never weld lips/iris/skin or classify by
 * animated position. The production entry additionally pins all source bytes
 * and the complete resulting attribute. x=face skin, y=lip ink, z=pearl detail. */
export function deriveFrontlitDetails(geometry, boneNames, kind) {
  const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  const joints = geometry.getAttribute('skinIndex'), weights = geometry.getAttribute('skinWeight'), index = geometry.index;
  const count = position?.count;
  requireValue(['face', 'flowers', 'veil'].includes(kind), 'Unknown detail kind');
  requireValue(Number.isSafeInteger(count) && count > 0 && index?.count > 0 && index.count % 3 === 0
    && uv?.itemSize === 2 && uv.count === count && joints?.itemSize === 4 && weights?.itemSize === 4
    && joints.count === count && weights.count === count && Array.isArray(boneNames), 'Missing topology/UV/skin');
  const parent = Uint32Array.from({ length: count }, (_, i) => i);
  const find = v => { while (parent[v] !== v) { parent[v] = parent[parent[v]]; v = parent[v]; } return v; };
  for (let i = 0; i < index.count; i += 3) {
    const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    requireValue(ids.every(v => Number.isSafeInteger(v) && v >= 0 && v < count), 'Invalid index');
    const root = find(ids[0]); parent[find(ids[1])] = root; parent[find(ids[2])] = root;
  }
  const parts = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const root = find(index.getX(i));
    if (!parts.has(root)) parts.set(root, { vertices: new Set(), triangles: 0, names: new Set(), minU: Infinity, minV: Infinity, maxU: -Infinity, maxV: -Infinity });
    const part = parts.get(root); part.triangles++;
    for (let c = 0; c < 3; c++) part.vertices.add(index.getX(i + c));
  }
  const values = new Float32Array(count * 3), counts = [0, 0, 0], triangles = [0, 0, 0];
  for (const part of parts.values()) {
    for (const v of part.vertices) {
      const u = uv.getX(v), t = uv.getY(v); requireValue(Number.isFinite(u) && Number.isFinite(t), 'Invalid UV');
      part.minU = Math.min(part.minU, u); part.maxU = Math.max(part.maxU, u);
      part.minV = Math.min(part.minV, t); part.maxV = Math.max(part.maxV, t);
      let total = 0;
      for (let c = 0; c < 4; c++) {
        const joint = joints.getComponent(v, c), weight = weights.getComponent(v, c);
        requireValue(Number.isInteger(joint) && joint >= 0 && joint < boneNames.length && Number.isFinite(weight) && weight >= 0, 'Invalid skin');
        total += weight; if (weight > 1e-5) part.names.add(boneNames[joint]);
      }
      requireValue(Math.abs(total - 1) < .001, 'Unnormalized skin');
    }
    const names = [...part.names]; let channel = -1;
    if (kind === 'face') {
      if (part.names.has('nosemid_M') && part.names.has('nosetip_M')
        && names.every(n => !/^(eyeEnd|eyebrow_|Ear|tongue_|UpTeeth|DownTeeth)/.test(n)) && part.minU > .06 && part.maxU < .94
        && part.minV > .11 && part.maxV < .82) channel = 0;
      else if (names.length && names.every(n => /^lip/.test(n)) && part.minU > .46 && part.maxU < .54
        && part.minV > .77 && part.maxV < .79) channel = 1;
    } else if (kind === 'veil') {
      if (names.length === 1 && names[0] === 'Head_M' && part.minU > 1 && part.maxU < 1.14
        && part.minV > .13 && part.maxV < .45) channel = 2;
    } else if (part.minU > .16 && part.maxU < .25 && part.minV > .88 && names.length
      && names.every(n => ['Head_M', 'HairLeaf_d_00_JNT', 'NeckFlower_00_JNT'].includes(n))) channel = 2;
    if (channel >= 0) {
      counts[channel] += part.vertices.size; triangles[channel] += part.triangles;
      for (const v of part.vertices) values[v * 3 + channel] = 1;
    }
  }
  return { values, counts, triangles, components: parts.size };
}

export async function buildFrontlitDetails({ mesh, record, modelSha256 }) {
  const spec = Object.hasOwn(FRONTLIT_DETAIL_SOURCES, record?.sourceName ?? '') ? FRONTLIT_DETAIL_SOURCES[record.sourceName] : null;
  if (!spec) return { enabled: false, reason: 'Not an audited detail material' };
  try {
    requireValue(modelSha256 === FRONTLIT_DETAIL_MODEL && mesh?.isSkinnedMesh && !Array.isArray(mesh.material)
      && mesh.material.name === `WEB__${record.sourceName}` && record.role === (spec.kind === 'face' ? 'face' : 'body'), 'Model/material identity mismatch');
    const geometry = mesh.geometry;
    requireValue(geometry.getAttribute('position')?.count === spec.vertices && geometry.index?.count === spec.triangles * 3
      && geometry.groups.length === 0 && geometry.drawRange.start === 0
      && (geometry.drawRange.count === Infinity || geometry.drawRange.count === geometry.index.count), 'Primitive dimensions/draw range mismatch');
    for (const [name, attr, width, encoding] of [['position', geometry.getAttribute('position'), 3, 'sha256-float32-le'],
      ['uv', geometry.getAttribute('uv'), 2, 'sha256-float32-le'], ['index', geometry.index, 1, 'sha256-uint32-le']]) {
      requireValue(attr?.itemSize === width && await sha256Bytes(canonicalAttributeBytes(attr, encoding)) === spec[name], `${name} fingerprint mismatch`);
    }
    const result = deriveFrontlitDetails(geometry, mesh.skeleton.bones.map(b => b.name), spec.kind);
    const attribute = new THREE.BufferAttribute(result.values, 3);
    requireValue(await sha256Bytes(canonicalAttributeBytes(attribute, 'sha256-float32-le')) === spec.mask, 'Detail selection fingerprint mismatch');
    return { enabled: true, attribute, kind: spec.kind, diagnostics: { status: 'ready', kind: spec.kind, vertices: result.counts,
      triangles: result.triangles, sourceComponents: result.components, maskSha256: spec.mask, modelSha256 } };
  } catch (error) { return { enabled: false, reason: String(error.message ?? error) }; }
}
