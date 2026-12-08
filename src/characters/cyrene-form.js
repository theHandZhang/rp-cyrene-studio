// @ts-check
import { AnimationMixer, Matrix4, Vector3 } from 'three';
import { ATTENTION_RIGS } from '../animation/attention-controller.js';
import { createHairAttitudeFollow } from '../animation/hair-attitude-follow.js';
import { createGltfResourceOwner, parseOwnedGltf } from '../resources/gltf-resources.js';
import { withResourceTimeout } from '../resources/resource-timeout.js';
import { CYRENE_TECHNIQUE_HEADPIECES_SHA256, CYRENE_WAIST_ASSETS, RUNTIME_ASSETS } from '../resources/runtime-assets.js';
import { bindCyreneWaist } from './cyrene-waist.js';
import { createCyreneTechniqueMaterials } from '../rendering/cyrene-technique-materials.js';
import { createVeilSequins, validVeilSample } from '../rendering/cyrene-veil-sequins.js';

// The head and waist sidecars are authored relative to Head_M and Root_M.
// Both retain their original accessory bones and inverse bind matrices.
/** @typedef {(url: URL, signal: AbortSignal, expectedHash: string) => Promise<ArrayBuffer>} FetchBytes */
/** @typedef {(signal: AbortSignal) => Promise<void>} BeforeMaterials */
/** @param {import('three').Object3D | undefined} object @returns {object is import('three').SkinnedMesh} */
function isSkinnedMesh(object) {
  return !!object && 'isSkinnedMesh' in object && object.isSkinnedMesh === true;
}

/**
 * @param {{url: URL, fetchBytes: FetchBytes, signal: AbortSignal, beforeMaterials: BeforeMaterials,
 *   root: import('three').Object3D, headRestMatrix: Matrix4, normalTop: number}} request
 */
async function loadTechnique({ root, url, fetchBytes, signal, beforeMaterials, headRestMatrix, normalTop }) {
  const baseUrl = new URL('./', url).href;
  const failed = new AbortController();
  const batch = AbortSignal.any([signal, failed.signal]);
  // Both parsers can finish after a sibling failure. The shared owner also
  // releases dependencies arriving after its initial disposal.
  const ownership = createGltfResourceOwner();
  /** @type {(() => void) | undefined} */
  let releaseMaterials;
  function releasePending() {
    releaseMaterials?.();
    ownership.dispose();
  }
  /** @param {URL} source @param {string} hash */
  async function loadGlb(source, hash) {
    const bytes = await fetchBytes(source, batch, hash);
    batch.throwIfAborted();
    await beforeMaterials(batch);
    batch.throwIfAborted();
    const { gltf } = await parseOwnedGltf(bytes, new URL('./', source).href, { ownership });
    batch.throwIfAborted();
    return gltf;
  }
  async function loadHeadpieces() {
    const gltf = await loadGlb(url, CYRENE_TECHNIQUE_HEADPIECES_SHA256);
    const anchor = gltf.scene.getObjectByName('HeadpiecesAnchor');
    const halo = anchor?.getObjectByName('Effect_03');
    const veil = anchor?.getObjectByName('Effect_04');
    const idle = gltf.animations.find(clip => clip.name === 'Headpieces_StandBy_Fly');
    if (!anchor || !isSkinnedMesh(halo) || !isSkinnedMesh(veil) || !veil.geometry.getAttribute('uv1') || !idle) {
      throw new Error('秘技形态的神环或头纱网格不完整。');
    }
    return { gltf, anchor, halo, veil, idle };
  }
  async function loadMaterials() {
    const materials = await createCyreneTechniqueMaterials({ baseUrl, signal: batch, fetchBytes, beforeMaterials });
    // The texture batch stops listening for abort once it hands us ownership.
    if (batch.aborted) {
      materials.dispose();
      batch.throwIfAborted();
    }
    releaseMaterials = materials.dispose;
    return materials;
  }
  let releaseSequins, releaseWaist;
  batch.addEventListener('abort', releasePending, { once: true });
  try {
    batch.throwIfAborted();
    const [{ gltf, anchor, halo, veil, idle }, sidecar, materials] = await Promise.all([
      loadHeadpieces(),
      loadGlb(new URL(CYRENE_WAIST_ASSETS.mesh.url, url), CYRENE_WAIST_ASSETS.mesh.sha256),
      loadMaterials(),
    ]);
    batch.throwIfAborted();
    await beforeMaterials(batch);
    batch.throwIfAborted();
    halo.material = materials.halo;
    veil.material = materials.veil;
    const waist = bindCyreneWaist(root, sidecar, materials.waist);
    releaseWaist = waist.dispose;
    halo.frustumCulled = veil.frustumCulled = false;
    const sequins = createVeilSequins({ veil, textures: materials.sequinTextures });
    releaseSequins = sequins.dispose;
    veil.add(sequins.object);
    // Measure once in the same neutral actor space as the camera presets, even
    // when the user first equips the pieces while bowing or turning their head.
    gltf.scene.updateMatrixWorld(true);
    const haloToActor = new Matrix4().multiplyMatrices(headRestMatrix, halo.matrixWorld);
    const point = new Vector3();
    let top = normalTop;
    for (let vertex = 0; vertex < halo.geometry.attributes.position.count; vertex++) {
      top = Math.max(top, halo.getVertexPosition(vertex, point).applyMatrix4(haloToActor).y);
    }
    const mixer = new AnimationMixer(anchor);
    mixer.clipAction(idle).play();
    const veilFollow = createHairAttitudeFollow({
      root: anchor, id: 'veil', modelSha256: CYRENE_TECHNIQUE_HEADPIECES_SHA256,
    });
    return {
      anchor, veilFollow, attachWaist: waist.attach, headroom: top - normalTop,
      /** @param {number} seconds */
      setStaticSample(seconds) {
        veilFollow.restore();
        mixer.setTime(seconds);
        waist.setStaticSample(seconds);
        sequins.setStaticSample(seconds);
      },
      /** @param {number} dt */
      advance(dt) {
        mixer.update(dt);
        waist.advance(dt);
        sequins.advance(dt);
      },
      /** @param {string | null} pass @param {boolean} emissionEnabled */
      setRenderPass(pass, emissionEnabled) {
        anchor.visible = pass === 'beauty' || pass === 'emission';
        waist.anchor.visible = pass === 'beauty' || (pass === 'emission' && emissionEnabled);
        halo.visible = pass === 'beauty' || (pass === 'emission' && emissionEnabled);
        // The veil must remain traversable for its luminous child in the emission pass.
        materials.veil.visible = halo.visible;
        materials.setRenderState(pass, emissionEnabled);
      },
      dispose() {
        veilFollow.dispose();
        mixer.stopAllAction(); mixer.uncacheRoot(anchor);
        anchor.removeFromParent(); waist.dispose(); sequins.dispose(); materials.dispose(); ownership.dispose();
      },
    };
  } catch (error) {
    releaseWaist?.();
    releaseSequins?.();
    failed.abort(error);
    throw error;
  } finally {
    batch.removeEventListener('abort', releasePending);
  }
}

/**
 * @param {{root: import('three').Object3D, modelSha256: string, baseUrl: string, fetchBytes: FetchBytes,
 *   beforeMaterials?: BeforeMaterials, normalTop: number, timeoutMs?: number}} options
 * @param {typeof loadTechnique} load
 */
export function createCyreneForm({ root, modelSha256, baseUrl, fetchBytes, beforeMaterials = async () => {},
  normalTop, timeoutMs = 5000 }, load = loadTechnique) {
  const rig = ATTENTION_RIGS.cyrene;
  const head = root.getObjectByName(rig.head);
  const headRestMatrix = modelSha256 === rig.sha256 && head && 'isBone' in head && head.isBone && head.parent?.name === rig.parent
    ? head.matrixWorld.clone() : null;
  const url = new URL(RUNTIME_ASSETS.technique, baseUrl);
  /** @type {Awaited<ReturnType<typeof loadTechnique>> | null} */
  let pieces = null;
  /** @type {{controller: AbortController, promise: Promise<boolean>} | null} */
  let pending = null;
  /** @type {string | null} */
  let error = null;
  let form = 'normal', pass = 'beauty', disabled = false, disposed = false;
  let emissionEnabled = true;
  /** @type {number | null} */
  let sampleTime = null;

  function updateVisibility() {
    pieces?.setRenderPass(form === 'technique' ? pass : null, emissionEnabled);
  }
  function cancelPending() {
    pending?.controller.abort();
    pending = null;
  }
  function releasePieces() {
    cancelPending();
    form = 'normal';
    sampleTime = null;
    pieces?.dispose();
    pieces = null;
  }
  return {
    get available() { return Boolean(headRestMatrix) && !disabled && !disposed; },
    get veilFollow() { return form === 'technique' ? pieces?.veilFollow : undefined; },
    get headroom() { return form === 'technique' ? pieces?.headroom ?? 0 : 0; },
    getState: () => ({ cyreneForm: form, cyreneFormLoading: Boolean(pending), cyreneFormError: error,
      ...(sampleTime !== null ? { cyreneFormSampleTime: sampleTime } : {}) }),
    /** @param {number} dt */
    advance(dt) { if (form === 'technique') pieces?.advance(sampleTime === null ? dt : 0); },
    /** @param {number | null} seconds Pass null to resume from the sampled time. */
    setStaticSample(seconds) {
      if (form !== 'technique' || !pieces || (seconds !== null && !validVeilSample(seconds))) return false;
      if (seconds !== null) pieces.setStaticSample(seconds);
      sampleTime = seconds;
      return true;
    },
    /** @param {string} value @param {boolean} [emission] */
    setRenderPass(value, emission = emissionEnabled) {
      pass = value;
      emissionEnabled = Boolean(emission);
      updateVisibility();
    },
    /** @param {string} value */
    async setForm(value) {
      if (disposed || !head || !headRestMatrix || !['normal', 'technique'].includes(value)) return false;
      if (disabled) return value === 'normal';
      error = null;
      if (value === 'normal' || pieces) {
        cancelPending();
        if (value === 'normal') {
          pieces?.veilFollow?.restore();
          sampleTime = null;
        }
        form = value;
        updateVisibility();
        return true;
      }
      if (pending) return pending.promise;
      const abort = new AbortController();
      const promise = withResourceTimeout(async signal => {
        const loaded = await load({ root, url, fetchBytes, signal, beforeMaterials, headRestMatrix, normalTop });
        // A lost context can hold this last gate open after the caller has
        // cancelled. Release the complete, still detached pair immediately.
        let released = false;
        function discard() {
          if (released) return;
          released = true;
          loaded.dispose();
        }
        signal.addEventListener('abort', discard, { once: true });
        try {
          signal.throwIfAborted();
          await beforeMaterials(signal);
          signal.throwIfAborted();
          loaded.setRenderPass(pass, emissionEnabled);
          head.add(loaded.anchor);
          loaded.attachWaist();
          pieces = loaded;
          form = 'technique';
          return true;
        } catch (reason) {
          discard();
          throw reason;
        } finally {
          signal.removeEventListener('abort', discard);
        }
      }, { signal: abort.signal, timeoutMs }).catch(reason => {
        if (!abort.signal.aborted) error = `秘技形态加载失败，可重试。（${reason.message ?? reason}）`;
        return false;
      }).finally(() => {
        if (pending?.controller === abort) pending = null;
      });
      pending = { controller: abort, promise };
      return promise;
    },
    /** @param {string} reason */
    useFallback(reason) {
      if (disabled || disposed || !headRestMatrix) return false;
      disabled = true;
      error = `秘技形态已停用，请重新加载角色。（${reason}）`;
      releasePieces();
      return true;
    },
    dispose() {
      disposed = true;
      releasePieces();
    },
  };
}
