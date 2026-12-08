import { RUNTIME_ASSETS } from './runtime-assets.js';
import { sha256Bytes } from './hair-outline-source.js';
import { withResourceTimeout } from './resource-timeout.js';
import { buildMiniNeckBlend } from '../rendering/mini-neck-blend.js';

// Pinned independently extracted PMX material/vertex-edge evidence. GLB and
// animation bytes remain the previously verified companion-v1 files.
export const COMPANION_RENDER_SOURCES = Object.freeze({
  'mini-cyrene': Object.freeze({ modelSha256: '68af9fcb059bb26f06080de15765eb1a2a6812b6c62d74daab03f50819547fb1', url: RUNTIME_ASSETS.miniRender, sha256: '8de595a45b889fc032dfd535f26f5eddb52c848c4c23aa1d27ca245c95cf5267' }),
  mem: Object.freeze({ modelSha256: '65506b23f2463456084f0fc1ef802f90cd3b9fe09f499345ab7377984916f012', url: RUNTIME_ASSETS.memRender, sha256: '6ef67c553486cbe91e239ae8658cb09844fa794e174ed208a73aede99d9bcd48' }),
});
const ROLES = new Set(['face', 'hair', 'body', 'eye', 'feature', 'effect', 'other']);

export function bindCompanionRenderSource(gltf, source, { id, modelSha256 }) {
  if (!source || source.schemaVersion !== 1 || source.id !== id || source.modelSha256 !== modelSha256 || !Array.isArray(source.primitives) || !source.primitives.length) throw new Error('伙伴渲染依据与模型身份不匹配');
  const map = new Map();
  for (const record of source.primitives) {
    const key = `${record.mesh}:${record.primitive}`;
    if (![record.mesh, record.primitive, record.material].every(v => Number.isSafeInteger(v) && v >= 0) || map.has(key)
      || typeof record.materialName !== 'string' || !ROLES.has(record.role) || typeof record.edgeEnabled !== 'boolean'
      || !Number.isFinite(record.edgeSize) || record.edgeSize < 0 || record.edgeSize > 8
      || !Array.isArray(record.edgeColor) || record.edgeColor.length !== 4 || record.edgeColor.some(v => !Number.isFinite(v) || v < 0 || v > 1)
      || !Number.isSafeInteger(record.vertexCount) || record.vertexCount <= 0 || !Array.isArray(record.edgeScale) || record.edgeScale.length !== record.vertexCount
      || record.edgeScale.some(v => !Number.isFinite(v) || v < 0 || v > 8)) throw new Error(`伙伴渲染 primitive 定义无效：${key}`);
    map.set(key, record);
  }
  const bindings = [], seen = new Set();
  gltf.scene.traverse(mesh => {
    if (!mesh.isMesh || mesh.userData.avatarAuxiliary) return;
    const association = gltf.parser?.associations?.get(mesh);
    const key = `${association?.meshes}:${association?.primitives}`;
    const record = map.get(key), material = mesh.material;
    const declaration = gltf.parser?.json?.meshes?.[record?.mesh]?.primitives?.[record?.primitive];
    const materialName = gltf.parser?.json?.materials?.[record?.material]?.name;
    if (!record || seen.has(key) || Array.isArray(material) || declaration?.material !== record.material || materialName !== record.materialName
      || material.name !== record.materialName || mesh.geometry.getAttribute('position')?.count !== record.vertexCount
      || !mesh.geometry.getAttribute('normal') || !mesh.geometry.getAttribute('uv')) throw new Error(`伙伴渲染几何或材质身份不匹配：${key}`);
    seen.add(key); bindings.push({ mesh, sourceMaterial: material, record });
  });
  if (seen.size !== map.size) throw new Error('伙伴渲染依据的 primitive 覆盖不完整');
  return { bindings, provenance: source.provenance ?? source.source ?? {}, notes: source.limitations ?? [] };
}

export async function loadCompanionRenderSource({ id, modelSha256, gltf, baseUrl, fetchImpl = globalThis.fetch, signal, timeoutMs = 5000 }) {
  const profile = COMPANION_RENDER_SOURCES[id];
  if (!profile || profile.modelSha256 !== modelSha256) return { status: 'unsupported', reason: '没有对应模型身份的原PMX描边依据；保留原色。' };
  let verified = null;
  try {
    return await withResourceTimeout(async requestSignal => {
      const response = await fetchImpl(new URL(profile.url, baseUrl), { signal: requestSignal });
      if (!response.ok) throw new Error(`渲染依据加载失败 (${response.status})`);
      const bytes = await response.arrayBuffer();
      if (await sha256Bytes(bytes) !== profile.sha256) throw new Error('渲染依据 SHA256 不匹配');
      requestSignal.throwIfAborted();
      verified = { status: 'ready', ...bindCompanionRenderSource(gltf, JSON.parse(new TextDecoder().decode(bytes)), { id, modelSha256 }), modelSha256, sha256: profile.sha256 };
      if (id !== 'mini-cyrene') return verified;
      const neckBlend = await buildMiniNeckBlend({ id, modelSha256, sourceSha256: profile.sha256, bindings: verified.bindings });
      requestSignal.throwIfAborted();
      return { ...verified, neckBlend };
    }, { signal, timeoutMs });
  } catch (error) {
    const reason = String(error.message ?? error);
    // Once the sidecar is verified, a failed/timed-out OPTIONAL neck check must
    // not discard the previous working toon materials. Actor cancellation wins.
    if (!signal?.aborted && verified) return { ...verified, neckBlend: { enabled: false, reason } };
    return { status: signal?.aborted ? 'cancelled' : 'fallback', reason };
  }
}
