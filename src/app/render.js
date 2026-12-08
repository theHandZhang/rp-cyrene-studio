import { createCharacterViewer } from '../character-viewer.js';
import { RUNTIME_ASSETS } from '../runtime-assets.js';
import { EYE_EFFECT_DEFAULTS } from '../animation/eye-effect-layer.js';
import { RENDER_DEFAULTS, renderError, techniqueError, loadedRenderCatalog, validateLoadedRender, renderPoseSettled, renderStateSettled, assertRenderHealthy } from './render-contract.js';

import {
  CYRENE_FORM_SAMPLE_SECONDS,
  CAPTURE_STEP_SECONDS,
  CAPTURE_MAX_TICKS,
  CAPTURE_TECHNIQUE_MIN_TICKS,
  CAPTURE_RENDER_TAIL_FRAMES,
} from '../viewer/capture-settle.js';
const canvas = document.querySelector('#character-render');
let viewer = null, options = null, started = null, result = null;
function accepted(value, label) {
  if (value === false) throw renderError('REQUEST_REJECTED', `Character rejected ${label}.`);
  return value;
}
function dispose() { viewer?.dispose(); viewer = options = started = result = null; }
async function load(character) {
  result = options = started = null;
  const last = viewer?.getViewState();
  if (last?.disposed || last?.contextLost || last?.rendererInitFailed || last?.shaderErrors.length) dispose();
  viewer ??= createCharacterViewer({ canvas, manifestUrl: RUNTIME_ASSETS.adult, hairOutlineUrl: RUNTIME_ASSETS.hair,
    manualAdvance: true, staticPreview: false, limitPanToActor: false,
    initialProjection: RENDER_DEFAULTS.projection, initialView: RENDER_DEFAULTS.view, initialZoom: RENDER_DEFAULTS.zoom });
  if (viewer.ready) accepted(viewer.setPaused(false), 'resume');
  if (!await viewer.selectCharacter(character)) throw renderError('LOAD_FAILED', viewer.getViewState().error || 'Character failed to load.');
  assertRenderHealthy(viewer.getViewState());
}
async function describe(character) { await load(character); return loadedRenderCatalog(viewer.getViewState()); }
function checkTechnique(state, applied = true) {
  if (!applied || state.cyreneForm !== 'technique' || state.cyreneFormError || state.cyreneFormLoading
    || state.cyreneFormSampleTime !== CYRENE_FORM_SAMPLE_SECONDS) {
    const failed = !state.capabilities.cyreneForm || state.shaderErrors?.length;
    throw techniqueError(failed ? 'RENDER_FALLBACK' : 'UNSUPPORTED_OPTION',
      state.cyreneFormError || 'Technique form unavailable. No screenshot was published.');
  }
}
async function prepare(settings, requestedEyeEffects) {
  settings = { form: RENDER_DEFAULTS.form, intensity: RENDER_DEFAULTS.intensity, tearTrail: RENDER_DEFAULTS.tearTrail,
    panX: RENDER_DEFAULTS.panX, panY: RENDER_DEFAULTS.panY, ...settings };
  await load(settings.character);
  accepted(viewer.resetForCapture(), 'capture reset');
  const state = viewer.getViewState();
  if (state.viewport.width !== settings.width || state.viewport.height !== settings.height)
    throw renderError('SIZE_MISMATCH', 'Capture viewport did not synchronize with the request.');
  validateLoadedRender(settings, state, requestedEyeEffects);
  options = settings;
  // Equip first so every camera preset measures the halo. Normal needs no sidecar.
  if (options.character === 'cyrene') {
    const applied = await viewer.setCyreneForm(options.form);
    if (options.form === 'technique') {
      const sampled = applied && viewer.setCyreneFormStaticSample(CYRENE_FORM_SAMPLE_SECONDS);
      checkTechnique(viewer.getViewState(), sampled);
    } else if (state.cyreneForm !== 'normal') accepted(applied, 'normal form');
  }
  accepted(viewer.setStylePreset(options.style), 'style');
  accepted(viewer.setView(options.view), 'view');
  accepted(viewer.setProjection(options.projection), 'projection');
  accepted(viewer.setOrbitView(options.azimuth * Math.PI / 180, options.elevation * Math.PI / 180), 'camera angle');
  accepted(viewer.setZoom(options.zoom), 'zoom');
  if (options.panX !== 0 || options.panY !== 0)
    accepted(viewer.panView(options.panX, options.panY), 'camera pan');
  const posture = state.actionOptions.find(row => row.id === options.posture);
  accepted(Number.isFinite(posture.sampleTime) ? viewer.setPostureSample(options.posture) : viewer.setPosture(options.posture), 'posture');
  accepted(viewer.setExpression(options.expression), 'expression');
  accepted(viewer.setExpressionIntensity(options.intensity), 'expression intensity');
  if (state.capabilities.blush) accepted(viewer.setBlush({
    face: { mode: 'manual', value: options.faceBlush },
    ...(options.character === 'cyrene' ? { ears: { mode: 'manual', value: options.earBlush } } : {}),
  }), 'blush');
  const effects = Object.fromEntries(state.capabilities.eyeEffects.map(id => [id, options[id] ?? EYE_EFFECT_DEFAULTS[id]]));
  if (Object.keys(effects).length) accepted(viewer.setEyeEffects(effects), 'eye effects');
  if (options.tearTrail !== 'off') accepted(viewer.setTearTrail(options.tearTrail), 'cheek tear trail');
  if (options.gaze !== 'off') accepted(viewer.setGaze(options.gaze), 'gaze');
  if (options.head !== 'off' && !viewer.getViewState().actionTransitioning)
    accepted(viewer.setHeadAttitude(options.head), 'head');
  started = viewer.getViewState();
}

/** Read the freshly rendered WebGL buffer, not a stale preserveDrawingBuffer=false frame. */
function pixels() {
  const gl = canvas.getContext('webgl2');
  if (!gl || gl.isContextLost()) throw renderError('WEBGL_UNAVAILABLE', 'A live WebGL2 context is required.');
  const bytes = new Uint8Array(canvas.width * canvas.height * 4);
  gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  if (gl.getError() !== gl.NO_ERROR) throw renderError('PIXEL_READ_FAILED', 'Unable to inspect the rendered frame.');
  let visible = 0;
  for (let i = 3; i < bytes.length; i += 4) if (bytes[i] > 8) visible++;
  if (visible < 16) throw renderError('EMPTY_RENDER', 'Character render is empty; no PNG was published.');
  return { visiblePixels: visible, totalPixels: canvas.width * canvas.height };
}

function settle() {
  let pendingHead = options.head !== 'off' && started.actionTransitioning;
  let render = false, previous = null, stable = 0, state;
  for (let tick = 1; tick <= CAPTURE_MAX_TICKS; tick++) {
    accepted(viewer.advanceFrame(CAPTURE_STEP_SECONDS, { render }), 'capture clock');
    state = viewer.getViewState();
    if (options.form === 'technique') checkTechnique(state);
    if (pendingHead && !state.actionTransitioning) {
      accepted(viewer.setHeadAttitude(options.head), 'head');
      pendingHead = false;
      continue;
    }
    if (!render) {
      // Preserve the old technique idle phase (nine 100 ms ticks) at 60 Hz.
      render = renderPoseSettled(options, state, started) && (options.form !== 'technique' || tick >= CAPTURE_TECHNIQUE_MIN_TICKS);
      continue;
    }
    if (options.character !== 'cyrene') {
      // Three consecutive deltas between actual rendered morph samples.
      const morphs = viewer.getDiagnostics().morphValues;
      const sweat = !state.capabilities.eyeEffects.includes('sweat') || morphs['汗颜'] === state.eyeEffects.sweat.weight;
      const same = previous && Object.keys(morphs).every(key => Math.abs(morphs[key] - previous[key]) < 1e-5);
      stable = sweat && same ? stable + 1 : 0;
      previous = morphs;
      if (stable < CAPTURE_RENDER_TAIL_FRAMES) continue;
    }
    if (renderStateSettled(options, state, started)) return state;
  }
  throw renderError('RENDER_FAILED', 'Capture did not settle within 10 virtual seconds.', {
    posture: state.activePosture, stage: state.bodyStage, expression: state.effectiveExpression,
    head: state.attention?.effectiveHeadAttitude, elapsed: state.bodyElapsed, stableMorphFrames: stable,
    transitions: Object.keys(state).filter(key => /transitioning$/iu.test(key) && state[key]),
  });
}

function freezeWhenReady() {
  if (result) return result;
  if (!options || !viewer) throw renderError('NOT_PREPARED', 'Prepare a render before capturing.');
  const state = settle();
  if (options.gaze !== 'off' && state.attention.eyeWeight <= 1e-5)
    throw renderError('INCOMPATIBLE_OPTIONS', 'The selected closed-eye face suppresses gaze. Use --gaze off.',
      { option: '--gaze', allowedValues: ['off'], suggestion: '--gaze off' });
  if (options.head !== 'off' && (!state.attention?.headAllowed || state.attention?.effectiveHeadAttitude !== options.head))
    throw renderError('INCOMPATIBLE_OPTIONS', 'The selected posture restricts head attitude. Use --head off. You can still use --gaze.',
      { option: '--head', allowedValues: ['off'], suggestion: '--head off' });
  accepted(viewer.setPaused(true), 'pause'); // synchronously renders the frozen pose
  const pixelInfo = pixels();
  const frozen = viewer.getViewState();
  if (options.form === 'technique') checkTechnique(frozen);
  assertRenderHealthy(frozen);
  // High quality deliberately supersamples its WebGL buffer (>=1.5x). The
  // browser screenshot uses DPR1 CSS pixels, preserving the requested PNG size.
  if (frozen.viewport.width !== options.width || frozen.viewport.height !== options.height)
    throw renderError('SIZE_MISMATCH', 'The rendered CSS viewport has unexpected dimensions.');
  result = { character: frozen.characterId, form: frozen.cyreneForm ?? 'normal', expression: frozen.expression, effectiveExpression: frozen.effectiveExpression,
    baseExpression: frozen.baseExpression ?? frozen.expression, intensity: frozen.intensity,
    expressionIntensity: frozen.expressionIntensity, sampleTimes: frozen.expressionLayers?.sampleTimes ?? {},
    settledAfterSeconds: frozen.bodyElapsed - started.bodyElapsed,
    posture: frozen.activePosture, style: frozen.characterStyle.id, gaze: frozen.attention?.gaze ?? 'off',
    ...(frozen.cyreneFormSampleTime != null ? { formSampleTime: frozen.cyreneFormSampleTime } : {}),
    ...(frozen.actionSampleTime != null ? { postureSampleTime: frozen.actionSampleTime } : {}),
    head: frozen.attention?.effectiveHeadAttitude ?? 'off',
    faceBlush: frozen.faceBlushWeight ?? 0, earBlush: frozen.earBlushWeight ?? 0,
    eyeEffects: Object.fromEntries(frozen.capabilities.eyeEffects.map(id => [id, frozen.eyeEffects[id]])), tearTrail: frozen.tearTrail,
    view: frozen.view, projection: frozen.camera.projection, zoom: frozen.camera.zoom, panX: frozen.camera.panX, panY: frozen.camera.panY,
    azimuth: frozen.camera.azimuth * 180 / Math.PI, elevation: frozen.camera.elevation * 180 / Math.PI,
    paused: frozen.paused, frameCount: frozen.frameCount - started.frameCount, renderWidth: canvas.width, renderHeight: canvas.height, ...pixelInfo };
  return result;
}

// A dedicated capture bridge; the interactive Demo and its debug bridge stay unchanged.
window.__RP_CHARACTER_RENDER__ = { version: 1, describe, prepare, freezeWhenReady, dispose };
window.addEventListener('pagehide', dispose, { once: true });
