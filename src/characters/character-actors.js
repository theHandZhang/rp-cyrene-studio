import * as THREE from 'three';
import { prepareAnimation } from '../animation/prepare-animation.js';
import { ExpressionController, winkWeightAt } from '../animation/expression-controller.js';
import { createHeldPoseBlend } from '../animation/held-pose-blend.js';
import { ADULT_OVERLAYS, EXPRESSION_INTENSITIES, WINK_SAMPLE_SECONDS, resolveExpression, validExpressionIntensity } from '../animation/expression-selection.js';
import { verifiedFaceLibrary } from '../animation/face-regions.js';
import { BlushController } from '../animation/blush-controller.js';
import { createEyeEffectLayer, cyreneEyeOpenness, darkEyesAdapter, TEAR_TRAILS } from '../animation/eye-effect-layer.js';
import { createBodyAnimator } from '../animation/body-animation.js';
import { createEarTwitch } from '../animation/ear-twitch.js';
import { createAttentionController, attentionPolicy } from '../animation/attention-controller.js';
import { createHairAttitudeFollow } from '../animation/hair-attitude-follow.js';
import { installAvatarMaterials } from '../rendering/avatar-materials.js';
import { bindSkirtLiftSurface } from '../rendering/skirt-lift-surface.js';
import { createTearMeniscus } from '../rendering/tear-meniscus.js';
import { loadHairOutlineSource, sha256Bytes } from '../resources/hair-outline-source.js';
import { bindAnimationLibrary } from '../animation/animation-library.js';
import { COMPANION_CATALOG, validateCompanionManifest } from './companion-catalog.js';
import { createCompanionAnimator, bindCompanionMotions } from '../animation/companion-animation.js';
import { hasVerifiedMemAkimbo, validatePosturesV2, verifiedPosturesV2 } from '../animation/companion-postures.js';
import { withResourceTimeout } from '../resources/resource-timeout.js';
import { createMiniSkirtClearance } from '../animation/mini-skirt-clearance.js';
import { loadCompanionRenderSource } from '../resources/companion-render-source.js';
import { installCompanionMaterials } from '../rendering/companion-materials.js';
import { parseOwnedGltf } from '../resources/gltf-resources.js';
import { CHARACTER_SESSION_LABELS } from './character-session.js';
import { createCyreneForm } from './cyrene-form.js';
import { applyCharacterStyle, DEFAULT_CHARACTER_STYLE } from '../rendering/character-style.js';

const ADULT_RENDER_KEYS = Object.freeze(['hairBlend', 'outlines', 'emission', 'hairDetails', 'occlusionOutlines', 'sidewallRepair', 'faceBlush', 'earBlush', 'blushEnhancement', 'referenceLighting', 'screenshotReference', 'frontlitReference']);
const SMALL_CAPABILITIES = Object.freeze({ actionFace: false, tearTrail: false });
const EXPRESSION_LABELS = Object.freeze({ neutral: '默认', happy: '开心笑', proud: '得意笑', shy: '害羞', angry: '生气', gentle: '温柔笑', surprise: '惊讶', trouble: '困扰', sad: '难过', closed_smile: '闭眼微笑', doubt: '疑惑', pout: '嘟嘴', calm_closed: '平静闭眼', aggrieved: '委屈', awkward: '尴尬', serious: '认真', playful: '俏皮笑', sleepy: '无语', expectant: '期待', resigned: '无奈', disdain: '嫌弃', sulky: '闹别扭', hold_tears: '忍住眼泪', stunned: '怔住', tender: '温柔半眯眼', bite_lip: '轻咬下唇' });
const POSTURE_LABELS = Object.freeze({ idle: '自然待机', pray: '祈愿', think: '思考', akimbo: '左手插腰', talk: '交谈', hold_arm: '抱臂', spread: '张手', chest: '胸前表态', worry: '担心', cover_mouth: '掩嘴', cup_ear: '拢耳倾听', wave: '轻挥手', shy_hands: '身前轻握', reach_out: '伸手邀请', cheek_rest: '单手轻托腮', shush: '食指轻嘘',
  heart_chest: '双手轻按心口', hug_self: '轻扶对侧手臂', skirt_lift: '轻提裙摆',
});
const assertLive = signal => { if (signal?.aborted) throw new DOMException('Actor load cancelled', 'AbortError'); };
async function fetchBytes(url, signal, expectedHash = null) {
  assertLive(signal);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`角色资源加载失败 (${response.status}): ${new URL(url).pathname}`);
  const bytes = await response.arrayBuffer();
  assertLive(signal);
  if (expectedHash && await sha256Bytes(bytes) !== expectedHash) throw new Error('角色资源 SHA256 不匹配');
  assertLive(signal);
  return bytes;
}
const fetchJson = async (url, signal) => JSON.parse(new TextDecoder().decode(await fetchBytes(url, signal)));

/** Wrapper transforms only: source bones, mesh attributes, masks and animation
 * samples are never rewritten to position a character in its independent view. */
function placeActor(source, id) {
  source.traverse(object => { if (object.isSkinnedMesh) object.frustumCulled = false; });
  source.updateMatrixWorld(true);
  const sourceBounds = new THREE.Box3().setFromObject(source, true);
  const sourceHeight = sourceBounds.max.y - sourceBounds.min.y;
  if (sourceBounds.isEmpty() || !Number.isFinite(sourceHeight) || sourceHeight <= 0) throw new Error('角色模型边界无效');
  const root = new THREE.Group(); root.name = `Character:${id}`; root.add(source);
  const center = sourceBounds.getCenter(new THREE.Vector3());
  // Independent Web placement, intentionally not measured from or dependent on
  // the adult asset. Mem retains its native relative bob and a floating baseline.
  const targetHeight = id === 'mini-cyrene' ? 1.6 : id === 'mem' ? .62 : sourceHeight;
  const scale = targetHeight / sourceHeight, floatingHeight = id === 'mem' ? .60 : 0;
  root.scale.setScalar(scale);
  const origin = source.getWorldPosition(new THREE.Vector3());
  root.position.set(-(id === 'cyrene' ? origin.x : center.x) * scale,
    floatingHeight - sourceBounds.min.y * scale, -(id === 'cyrene' ? origin.z : center.z) * scale);
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root, true);
  const bodyHeight = bounds.max.y - bounds.min.y;
  let head = id === 'cyrene' ? source.getObjectByName('Head_M') : null;
  if (!head) source.traverse(node => { if (node.isBone && (node.userData.name ?? node.name) === '頭') head = node; });
  const closeupTarget = head ? head.getWorldPosition(new THREE.Vector3()) : bounds.getCenter(new THREE.Vector3());
  closeupTarget.y += bodyHeight * (id === 'mem' ? .01 : .06);
  const portraitTarget = bounds.getCenter(new THREE.Vector3());
  portraitTarget.y = id === 'mem' ? closeupTarget.y : bounds.max.y - bodyHeight * .22;
  return { root, bounds, bodyHeight, feet: [0, 0, 0], closeupTarget, portraitTarget };
}

async function loadSmallActor(id, { signal, baseUrl, renderer, renderCapabilities, beforeMaterials = async () => {}, onProgress }) {
  let hairFollow = null;
  let resources = null, materials = null, animator = null, placement = null, skirtClearance = null, attention = null, disposed = false, paused = false;
  function dispose() {
    if (disposed) return;
    disposed = true; hairFollow?.dispose(); attention?.dispose(); placement?.root.removeFromParent(); skirtClearance?.dispose(); animator?.dispose(); materials?.dispose(); resources?.dispose();
  }
  try {
    const address = new URL(COMPANION_CATALOG[id].manifestUrl, baseUrl);
    onProgress({ stage: 'manifest', message: `正在加载${CHARACTER_SESSION_LABELS[id]}的独立资源…` });
    const manifest = validateCompanionManifest(await fetchJson(address, signal), id);
    const modelAddress = new URL(manifest.model, address);
    onProgress({ stage: 'model', message: '正在校验模型、贴图与原生表情…' });
    const bytes = await fetchBytes(modelAddress, signal, manifest.modelSha256);
    const parsed = await parseOwnedGltf(bytes, new URL('./', modelAddress).href);
    resources = parsed.ownership; const gltf = parsed.gltf;
    assertLive(signal);
    let clips = gltf.animations;
    if (manifest.motionLibrary) {
      onProgress({ stage: 'animations', message: '正在绑定来源校验后的角色动作…' });
      const libraryBytes = await fetchBytes(new URL(manifest.motionLibrary.file, address), signal, manifest.motionLibrary.sha256);
      clips = [...clips, ...bindCompanionMotions(gltf.scene, JSON.parse(new TextDecoder().decode(libraryBytes)), manifest.modelSha256)];
    }
    let akimboMotionSource = null, akimboError = null;
    if (hasVerifiedMemAkimbo(manifest)) {
      try {
        const { file, sha256 } = manifest.akimboMotionLibrary;
        const data = await fetchBytes(new URL(file, address), signal, sha256);
        const library = JSON.parse(new TextDecoder().decode(data));
        clips = [...clips, ...bindCompanionMotions(gltf.scene, library, manifest.modelSha256)];
        akimboMotionSource = library.motionSource;
      } catch (error) {
        assertLive(signal);
        akimboError = String(error.message);
      }
    }
    let extraClips = [], posturesV2MotionSource = null, posturesV2Error = null;
    if (manifest.posturesV2MotionLibrary != null) {
      try {
        if (!verifiedPosturesV2(manifest)) throw new Error('伙伴姿态库文件名或 SHA256 不匹配');
        const { file, sha256 } = manifest.posturesV2MotionLibrary;
        const data = await withResourceTimeout(s => fetchBytes(new URL(file, address), s, sha256), { signal });
        assertLive(signal);
        const library = JSON.parse(new TextDecoder().decode(data));
        validatePosturesV2(manifest, library);
        extraClips = bindCompanionMotions(gltf.scene, library, manifest.modelSha256);
        posturesV2MotionSource = library.motionSource;
      } catch (error) {
        assertLive(signal);
        posturesV2Error = String(error.message);
      }
    }
    const renderSource = await loadCompanionRenderSource({ id, modelSha256: manifest.modelSha256, gltf, baseUrl, signal });
    assertLive(signal);
    const darkEyes = darkEyesAdapter((left, right) => materials.setDarkEyesWeights(left, right),
      () => Boolean(materials?.darkEyesAvailable));
    animator = createCompanionAnimator(gltf.scene, clips, manifest, darkEyes, extraClips);
    animator.update(0);
    placement = placeActor(gltf.scene, id);
    attention = createAttentionController({ root: gltf.scene, id, modelSha256: manifest.modelSha256 });
    if (id === 'mini-cyrene') {
      hairFollow = createHairAttitudeFollow({ root: gltf.scene, id, modelSha256: manifest.modelSha256 });
      skirtClearance = createMiniSkirtClearance({ root: gltf.scene, modelSha256: manifest.modelSha256, clips: [...clips, ...extraClips] });
      skirtClearance.update();
    }
    await beforeMaterials(signal); assertLive(signal);
    const gl = renderer.getContext();
    materials = installCompanionMaterials({ id, root: gltf.scene, resources, renderSource,
      hasStencil: renderCapabilities?.hasStencil ?? gl.getParameter(gl.STENCIL_BITS) > 0, maxAnisotropy: renderCapabilities?.maxAnisotropy ?? renderer.capabilities.getMaxAnisotropy() });
    assertLive(signal);
    const blush = new BlushController();
    return {
      id, label: CHARACTER_SESSION_LABELS[id], ...placement, materials,
      get paused() { return paused; },
      get isFallback() { return materials.getViewState().status !== 'enhanced'; },
      resetForCapture() {
        paused = false;
        hairFollow?.restore();
        attention.setPolicy(attentionPolicy(id));
        attention.reset();
        animator.resetForCapture();
        skirtClearance?.resetForCapture();
        blush.resetForCapture();
      },
      advance(dt, camera, { solveGarment = true } = {}) {
        if (disposed) return;
        const step = paused ? 0 : dt;
        hairFollow?.restore();
        attention.restore();
        animator.update(step);
        blush.update(step);
        materials.setFaceBlush(blush.compose({}).faceBlushWeight);
        if (solveGarment && Number.isFinite(step) && step > 0) skirtClearance?.update(step);
        attention.update(step, camera, attentionPolicy(id, animator.getState({ diagnostics: false })));
        hairFollow?.update(attention);
      },
      solveGarment() {
        if (disposed) return;
        skirtClearance?.update();
      },
      getViewState() { return this.getState({ diagnostics: false }); },
      getState({ diagnostics = true } = {}) {
        const state = blush.compose(animator.getState({ diagnostics }));
        const action = state.actions.find(row => row.id === state.action);
        const hold = state.actionSample || action?.pose;
        return { ...state, requestedExpression: state.expression,
          posture: state.action, activePosture: state.action, bodyTime: state.elapsed, bodyElapsed: state.elapsed,
          bodyStage: hold ? 'hold' : action?.loop ? 'idle' : 'once', stageTime: state.actionTime, bodyOneShot: !hold && !action?.loop,
          bodyTransitioning: state.actionTransitioning, paused,
          expressionOptions: state.expressions, actionOptions: state.actions,
          supportedExpressions: state.expressions.map(row => row.id), supportedPostures: state.actions.map(row => row.id),
          capabilities: { ...SMALL_CAPABILITIES, intensity: animator.intensityAvailable, blush: materials.faceBlushAvailable, earBlush: false, attention: attention.available, eyeEffects: state.eyeEffectIds },
          attention: attention.getState(),
          characterRender: diagnostics ? materials.getState() : materials.getViewState(), lighting: materials.getLightingState(),
          ...(diagnostics ? { skirtClearance: skirtClearance?.getState() ?? null, akimboMotionSource, akimboError,
            ...(hairFollow ? { hairFollow: { ...hairFollow.getState(), veil: null } } : {}),
            posturesV2MotionSource, posturesV2Error,
            modelSha256: manifest.modelSha256, bodyMotionSample: Object.fromEntries(state.boneSample.map(row => [row.name, { position: row.position, quaternion: row.quaternion, scale: row.scale }])) } : {}),
          skinnedMeshCount: state.meshCount, independentBlushAvailable: materials.faceBlushAvailable,
        };
      },
      getAttentionBoneSample: () => disposed ? null : attention.getBoneSample(),
      getFaceBoneSample() { return null; },
      getBodyBoneSample() { return Object.fromEntries(animator.getState().boneSample.map(row => [row.name, { position: row.position, quaternion: row.quaternion, scale: row.scale }])); },
      setGaze: value => !disposed && attention.setGaze(value),
      setHeadAttitude(value) { attention.setPolicy(attentionPolicy(id, animator.getState({ diagnostics: false }))); return !disposed && attention.setHeadAttitude(value); },
      resetAttention() {
        if (disposed) return false;
        hairFollow?.restore();
        return attention.reset();
      },
      setExpression(value) { return !disposed && animator.setExpression(value); },
      setExpressionIntensity(value) { return !disposed && animator.setExpressionIntensity(value); },
      setBlush(value) { return !disposed && materials.faceBlushAvailable && value != null && !Object.hasOwn(value, 'ears') && blush.set(value); },
      setEyeEffects: value => !disposed && animator.setEyeEffects(value),
      setTearTrail: value => !disposed && value === 'off',
      setPosture(value) { return !disposed && animator.setAction(value); },
      setPostureSample(value) { return !disposed && animator.setAction(value, true); },
      setAutoBlink(value) { return !disposed && typeof value === 'boolean' && animator.setAutoBlink(value); },
      setPaused(value) { if (disposed || typeof value !== 'boolean') return false; paused = value; return true; },
      setRenderFeatures(value) { return !disposed && materials.setFeatures(value); },
      setLighting(value) { return !disposed && materials.setLighting(value); },
      resetLighting() { return !disposed && materials.resetLighting(); },
      // Actor-private QA hook: not exposed as a user-facing rendering preference.
      setSkirtClearanceEnabled(value) { return !disposed && Boolean(skirtClearance) && skirtClearance.setEnabled(value); },
      dispose,
    };
  } catch (error) { dispose(); throw error; }
}

async function loadAdultActor({ signal, baseUrl, renderer, manifestUrl, hairOutlineUrl, beforeMaterials = async () => {}, onProgress }) {
  let form = null, hairFollow = null, skirtLift = null, skirtLiftError = null;
  let resources = null, libraryResources = null, materials = null, placement = null, earTwitch = null, attention = null, tears = null, eyeEffects = null, disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true; skirtLift?.dispose(); hairFollow?.dispose(); form?.dispose(); eyeEffects?.dispose(); attention?.dispose(); earTwitch?.dispose(); tears?.dispose(); placement?.root.removeFromParent(); materials?.dispose(); resources?.dispose(); libraryResources?.dispose();
  }
  try {
    const address = new URL(manifestUrl, baseUrl), assetBase = new URL('./', address);
    onProgress({ stage: 'manifest', message: '正在加载昔涟的独立资源…' });
    const manifest = await fetchJson(address, signal);
    if (![1, 2, 3, 4].includes(manifest.schemaVersion) || !manifest.model || (manifest.schemaVersion === 4 && !manifest.animationLibrary)) throw new Error('Unsupported or incomplete avatar manifest.');
    const modelAddress = new URL(manifest.model, assetBase);
    onProgress({ stage: 'model', message: '正在加载原始模型与贴图…' });
    const bytes = await fetchBytes(modelAddress, signal);
    const actualModelSha256 = await sha256Bytes(bytes);
    const parsed = await parseOwnedGltf(bytes, new URL('./', modelAddress).href);
    resources = parsed.ownership; const gltf = parsed.gltf, source = gltf.scene;
    assertLive(signal);
    let clips = gltf.animations, libraryDiagnostics = {};
    if (manifest.animationLibrary) {
      const definition = manifest.animationLibrary;
      if (definition.baseModelSha256 !== actualModelSha256) throw new Error('Animation library base model identity mismatch.');
      if (typeof definition.file !== 'string' || !/^[a-f0-9]{64}$/.test(definition.sha256 ?? '')) throw new Error('Invalid animation library identity.');
      onProgress({ stage: 'animations', message: '正在校验并绑定昔涟的表情与身体动作…' });
      const libraryAddress = new URL(definition.file, assetBase);
      const libraryBytes = await fetchBytes(libraryAddress, signal, definition.sha256);
      const parsedLibrary = await parseOwnedGltf(libraryBytes, new URL('./', libraryAddress).href);
      libraryResources = parsedLibrary.ownership;
      assertLive(signal);
      const bound = bindAnimationLibrary(source, clips, parsedLibrary.gltf, definition.clipNames);
      clips = bound.clips;
      libraryDiagnostics = { ...bound.diagnostics, animationLibrarySha256: definition.sha256, originalModelSha256: actualModelSha256 };
    }
    const verifiedRig = { modelSha256: actualModelSha256, librarySha256: libraryDiagnostics.animationLibrarySha256 };
    const animation = prepareAnimation(source, clips, manifest, verifiedRig);
    const { faceRegions } = animation;
    const nativeTimes = manifest.blink?.nativeSampleTimes;
    const controller = new ExpressionController({ blinkProfile: manifest.blinkProfile,
      blinkDuration: manifest.blinkDuration ?? manifest.blink?.duration ?? (Array.isArray(nativeTimes) && nativeTimes.length > 1 ? nativeTimes.at(-1) - nativeTimes[0] : undefined) });
    if (!manifest.eyeBoneNames?.length) controller.setAutoBlink(false);
    const body = createBodyAnimator(source, clips, manifest, verifiedRig);
    earTwitch = createEarTwitch({ root: source, modelSha256: actualModelSha256, faceBoneNames: manifest.faceBoneNames });
    const eyeBlend = createHeldPoseBlend({ left: 0, right: 0, wink: 0 }, .20);
    const blush = new BlushController();
    animation.applyFace(controller.getState());
    placement = placeActor(source, 'cyrene');
    form = createCyreneForm({ root: source, modelSha256: actualModelSha256, baseUrl, fetchBytes, beforeMaterials, normalTop: placement.bounds.max.y });
    attention = createAttentionController({ root: source, id: 'cyrene', modelSha256: actualModelSha256 });
    hairFollow = createHairAttitudeFollow({ root: source, id: 'cyrene', modelSha256: actualModelSha256 });
    const hairOutlineSource = await loadHairOutlineSource({ root: source, sidecarUrl: hairOutlineUrl, modelSha256: actualModelSha256,
      parserAssociations: gltf.parser.associations, modelJson: gltf.parser.json, signal });
    assertLive(signal); await beforeMaterials(signal); assertLive(signal);
    materials = await installAvatarMaterials({ root: source, manifest, baseUrl: assetBase, renderer, hairOutlineSource, onProgress,
      onRenderPass(pass, emission) { form.setRenderPass(pass, emission); skirtLift?.syncLayers(); }, onFallback: form.useFallback,
      modelIdentity: { modelSha256: actualModelSha256, parserAssociations: gltf.parser.associations, modelJson: gltf.parser.json } });
    assertLive(signal);
    if (body.supportedPostures.includes('skirt_lift')) {
      try {
        const dress = source.getObjectByName('Body_1');
        const { loadSkirtLiftData } = await import('../animation/skirt-lift-data/index.js');
        const motion = await loadSkirtLiftData(dress.geometry.index.array, signal);
        assertLive(signal);
        skirtLift = bindSkirtLiftSurface(placement.root, dress, motion);
      } catch (error) {
        assertLive(signal);
        // An unavailable cloth clip must never leave an arms-only gesture.
        skirtLiftError = String(error.message ?? error);
      }
    }
    const supportedPostures = body.supportedPostures.filter(id => id !== 'skirt_lift' || skirtLift);
    tears = createTearMeniscus({ root: source, ...verifiedRig });
    eyeEffects = createEyeEffectLayer({
      ...(tears.available ? { tears: {
        autoWeight: state => state.baseWeights.hold_tears,
        update: tears.update,
      } } : {}),
      ...(materials.darkEyesAvailable ? {
        darkEyes: darkEyesAdapter(materials.setDarkEyesWeights, () => materials.darkEyesAvailable),
        brightEyes: darkEyesAdapter(materials.setBrightEyesWeights, () => materials.darkEyesAvailable),
      } : {}),
    });
    const verifiedLibrary = verifiedFaceLibrary(actualModelSha256, verifiedRig.librarySha256);
    const expressionOptions = [
      ...animation.supportedExpressions.filter(id => (id !== 'hold_tears' || tears?.available) && (id !== 'sulky' || materials.sulkyLipInkAvailable)).map(id => ({ id, label: EXPRESSION_LABELS[id] })),
      ...ADULT_OVERLAYS.filter(row => row.layer === 'ears' ? earTwitch.available && (row.id !== 'ear_asymmetric' || verifiedLibrary) :
        row.layer === 'eye' ? animation.eyeOverlayAvailable : faceRegions.options.includes(row)),
    ];
    const supportedExpressions = expressionOptions.map(row => row.id);
    let expressionIntensity = 'normal';
    let selection = resolveExpression('neutral', expressionOptions);
    const bodyState = () => body.getState({ diagnostics: false });
    function compose(base = controller.getState()) {
      const expression = selection.ids.join(',');
      const state = blush.compose({ ...base, expression, requestedExpression: expression, effectiveExpression: expression,
        baseExpression: selection.base, expressionLayers: selection, eyeOverlay: selection.eye, expressionIntensity,
        transitioning: base.transitioning || eyeBlend.transitioning || faceRegions.transitioning || earTwitch.heldTransitioning,
        heldEyeWeights: eyeBlend.value,
        maskedWinkWeight: eyeBlend.value.wink,
        poseWeights: { ...base.baseWeights, wink: 0 }, postureFaceLocked: false });
      return { ...state, tearBeadOpacity: tears.beadOpacity };
    }
    function applySelection(next, mode) {
      expressionIntensity = mode;
      const strength = EXPRESSION_INTENSITIES[mode];
      controller.setExpression(next.base);
      controller.setIntensity(strength);
      faceRegions.select(next, strength);
      eyeBlend.set({ left: Number(next.eye === 'wink_left'), right: Number(next.eye === 'wink_right'),
        wink: next.eye === 'wink' ? winkWeightAt(WINK_SAMPLE_SECONDS) : 0 });
      earTwitch.setHeld(next.ears); selection = next;
    }
    function select(value, mode) {
      if (disposed || !validExpressionIntensity(mode) || (mode === 'subtle' && !verifiedLibrary)) return false;
      let next; try { next = resolveExpression(value, expressionOptions, mode); } catch { return false; }
      applySelection(next, mode);
      return true;
    }
    let skinnedMeshCount = 0; source.traverse(object => { if (object.isSkinnedMesh && !object.userData.avatarAuxiliary) skinnedMeshCount++; });
    function restoreHair() {
      hairFollow.restore();
      form.veilFollow?.restore();
    }
    const actor = {
      id: 'cyrene', label: CHARACTER_SESSION_LABELS.cyrene, ...placement, materials,
      get framingHeadroom() { return form.headroom; },
      get paused() { return controller.paused; },
      get isFallback() { return materials.isFallback; },
      resetForCapture() {
        // Remove additive bone rotations before sampling the native idle pose.
        restoreHair();
        attention.setPolicy(attentionPolicy('cyrene'));
        attention.reset();
        earTwitch.resetForCapture();
        body.resetForCapture();
        skirtLift?.reset();
        controller.resetForCapture();
        selection = resolveExpression('neutral', expressionOptions);
        expressionIntensity = 'normal';
        faceRegions.resetForCapture();
        eyeBlend.reset();
        blush.resetForCapture();
        tears.resetForCapture();
        eyeEffects.resetForCapture();
      },
      advance(dt, camera) {
        if (disposed) return;
        const step = controller.paused ? 0 : dt;
        restoreHair(); attention.restore(); earTwitch.restore();
        const bodyState = body.update(step);
        skirtLift?.update(bodyState);
        blush.update(step); eyeBlend.update(step); faceRegions.update(step);
        const state = compose(controller.update(step));
        animation.applyFace(state);
        materials.setLipInkWeight(state.poseWeights.sulky * faceRegions.baseMouthWeight, animation.sulkyLipInkDeltaY);
        const openness = cyreneEyeOpenness(state);
        attention.update(step, camera, attentionPolicy('cyrene', { ...state, ...bodyState }));
        hairFollow.update(attention);
        earTwitch.update(step);
        form.advance(step);
        form.veilFollow?.update(attention);
        eyeEffects.update(state, openness);
        materials.setBlushWeights(state.faceBlushWeight, state.earBlushWeight);
      },
      getViewState() { return this.getState({ diagnostics: false }); },
      getState({ diagnostics = true } = {}) {
        const state = compose(), materialState = diagnostics ? materials.getDebugState() : materials.getViewState();
        return { ...state, ...body.getState({ diagnostics }), ...form.getState(),
          ...(diagnostics ? { bodyMotionSample: body.getBodyMotionSample(), bodyLandmarks: body.getLandmarks(),
            hairFollow: { ...hairFollow.getState(), veil: form.veilFollow?.getState() ?? null },
            faceMotionSample: animation.getFaceMotionSample(), faceReferenceErrors: animation.getFaceReferenceErrors(), faceTargetErrors: animation.getFaceTargetErrors(),
            ...animation.diagnostics, ...body.diagnostics, ...libraryDiagnostics, tearMeniscus: tears.available ? tears.getState() : null,
            ...(skirtLiftError ? { skirtLiftError } : {}),
            sourceNotes: manifest.provenance ?? {}, fallbacks: manifest.fallbacks ?? {}, modelSha256: actualModelSha256 } : {}),
          postureFacePolicy: null, blinkDuration: controller.blinkDuration,
          blinkSchedulePolicy: 'Native lid profile; independent active-character clock; no inactive catchup',
          ...materialState,
          supportedExpressions: [...supportedExpressions], supportedPostures: [...supportedPostures],
          expressionOptions: expressionOptions.map(row => ({ ...row })),
          actionOptions: supportedPostures.map(id => ({ id, label: POSTURE_LABELS[id] ?? id, loop: !manifest.animations?.postures?.[id]?.once,
            ...(Object.hasOwn(body.postureSampleTimes, id) ? { sampleTime: body.postureSampleTimes[id] } : {}) })),
          earTwitch: earTwitch.getState(), attention: attention.getState(), eyeEffects: eyeEffects.getState(),
          tearTrail: tears.trail.value,
          capabilities: { cyreneForm: form.available, blush: materialState.independentBlushAvailable, earBlush: materialState.independentBlushAvailable, intensity: verifiedLibrary, actionFace: false, attention: attention.available, eyeEffects: eyeEffects.ids, tearTrail: tears.trail.available ? TEAR_TRAILS : false },
          skinnedMeshCount,
        };
      },
      getAttentionBoneSample: () => disposed ? null : attention.getBoneSample(),
      getFaceBoneSample() { return disposed ? null : animation.getFaceMotionSample(true); },
      getBodyBoneSample() { return disposed ? null : body.getBodyBoneSample(); },
      setCyreneForm: form.setForm,
      setCyreneFormStaticSample(seconds) {
        if (!form.setStaticSample(seconds)) return false;
        form.veilFollow?.update(attention);
        return true;
      },
      disableCyreneForm: form.useFallback,
      setGaze: value => !disposed && attention.setGaze(value),
      setHeadAttitude(value) { attention.setPolicy(attentionPolicy('cyrene', { ...compose(), ...bodyState() })); return !disposed && attention.setHeadAttitude(value); },
      resetAttention() {
        if (disposed) return false;
        restoreHair();
        return attention.reset();
      },
      setExpression: value => select(value, expressionIntensity),
      setExpressionIntensity: value => select(selection.ids.join(','), value),
      setPosture(value) { return !disposed && supportedPostures.includes(value) && body.setPosture(value); },
      setPostureSample(value) { return !disposed && body.setPostureSample(value); },
      setAutoBlink(value) { if (disposed || typeof value !== 'boolean') return false; controller.setAutoBlink(value && Boolean(manifest.eyeBoneNames?.length)); return true; },
      setPaused(value) { if (disposed || typeof value !== 'boolean') return false; controller.setPaused(value); return true; },
      setBlush(value) { return !disposed && materials.getViewState().independentBlushAvailable && blush.set(value); },
      setEyeEffects: value => !disposed && eyeEffects.set(value),
      setTearTrail: value => !disposed && tears.trail.set(value),
      setRenderFeatures(value) {
        if (disposed || !value || typeof value !== 'object' || Array.isArray(value)) return false;
        const entries = Object.entries(value);
        if (!entries.length || entries.some(([key, enabled]) => !ADULT_RENDER_KEYS.includes(key) || typeof enabled !== 'boolean')) return false;
        materials.setFeatures(value); return true;
      },
      setLighting(value) { return !disposed && materials.setLighting(value); },
      resetLighting() { return !disposed && materials.resetLighting(); },
      setSurfacePolish(value) { return !disposed && materials.setSurfacePolish(value); },
      setHairDetailTuning(value) { return !disposed && materials.setHairDetailTuning(value); },
      dispose,
    };
    actor.advance(0);
    return actor;
  } catch (error) { dispose(); throw error; }
}

/** Loading has no scene/RAF ownership and never loads any other actor. */
export async function loadCharacterActor(id, options) {
  let actor;
  if (id === 'cyrene') actor = await loadAdultActor(options);
  else if (id === 'mini-cyrene' || id === 'mem') actor = await loadSmallActor(id, options);
  else throw new TypeError(`Unknown character: ${id}`);
  try {
    assertLive(options.signal);
    // Apply the complete default recipe/light before first activation. Reloading
    // a character follows this same path; cached actors keep their chosen style.
    // Unsupported source adapters retain their honest original-color fallback.
    if (!actor.isFallback && !applyCharacterStyle(actor, DEFAULT_CHARACTER_STYLE)) {
      throw new Error('Default character style could not be initialized.');
    }
    return actor;
  } catch (error) { actor.dispose(); throw error; }
}
