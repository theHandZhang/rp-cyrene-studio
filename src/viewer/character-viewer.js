import { CYRENE_FORM_SAMPLE_SECONDS, settleActorToCaptureFrame } from './capture-settle.js';
import * as THREE from 'three';
import { createCharacterSession, CHARACTER_SESSION_IDS, CHARACTER_SESSION_LABELS } from '../characters/character-session.js';
import { createCharacterCamera } from './character-camera.js';
import { loadCharacterActor } from '../characters/character-actors.js';
import { createAvatarRenderPipeline } from '../rendering/avatar-render-pipeline.js';
import { renderPixelRatio } from '../rendering/render-policy.js';
import { createFrameClock } from './frame-clock.js';
import { createCaptureClock } from './capture-clock.js';
import { capturePreviewFrame, encodePng } from './preview-png.js';
import { applyCharacterStyle, characterStyleState } from '../rendering/character-style.js';

/** Synchronous manager; selecting an actor is the only actor-loading entry point.
 * One renderer, one RAF, one scene and one camera/control pair. Inactive actors
 * retain their source controllers/materials but are detached and never advanced.
 */
export function createCharacterViewer({ canvas, manifestUrl, hairOutlineUrl = null,
  initialProjection = 'perspective', initialView = 'closeup', initialZoom = .85, limitPanToActor = true, manualAdvance = false, staticPreview = false,
  previewCamera = Boolean(staticPreview),
  onProgress = () => {}, onStatus = () => {} } = {}) {
  if (!canvas?.getContext) throw new TypeError('createCharacterViewer requires a canvas element.');
  const baseUrl = canvas.ownerDocument?.baseURI ?? globalThis.document?.baseURI ?? 'http://localhost/';
  const documentObject = canvas.ownerDocument ?? globalThis.document;
  const windowObject = documentObject?.defaultView ?? globalThis.window;
  const scene = new THREE.Scene();
  const cameraCache = new Map(), shaderErrors = [], contextWaiters = new Set();
  function beforeMaterials(signal) {
    if (!contextLost) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const abort = () => { contextWaiters.delete(resume); reject(new DOMException('Actor load cancelled', 'AbortError')); };
      const resume = () => { signal.removeEventListener('abort', abort); contextWaiters.delete(resume); resolve(); };
      if (signal.aborted) { abort(); return; }
      contextWaiters.add(resume); signal.addEventListener('abort', abort, { once: true });
    });
  }
  let renderer = null, pipeline = null, session = null, resizeObserver = null, renderCapabilities = null;
  let disposed = false, contextLost = false, frameworkError = null, quality = 'high', pixelRatio = 1;
  const initialStaticPreview = Boolean(staticPreview);
  let staticPreviewMode = initialStaticPreview;
  let syncPreviewBlink = initialStaticPreview;
  // Static preview freezes on the capture-matched frame. Capture owns its own clock.
  let settledActors = new WeakSet();
  function invalidatePreview(actor) {
    if (staticPreviewMode && actor) settledActors.delete(actor);
  }
  const frameClock = createFrameClock();
  let width = 1, height = 1, raf = 0, frameCount = 0, fps = 0, fpsStart = null, fpsFrames = 0, lastStatusTime = -Infinity, cameraActiveUntil = 0;
  let handledShaderErrors = 0;
  let exportRevision = 0;
  const cameraRig = createCharacterCamera({ canvas, previewCamera: Boolean(previewCamera), initialProjection, initialView, initialZoom, limitPanToActor,
    onChange: () => {
      cameraActiveUntil = performance.now() + 250;
      const actor = session?.activeActor;
      if (staticPreviewMode && actor?.getViewState().attention?.gaze === 'camera') invalidatePreview(actor);
    } });
  const active = () => session?.activeActor ?? null;
  const ready = () => !disposed && !contextLost && !frameworkError && Boolean(active());
  const suspended = () => contextLost || Boolean(documentObject?.hidden);
  function resetTiming() { frameClock.reset(); fpsStart = null; fpsFrames = 0; }
  function getDebugState({ diagnostics = true } = {}) {
    const selectedId = session?.selectedId ?? null;
    const characters = Object.fromEntries(CHARACTER_SESSION_IDS.map(id => {
      const slot = session?.getSlot(id);
      const isActive = active()?.id === id;
      const cameraState = isActive ? cameraRig.debug() : cameraCache.get(id)?.debug;
      return [id, { id, label: CHARACTER_SESSION_LABELS[id], status: slot?.status ?? 'off', error: slot?.error ?? null,
        cached: Boolean(slot?.actor), active: isActive, state: slot?.actor && (diagnostics || isActive)
          ? { ...(diagnostics ? slot.actor.getState() : slot.actor.getViewState()), ...cameraState } : null }];
    }));
    const slot = selectedId ? characters[selectedId] : null;
    const actor = active();
    const cameraState = actor ? cameraRig.debug() : { view: initialView, camera: null };
    const state = {
      ...(slot?.state ?? {}),
      mode: 'webgl', ready: ready(), characterId: selectedId, label: selectedId ? CHARACTER_SESSION_LABELS[selectedId] : null,
      characterStatus: slot?.status ?? 'off', characters,
      visibleCharacterIds: (session?.entries() ?? []).filter(([, entry]) => entry.actor?.root.parent === scene).map(([id]) => id),
      error: slot?.error ?? frameworkError, rendererInitFailed: frameworkError !== null, contextLost, disposed,
      capabilities: slot?.state?.capabilities ?? { blush: false, intensity: false, actionFace: false, eyeEffects: [], tearTrail: false },
      eyeEffects: slot?.state?.eyeEffects ?? {},
      tearTrail: slot?.state?.tearTrail ?? 'off',
      expressionOptions: slot?.state?.expressionOptions ?? [], actionOptions: slot?.state?.actionOptions ?? [],
      supportedExpressions: slot?.state?.supportedExpressions ?? [], supportedPostures: slot?.state?.supportedPostures ?? [],
      staticPreview: staticPreviewMode,
      previewSettled: staticPreviewMode && Boolean(actor && settledActors.has(actor)),
      ...cameraState, quality, pixelRatio, fpsBudget: quality === 'economy' ? 30 : 60,
      fps: Math.round(fps * 10) / 10, frameCount, drawCalls: renderer?.info.render.calls ?? 0, triangles: renderer?.info.render.triangles ?? 0,
      gpuMemory: { geometries: renderer?.info.memory.geometries ?? 0, textures: renderer?.info.memory.textures ?? 0, programs: renderer?.info.programs?.length ?? 0 },
      viewport: { width, height, drawingWidth: canvas.width, drawingHeight: canvas.height },
      modelBounds: actor ? { min: actor.bounds.min.toArray(), max: actor.bounds.max.toArray() } : null,
      avatarFeetAnchor: actor ? [...actor.feet] : null,
      shaderErrors: [...shaderErrors], threeRevision: THREE.REVISION,
      rendererCount: !disposed && renderer ? 1 : 0,
      ...pipeline?.getDebugState(),
    };
    return { ...state, characterStyle: characterStyleState(state) };
  }
  const getViewState = () => getDebugState({ diagnostics: false });
  function notify() { if (!disposed) onStatus(getViewState()); }
  function clearStage() {
    if (!renderer || disposed || contextLost) return;
    renderer.setRenderTarget(null); renderer.clear(true, true, true);
  }
  function renderFrame(dt = 0, render = true) {
    const actor = active();
    if (!renderer || disposed || contextLost || !actor) return;
    cameraRig.update(dt);
    const camera = cameraRig.camera;
    if (staticPreviewMode) {
      if (!suspended() && !actor.paused && !settledActors.has(actor)) {
        settleActorToCaptureFrame({ actor, camera, updateWorld: () => scene.updateMatrixWorld(true) });
        settledActors.add(actor);
      } else {
        actor.advance(0, camera);
        scene.updateMatrixWorld(true);
      }
    } else {
      actor.advance(suspended() ? 0 : dt, camera);
      scene.updateMatrixWorld(true);
    }
    if (!render) return;
    actor.materials.updateCamera(camera);
    pipeline.render(scene, camera);
    if (shaderErrors.length > handledShaderErrors) {
      const faults = shaderErrors.slice(handledShaderErrors); handledShaderErrors = shaderErrors.length;
      for (const fault of faults) {
        const owner = session.getSlot(fault.owner)?.actor;
        if (fault.technique) owner?.disableCyreneForm(fault.message);
        else owner?.materials.useFallback(fault.message);
      }
      cameraRig.refreshFraming();
      pipeline.render(scene, camera);
      if (shaderErrors.length > handledShaderErrors) throw new Error('角色增强材质和原色回退均无法渲染。');
    }
    frameCount++;
  }
  function refresh(render = !manualAdvance || staticPreviewMode || active()?.paused) {
    if (disposed) return;
    try { renderFrame(0, render); }
    catch (error) { session?.failActive(error); clearStage(); }
    notify();
  }
  function resize({ afterExport = false } = {}) {
    if (disposed) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || canvas.clientWidth || 640));
    const h = Math.max(1, Math.round(rect.height || canvas.clientHeight || 800));
    const ratio = renderPixelRatio(quality, windowObject?.devicePixelRatio || 1);
    // A delayed ResizeObserver delivery must not clear a just-frozen canvas.
    if (manualAdvance && !staticPreviewMode && w === width && h === height && ratio === pixelRatio
      && canvas.width === Math.floor(w * ratio) && canvas.height === Math.floor(h * ratio)) return;
    width = w; height = h; pixelRatio = ratio;
    if (!contextLost) {
      // setPixelRatio resizes the previous buffer first. Applying the screen DPR
      // to a 4K export even briefly could exceed the hardware limit.
      if (afterExport) renderer.setDrawingBufferSize(width, height, pixelRatio);
      else { renderer?.setPixelRatio(pixelRatio); renderer?.setSize(width, height, false); }
      pipeline?.resize(canvas.width, canvas.height, pixelRatio, quality);
    }
    cameraRig.resize(width, height); cameraRig.setEnabled(ready());
    for (const [, slot] of session?.entries() ?? []) slot.actor?.materials.setViewport(canvas.width, canvas.height, pixelRatio);
  }
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, stencil: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
    const gl = renderer.getContext();
    renderCapabilities = { hasStencil: gl.getParameter(gl.STENCIL_BITS) > 0, maxAnisotropy: renderer.capabilities.getMaxAnisotropy() };
    renderer.debug.checkShaderErrors = true;
    renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      const shaderSource = `${gl.getShaderSource(vertex) ?? ''}\n${gl.getShaderSource(fragment) ?? ''}`;
      const match = /#define\s+COMPANION_RENDER_ID\s+([12])\b/.exec(shaderSource);
      const technique = /#define\s+CYRENE_TECHNIQUE\s+1\b/u.test(shaderSource);
      shaderErrors.push({ owner: technique ? 'cyrene' : match ? match[1] === '1' ? 'mini-cyrene' : 'mem' : active()?.id ?? 'cyrene',
        ...(technique && { technique: true }),
        message: gl.getProgramInfoLog(program) || 'WebGL shader program failed',
        vertex: (gl.getShaderInfoLog(vertex) || '').slice(0, 4000), fragment: (gl.getShaderInfoLog(fragment) || '').slice(0, 4000) });
    };
  } catch (error) { frameworkError = String(error.message ?? error); }
  // Existing validated pass/compositing framework dispatches to only one actor.
  const materialProxy = { get isFallback() { return active()?.isFallback ?? false; },
    getEmissionState() { return active()?.materials.getEmissionState?.() ?? { enabled: false }; },
    getSurfaceDiffusionState() { return active()?.materials.getSurfaceDiffusionState?.(); },
    setRenderPass(pass) { active()?.materials.setRenderPass(pass); } };
  if (renderer) pipeline = createAvatarRenderPipeline(renderer, materialProxy);
  session = createCharacterSession({
    load: async (id, { signal }) => {
      if (frameworkError || !renderer) throw new Error(frameworkError || 'WebGL is unavailable.');
      return loadCharacterActor(id, { signal, renderer, renderCapabilities, beforeMaterials, baseUrl, manifestUrl, hairOutlineUrl,
        onProgress: progress => { if (!disposed && !signal.aborted && session.selectedId === id) onProgress({ ...progress, characterId: id }); } });
    },
    onDeactivate(actor, id) {
      exportRevision++;
      const saved = cameraRig.deactivate();
      if (saved) cameraCache.set(id, saved);
      actor.root.removeFromParent(); resetTiming(); fps = 0; clearStage();
    },
    onActivate(actor, id) {
      if (staticPreviewMode || syncPreviewBlink) {
        actor.setAutoBlink(!staticPreviewMode);
        if (id === 'cyrene' && actor.getViewState().cyreneForm === 'technique') {
          actor.setCyreneFormStaticSample(staticPreviewMode ? CYRENE_FORM_SAMPLE_SECONDS : null);
        }
      }
      actor.materials.setQuality(quality); actor.materials.setViewport(canvas.width, canvas.height, pixelRatio);
      cameraRig.activate(actor, cameraCache.get(id)?.snapshot ?? null);
      cameraRig.setEnabled(!contextLost);
      scene.add(actor.root); resetTiming(); fps = 0;
    },
    onReset(id) { cameraCache.delete(id); },
    onChange: notify,
  });
  function tick(now) {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    if (!ready() || suspended()) { resetTiming(); return; }
    const limit = quality === 'economy' ? 30 : 60;
    const budget = active().paused && now > cameraActiveUntil ? Math.min(limit, 15) : limit;
    const step = frameClock.sample(now, budget);
    if (step === null) return;
    try {
      renderFrame(step);
      if (fpsStart === null) fpsStart = now;
      fpsFrames++;
      if (now - fpsStart >= 700) { fps = fpsFrames * 1000 / (now - fpsStart); fpsStart = now; fpsFrames = 0; }
      if (now - lastStatusTime >= 250) { lastStatusTime = now; notify(); }
    } catch (error) { session.failActive(error); clearStage(); resetTiming(); }
  }
  const onVisibility = () => { resetTiming(); if (documentObject.hidden) fps = 0; notify(); };
  const onLost = event => { event.preventDefault(); contextLost = true; exportRevision++; cameraRig.setEnabled(false); resetTiming(); fps = 0; notify(); };
  const onRestored = () => { if (disposed) return; contextLost = false; for (const resume of [...contextWaiters]) resume(); resetTiming(); resize(); refresh(); };
  documentObject?.addEventListener('visibilitychange', onVisibility);
  windowObject?.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onRestored);
  if (typeof ResizeObserver !== 'undefined') { resizeObserver = new ResizeObserver(resize); resizeObserver.observe(canvas); }
  resize();
  // A deterministic capture owns the clock from actor activation onwards.
  // In particular, waiting for optional assets must not advance the idle pose.
  if (!manualAdvance) raf = requestAnimationFrame(tick);

  function actorCall(method, args, adultOnly = false) {
    const actor = active();
    if (!ready() || (adultOnly && actor.id !== 'cyrene') || typeof actor[method] !== 'function') return false;
    const result = actor[method](...args);
    if (result !== false) {
      if (method === 'setPaused') resetTiming();
      if (method === 'setPosture' || method === 'setPostureSample') cameraRig.refreshFraming();
      if (['setExpression', 'setExpressionIntensity', 'setPosture', 'setPostureSample', 'setHeadAttitude', 'setGaze', 'resetAttention', 'setBlush'].includes(method))
        invalidatePreview(actor);
      refresh();
    }
    return result;
  }
  function cameraCall(method, args) {
    if (!ready()) return false;
    const result = cameraRig[method](...args);
    if (result) {
      const actor = active();
      if (staticPreviewMode && actor?.getViewState().attention?.gaze === 'camera') invalidatePreview(actor);
      refresh();
    }
    return result;
  }
  return {
    get ready() { return ready(); },
    async exportPng({ width, height }) {
      const snapshot = getViewState();
      if (manualAdvance || !snapshot.ready || snapshot.cyreneFormLoading || snapshot.shaderErrors.length)
        throw new Error('角色画面暂不可导出。');
      if (![1024, 2048, 4096].includes(height) || width !== height * 3 / 4)
        throw new RangeError('不支持的 PNG 输出尺寸。');
      const revision = ++exportRevision;
      const frame = capturePreviewFrame({
        actor: active(), renderer, pipeline, cameraRig, scene, snapshot, shaderErrors, resize,
        redraw() { resetTiming(); renderFrame(); },
      }, { width, height });
      const blob = await encodePng(frame);
      if (!ready() || revision !== exportRevision) throw new DOMException('画面已切换。', 'AbortError');
      return blob;
    },
    advanceFrame: createCaptureClock({ manualAdvance, staticPreview: initialStaticPreview, ready, suspended, renderFrame }),
    getDebugState, getViewState,
    getDiagnostics: getDebugState,
    getAttentionBoneSample: () => disposed ? null : active()?.getAttentionBoneSample() ?? null,
    getFaceBoneSample: () => disposed ? null : active()?.getFaceBoneSample() ?? null,
    getBodyBoneSample: () => disposed ? null : active()?.getBodyBoneSample() ?? null,
    async selectCharacter(id) {
      if (disposed) return false;
      const cached = manualAdvance && !staticPreviewMode && session.getSlot(id)?.actor;
      const result = await session.selectCharacter(id);
      if (!disposed && result) {
        resize();
        if (!cached) refresh(true);
      }
      return result && ready();
    },
    resetForCapture() {
      if (!manualAdvance || staticPreviewMode || !ready() || suspended()) return false;
      const actor = active();
      actor.resetForCapture();
      cameraCache.delete(actor.id);
      cameraRig.activate(actor);
      resetTiming();
      renderFrame(0, false);
      return true;
    },
    async resetCharacter() {
      if (disposed || contextLost) return false;
      const result = await session.resetCharacter();
      if (!disposed && result) { resize(); refresh(); }
      return result && ready();
    },
    setGaze: (...args) => actorCall('setGaze', args),
    setHeadAttitude: (...args) => actorCall('setHeadAttitude', args),
    resetAttention: () => actorCall('resetAttention', []),
    setExpression: (...args) => actorCall('setExpression', args),
    setExpressionIntensity: (...args) => actorCall('setExpressionIntensity', args),
    setPosture: (...args) => actorCall('setPosture', args),
    setPostureSample: (...args) => actorCall('setPostureSample', args),
    setCyreneFormStaticSample: (...args) => actorCall('setCyreneFormStaticSample', args, true),
    async setCyreneForm(value) {
      const actor = active();
      if (!ready() || actor.id !== 'cyrene') return false;
      const pending = actor.setCyreneForm(value);
      notify();
      const applied = await pending;
      if (applied && value === 'technique') {
        actor.setCyreneFormStaticSample(staticPreviewMode ? CYRENE_FORM_SAMPLE_SECONDS : null);
      }
      if (!disposed && actor === active()) {
        if (applied) {
          cameraRig.refreshFraming();
          invalidatePreview(actor);
        }
        refresh();
        return applied && ready() && actor.getViewState().cyreneForm === value;
      }
      return applied;
    },
    setStaticPreview(value) {
      if (disposed || manualAdvance || typeof value !== 'boolean') return false;
      if (value === staticPreviewMode) return true;
      staticPreviewMode = value;
      syncPreviewBlink = true;
      settledActors = new WeakSet();
      const actor = active();
      if (actor) {
        actor.setAutoBlink(!staticPreviewMode);
        if (actor.id === 'cyrene' && actor.getViewState().cyreneForm === 'technique') {
          actor.setCyreneFormStaticSample(staticPreviewMode ? CYRENE_FORM_SAMPLE_SECONDS : null);
        }
      }
      resetTiming();
      if (ready()) refresh();
      else notify();
      return true;
    },
    setAutoBlink: (...args) => actorCall('setAutoBlink', args),
    setPaused: (...args) => actorCall('setPaused', args),
    setBlush: (...args) => actorCall('setBlush', args),
    setEyeEffects: (...args) => actorCall('setEyeEffects', args),
    setTearTrail: (...args) => actorCall('setTearTrail', args),
    setStylePreset(id) {
      if (!ready()) return false;
      const applied = applyCharacterStyle(active(), id);
      if (applied) refresh();
      return applied;
    },
    setRenderFeatures: (...args) => actorCall('setRenderFeatures', args),
    setLighting: (...args) => actorCall('setLighting', args),
    resetLighting: () => actorCall('resetLighting', []),
    setSurfacePolish: (...args) => actorCall('setSurfacePolish', args, true),
    setHairDetailTuning: (...args) => actorCall('setHairDetailTuning', args, true),
    setView: (...args) => cameraCall('setView', args),
    setProjection: (...args) => cameraCall('setProjection', args),
    setZoom: (...args) => cameraCall('setZoom', args),
    rotateView: (...args) => cameraCall('rotateView', args),
    panView: (...args) => cameraCall('panView', args),
    setOrbitView: (...args) => cameraCall('setOrbitView', args),
    resetView: (...args) => cameraCall('resetView', args),
    setQuality(value) {
      if (disposed || contextLost || !['high', 'economy'].includes(value)) return false;
      quality = value; for (const [, slot] of session.entries()) slot.actor?.materials.setQuality(value);
      resize(); resetTiming(); refresh(); return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true; cancelAnimationFrame(raf); raf = 0;
      resizeObserver?.disconnect(); documentObject?.removeEventListener('visibilitychange', onVisibility); windowObject?.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
      session.dispose(); cameraRig.dispose(); pipeline?.dispose(); renderer?.dispose(); scene.clear(); cameraCache.clear();
      // The UI is event-driven now: publish the terminal state once even though
      // normal notifications/RAF are disabled. External dispose must disable UI.
      onStatus(getViewState());
    },
  };
}
