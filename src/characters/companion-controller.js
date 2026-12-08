import * as THREE from 'three';
import { parseOwnedGltf, createGltfResourceOwner } from '../resources/gltf-resources.js';
import { COMPANION_CATALOG, COMPANION_IDS, validateCompanionManifest } from './companion-catalog.js';
import { bindCompanionMotions, createCompanionAnimator } from '../animation/companion-animation.js';
import { sha256Bytes } from '../resources/hair-outline-source.js';
import { loadCompanionRenderSource } from '../resources/companion-render-source.js';
import { installCompanionMaterials } from '../rendering/companion-materials.js';

function resourcesFor(root) {
  const ownership = createGltfResourceOwner(); ownership.collect(root); return ownership;
}

export function createCompanionController({ scene, avatarFeet, bodyHeight, onChange = () => {}, fetchImpl = globalThis.fetch, parseModel = parseOwnedGltf, loadRenderSource = loadCompanionRenderSource, baseUrl = document.baseURI }) {
  const renderSettings = { hasStencil: false, maxAnisotropy: 4, width: 1, height: 1, pixelRatio: 1, quality: 'high' };
  const slots = new Map(COMPANION_IDS.map(id => [id, { id, status: 'off', enabled: false, error: null, revision: 0, loaded: null }]));
  let disposed = false;
  const notify = () => { if (!disposed) onChange(); };
  function release(slot) {
    if (!slot.loaded) return;
    const { group, resources, animator, materials } = slot.loaded;
    group.removeFromParent(); animator?.dispose(); materials?.dispose(); resources.dispose(); slot.loaded = null;
  }
  async function fetchChecked(url, hash = null, signal = undefined) {
    const response = await fetchImpl(url, { signal });
    if (!response.ok) throw new Error(`资源加载失败 (${response.status}): ${new URL(url).pathname}`);
    const bytes = await response.arrayBuffer();
    if (hash && await sha256Bytes(bytes) !== hash) throw new Error('伙伴资源 SHA256 不匹配');
    return bytes;
  }
  async function setEnabled(id, enabled) {
    const slot = slots.get(id);
    if (disposed || !slot || typeof enabled !== 'boolean') return false;
    if (enabled && slot.enabled && slot.status === 'ready') return true;
    if (enabled && slot.enabled && slot.status === 'loading') return slot.pending;
    const revision = ++slot.revision;
    slot.abort?.abort();
    const abort = new AbortController(); slot.abort = abort;
    slot.enabled = enabled; slot.error = null;
    release(slot);
    if (!enabled) { slot.status = 'off'; notify(); return true; }
    slot.status = 'loading'; notify();
    const isCurrent = () => !disposed && slot.revision === revision && slot.enabled;
    const work = (async () => {
      let resources = null, animator = null, materials = null;
      try {
        const catalog = COMPANION_CATALOG[id];
        const address = new URL(catalog.manifestUrl, baseUrl);
        const manifest = validateCompanionManifest(JSON.parse(new TextDecoder().decode(await fetchChecked(address.href, null, abort.signal))), id);
        if (!isCurrent()) return false;
        const modelAddress = new URL(manifest.model, address);
        const bytes = await fetchChecked(modelAddress.href, manifest.modelSha256, abort.signal);
        if (!isCurrent()) return false;
        const parsed = await parseModel(bytes, new URL('./', modelAddress).href);
        const gltf = parsed.gltf;
        resources = parsed.ownership ?? resourcesFor(gltf.scene);
        if (!isCurrent()) { resources.dispose(); return false; }
        let clips = gltf.animations;
        if (manifest.motionLibrary) {
          const libraryBytes = await fetchChecked(new URL(manifest.motionLibrary.file, address).href, manifest.motionLibrary.sha256, abort.signal);
          if (!isCurrent()) { resources.dispose(); return false; }
          const library = JSON.parse(new TextDecoder().decode(libraryBytes));
          clips = [...clips, ...bindCompanionMotions(gltf.scene, library, manifest.modelSha256)];
        }
        const renderSource = await loadRenderSource({ id, modelSha256: manifest.modelSha256, gltf, baseUrl, fetchImpl, signal: abort.signal });
        if (!isCurrent()) { resources.dispose(); return false; }
        animator = createCompanionAnimator(gltf.scene, clips, manifest);
        animator.update(0);
        gltf.scene.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(gltf.scene, true);
        const sourceHeight = bounds.max.y - bounds.min.y;
        if (bounds.isEmpty() || !Number.isFinite(sourceHeight) || sourceHeight <= 0) throw new Error('伙伴模型边界无效');
        const scale = bodyHeight * catalog.heightRatio / sourceHeight;
        const group = new THREE.Group(); group.name = `companion:${id}`;
        group.add(gltf.scene); group.scale.setScalar(scale);
        const center = bounds.getCenter(new THREE.Vector3());
        group.position.set(avatarFeet[0] + bodyHeight * catalog.offset[0] - center.x * scale,
          avatarFeet[1] + bodyHeight * catalog.offset[1] - bounds.min.y * scale,
          avatarFeet[2] + bodyHeight * catalog.offset[2] - center.z * scale);
        group.updateMatrixWorld(true);
        // Camera bounds must never include extruded auxiliary shells.
        const frameBounds = new THREE.Box3().setFromObject(group, true).expandByScalar(bodyHeight * .04);
        materials = installCompanionMaterials({ id, root: gltf.scene, resources, renderSource, ...renderSettings });
        materials.setViewport(renderSettings.width, renderSettings.height, renderSettings.pixelRatio);
        materials.setQuality(renderSettings.quality);
        if (!isCurrent()) { materials.dispose(); animator.dispose(); resources.dispose(); return false; }
        scene.add(group); group.updateMatrixWorld(true);
        slot.loaded = { group, resources, animator, materials, frameBounds, manifest };
        slot.status = 'ready'; notify(); return true;
      } catch (error) {
        materials?.dispose(); animator?.dispose(); resources?.dispose();
        if (isCurrent()) { slot.status = 'error'; slot.error = String(error.message ?? error); notify(); }
        return false;
      }
    })();
    slot.pending = work; return work;
  }
  return {
    setEnabled,
    setExpression(id, expression) { const accepted = !disposed && slots.get(id)?.loaded?.animator.setExpression(expression) === true; if (accepted) notify(); return accepted; },
    setAction(id, action) { const accepted = !disposed && slots.get(id)?.loaded?.animator.setAction(action) === true; if (accepted) notify(); return accepted; },
    setAutoBlink(id, value) { const accepted = !disposed && slots.get(id)?.loaded?.animator.setAutoBlink(value) === true; if (accepted) notify(); return accepted; },
    setRenderFeatures(id, value) { const accepted = !disposed && slots.get(id)?.loaded?.materials.setFeatures(value) === true; if (accepted) notify(); return accepted; },
    setCapabilities({ hasStencil, maxAnisotropy }) { renderSettings.hasStencil = hasStencil; renderSettings.maxAnisotropy = maxAnisotropy; },
    setViewport(width, height, pixelRatio) { Object.assign(renderSettings, { width, height, pixelRatio }); for (const slot of slots.values()) slot.loaded?.materials.setViewport(width, height, pixelRatio); },
    setQuality(quality) { renderSettings.quality = quality; for (const slot of slots.values()) slot.loaded?.materials.setQuality(quality); },
    updateCamera(camera) { if (!disposed) for (const slot of slots.values()) slot.loaded?.materials.updateCamera(camera); },
    useFallback(id, reason) { const slot = slots.get(id); if (slot?.loaded) { slot.loaded.materials.useFallback(reason); notify(); return true; } return false; },
    update(dt) { if (!disposed) for (const slot of slots.values()) slot.loaded?.animator.update(dt); },
    setRenderPass(pass) { if (disposed) return; for (const slot of slots.values()) slot.loaded?.materials.setRenderPass(pass); },
    getBounds() { const bounds = new THREE.Box3(); for (const slot of slots.values()) if (slot.loaded) bounds.union(slot.loaded.frameBounds); return bounds; },
    getState() { return Object.fromEntries([...slots].map(([id, slot]) => [id, { id, label: COMPANION_CATALOG[id].label, status: slot.status, enabled: slot.enabled, error: slot.error,
      ...(slot.loaded?.animator.getState() ?? {}), modelSha256: slot.loaded?.manifest.modelSha256 ?? null,
      render: slot.loaded?.materials.getState() ?? null,
      bounds: slot.loaded ? { min: slot.loaded.frameBounds.min.toArray(), max: slot.loaded.frameBounds.max.toArray() } : null }])); },
    dispose() { if (disposed) return; disposed = true; for (const slot of slots.values()) { slot.revision++; slot.abort?.abort(); release(slot); slot.status = 'off'; slot.enabled = false; } },
  };
}
