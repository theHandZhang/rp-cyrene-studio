import * as THREE from 'three';
import { withResourceTimeout } from './resource-timeout.js';

const ATTRIBUTE_NAMES = Object.freeze({ POSITION: 'position', NORMAL: 'normal', TEXCOORD_0: 'uv', TEXCOORD_1: 'uv1', COLOR_1: 'color_1' });
const REQUIRED_FINGERPRINTS = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_1', 'indices'];
const requireValue = (condition, message) => { if (!condition) throw new Error(message); };

export async function sha256Bytes(bytes) {
  requireValue(Boolean(globalThis.crypto?.subtle), 'WebCrypto SHA-256 is required for verified outline data');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

/** Canonical bytes are independent of interleaving and host byte order. */
export function canonicalAttributeBytes(attribute, algorithm) {
  requireValue(attribute && Number.isSafeInteger(attribute.count) && attribute.count > 0, 'Missing outline binding attribute');
  requireValue(['sha256-float32-le', 'sha256-uint32-le'].includes(algorithm), 'Unknown outline fingerprint encoding');
  const bytes = new Uint8Array(attribute.count * attribute.itemSize * 4);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < attribute.count; i++) for (let k = 0; k < attribute.itemSize; k++) {
    const value = attribute.getComponent(i, k);
    requireValue(Number.isFinite(value), 'Non-finite outline binding attribute');
    const offset = (i * attribute.itemSize + k) * 4;
    if (algorithm === 'sha256-uint32-le') {
      requireValue(Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff, 'Invalid outline binding index');
      view.setUint32(offset, value, true);
    } else view.setFloat32(offset, value, true);
  }
  return bytes;
}

export async function validateHairOutlineSource(geometry, sidecar, binary, identity) {
  requireValue(sidecar?.schemaVersion === 1, 'Unsupported hair-outline sidecar schema');
  requireValue(sidecar.attribute === 'avatarOutlineDirection', 'Unexpected source-direction attribute');
  requireValue(/^[0-9a-f]{64}$/.test(sidecar.modelSha256 ?? '') && sidecar.modelSha256 === identity.modelSha256, 'Hair-outline model SHA-256 mismatch');
  requireValue(sidecar.meshName === identity.meshName && sidecar.materialName === identity.materialName, 'Hair-outline mesh/material binding mismatch');
  for (const key of ['meshIndex', 'primitiveIndex', 'materialIndex']) {
    requireValue(Number.isSafeInteger(identity[key]) && identity[key] >= 0 && sidecar[key] === identity[key], `Hair-outline ${key} mismatch`);
  }
  requireValue(/^[0-9a-f]{64}$/.test(sidecar.sourceHash ?? ''), 'Missing original Hair source digest');
  const count = geometry.getAttribute('position')?.count;
  requireValue(Number.isSafeInteger(count) && count > 0 && count <= 500000 && sidecar.vertexCount === count, 'Hair-outline vertex count mismatch');
  requireValue(sidecar.coverage?.uniquelyMappedVertices === count && sidecar.coverage?.totalVertices === count
    && sidecar.coverage?.fallbackVertices === 0 && sidecar.coverage?.unresolvedVertices === 0, 'Native hair directions are not fully and uniquely mapped');
  const triangles = (geometry.index?.count ?? 0) / 3;
  requireValue(Number.isSafeInteger(triangles) && triangles > 0, 'Invalid native hair triangle topology');
  for (const key of ['uniquelyMappedTriangles', 'totalTriangles', 'distinctSourceTriangles', 'sourceTriangleCount']) {
    requireValue(sidecar.coverage[key] === triangles, `Incomplete native hair ${key}`);
  }
  requireValue(sidecar.coverage.sourceTriangleBijection === true && sidecar.coverage.reversedWindingVerified === true, 'Unverified native hair triangle bijection/winding');
  requireValue(Number.isSafeInteger(sidecar.coverage.distinctSourceVertices) && sidecar.coverage.distinctSourceVertices > 0
    && sidecar.coverage.distinctSourceVertices <= count && sidecar.coverage.sourceVertexCount === sidecar.coverage.distinctSourceVertices,
  'Incomplete native source vertex coverage');
  for (const key of REQUIRED_FINGERPRINTS) requireValue(sidecar.fingerprints?.[key], `Missing ${key} hair fingerprint`);
  const checked = [];
  for (const [key, fingerprint] of Object.entries(sidecar.fingerprints)) {
    requireValue(key === 'indices' || ATTRIBUTE_NAMES[key], `Unknown hair binding attribute ${key}`);
    const attribute = key === 'indices' ? geometry.index : geometry.getAttribute(ATTRIBUTE_NAMES[key]);
    requireValue(attribute?.count === fingerprint.count && attribute?.itemSize === fingerprint.components, `${key} hair binding dimensions mismatch`);
    const expectedEncoding = key === 'indices' ? 'sha256-uint32-le' : 'sha256-float32-le';
    requireValue(fingerprint.algorithm === expectedEncoding, `${key} hair binding encoding mismatch`);
    const canonical = canonicalAttributeBytes(attribute, fingerprint.algorithm);
    requireValue(fingerprint.byteLength === canonical.byteLength, `${key} hair binding byte length mismatch`);
    requireValue(await sha256Bytes(canonical) === fingerprint.sha256, `${key} hair geometry fingerprint mismatch`);
    checked.push(key);
  }
  const declaration = sidecar.directions;
  requireValue(declaration?.encoding === 'float32-le' && declaration.componentType === 5126
    && declaration.components === 3 && declaration.count === count && declaration.byteLength === count * 12,
  'Invalid hair direction buffer declaration');
  requireValue(binary.byteLength === declaration.byteLength, 'Hair direction buffer length mismatch');
  requireValue(await sha256Bytes(binary) === declaration.sha256, 'Hair direction buffer SHA-256 mismatch');
  const view = ArrayBuffer.isView(binary)
    ? new DataView(binary.buffer, binary.byteOffset, binary.byteLength) : new DataView(binary);
  const directions = new Float32Array(count * 3);
  for (let i = 0; i < directions.length; i++) {
    directions[i] = view.getFloat32(i * 4, true);
    requireValue(Number.isFinite(directions[i]), 'Non-finite native hair direction');
  }
  for (let i = 0; i < count; i++) {
    const length = Math.hypot(directions[i * 3], directions[i * 3 + 1], directions[i * 3 + 2]);
    requireValue(length > 1e-5 && length < 10, 'Invalid native hair direction length');
  }
  return { directions, checked };
}

/** Optional, fail-closed enhancement: any mismatch leaves the v05 renderer intact. */
export async function loadHairOutlineSource({ root, sidecarUrl, modelSha256, parserAssociations, modelJson, fetchImpl = globalThis.fetch, signal, timeoutMs = 5000 }) {
  const disabled = (reason) => ({ status: 'disabled', reason, enabled: false });
  if (!sidecarUrl) return disabled('No native hair-outline sidecar configured');
  try {
    return await withResourceTimeout(async requestSignal => {
    const url = new URL(sidecarUrl, globalThis.document?.baseURI);
    const response = await fetchImpl(url.href, { signal: requestSignal });
    requireValue(response.ok, `Hair-outline manifest HTTP ${response.status}`);
    const sidecar = await response.json();
    requireValue(/^[A-Za-z0-9._-]+$/.test(sidecar.directions?.uri ?? ''), 'Invalid hair direction resource name');
    const targets = [];
    root.traverse((object) => {
      if (object.isMesh && object.name === sidecar.meshName && !Array.isArray(object.material)
        && object.material?.name === sidecar.materialName) targets.push(object);
    });
    requireValue(targets.length === 1, 'Hair-outline target must match exactly one source primitive');
    const mesh = targets[0];
    const association = parserAssociations?.get(mesh);
    requireValue(association && Number.isSafeInteger(association.meshes) && Number.isSafeInteger(association.primitives), 'Missing actual GLTF primitive association');
    const materialIndex = modelJson?.meshes?.[association.meshes]?.primitives?.[association.primitives]?.material;
    requireValue(modelJson?.materials?.[materialIndex]?.name === mesh.material.name, 'GLTF material association mismatch');
    const dataResponse = await fetchImpl(new URL(sidecar.directions.uri, url).href, { signal: requestSignal });
    requireValue(dataResponse.ok, `Hair direction resource HTTP ${dataResponse.status}`);
    const binary = await dataResponse.arrayBuffer();
    const { directions, checked } = await validateHairOutlineSource(mesh.geometry, sidecar, binary,
      { modelSha256, meshName: mesh.name, materialName: mesh.material.name,
        meshIndex: association.meshes, primitiveIndex: association.primitives, materialIndex });
    requestSignal.throwIfAborted();
    // Do not mutate geometry until EVERY identity, coverage and data check passes.
    mesh.geometry.setAttribute('avatarOutlineDirection', new THREE.BufferAttribute(directions, 3));
    return { status: 'verified', enabled: true, modelSha256, sourceHash: sidecar.sourceHash,
      directionSha256: sidecar.directions.sha256, meshName: mesh.name, materialName: mesh.material.name,
      vertexCount: sidecar.vertexCount, coverage: sidecar.coverage, checkedFingerprints: checked,
      directionPolicy: 'Unmodified source tangent XYZ transformed (-X,Y,Z); no shading-normal sign flip, no tangent-W multiplier' };
    }, { signal, timeoutMs });
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? error;
    return disabled(String(error.message ?? error));
  }
}
