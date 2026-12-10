// @ts-check
import { expressionTokens, resolveExpression, EXPRESSION_INTENSITIES, FACE_SETTLE_SECONDS } from '../animation/expression-selection.js';
import { EYE_EFFECT_DEFAULTS, TEAR_TRAILS, autoSweatWeight, conflictingEyeEffects, cyreneEyeOpenness, darkEyeOpenness, isIrisEffect, normalizeEyeEffectRequest, validEyeEffectValue } from '../animation/eye-effect-layer.js';
import { CHARACTER_IDS, CHARACTER_CATALOG } from '../characters/character-catalog.js';
import { CHARACTER_STYLE_PRESETS } from '../rendering/character-style.js';
import {
  GAZE_MODES,
  HEAD_ATTITUDE_MODES,
  HEAD_ATTITUDE_OPTIONS,
  attentionPolicy,
  resolveHeadAttitude,
} from '../animation/attention-controller.js';
import { CHARACTER_VIEWS } from '../viewer/character-camera.js';
import { CAMERA_RANGES } from '../viewer/camera-math.js';
import { describeExpression, describePosture, describeShots } from './render-catalog-metadata.js';

export const RENDER_DEFAULTS = Object.freeze({
  character: 'cyrene', form: 'normal', expression: 'neutral', intensity: 'normal', posture: 'idle',
  faceBlush: 0, earBlush: 0, ...EYE_EFFECT_DEFAULTS, tearTrail: 'off', gaze: 'off', head: 'off', style: 'frontlit', view: 'closeup',
  projection: 'orthographic', zoom: 1, azimuth: 0, elevation: 0, panX: 0, panY: 0,
  width: 768, height: 1024, timeoutMs: 120000,
});
const RUNTIME_KEYS = /** @type {const} */ (['output', 'browser']);
const COMPANION_EYE_EFFECTS = ['stars', 'hearts', 'sweat'];
export const PNG_EDGE_RANGE = Object.freeze([128, 4096]);
const RANGE = Object.freeze({
  faceBlush: [0, 1], earBlush: [0, 1], ...CAMERA_RANGES,
  width: PNG_EDGE_RANGE, height: PNG_EDGE_RANGE,
  timeoutMs: [1, 600000],
});
const ENUMS = { character: CHARACTER_IDS, form: ['normal', 'technique'], gaze: GAZE_MODES, intensity: Object.keys(EXPRESSION_INTENSITIES),
  style: CHARACTER_STYLE_PRESETS.map(row => row.id), view: CHARACTER_VIEWS,
  projection: ['orthographic', 'perspective'], tearTrail: TEAR_TRAILS };

/** @typedef {import('../animation/eye-effect-layer.js').EyeEffectId} EyeId */
/** @typedef {keyof typeof RANGE} NumericOption */
/** @typedef {Record<NumericOption, number> & Record<EyeId, import('../animation/eye-effect-layer.js').EyeEffectValue> &
 *   Record<'character'|'form'|'expression'|'posture'|'gaze'|'head'|'style'|'view'|'projection'|'tearTrail', string> &
 *   { intensity: keyof typeof EXPRESSION_INTENSITIES, output?: string, browser?: string }} RenderOptions */
/** @typedef {import('../animation/expression-selection.js').ExpressionOption} ExpressionOption */
/** @typedef {{id: string, label?: string, loop?: boolean, sampleTime?: number}} Posture */
/** @typedef {{ready: boolean, disposed?: boolean, contextLost?: boolean, error?: string | null,
 *   materialFallbacks?: {mesh: string, material: string, slot: number, reason: string}[],
 *   shaderErrors?: readonly unknown[], shaderFallback?: boolean, characterRender?: {status: string},
 *   characterStyle: {available: boolean, id: string}}} RenderHealth */
/** @typedef {RenderHealth & {characterId: string, label: string, actionOptions: Posture[], expressionOptions: ExpressionOption[],
 *   capabilities: {eyeEffects?: readonly EyeId[], intensity?: boolean, blush?: boolean, earBlush?: boolean,
 *     attention?: boolean, cyreneForm?: boolean, tearTrail?: readonly string[] | false}}} CatalogState */
/** @typedef {{frameCount: number, bodyElapsed: number}} CaptureClock */
/** @typedef {CatalogState & CaptureClock & import('../animation/eye-effect-layer.js').EyeEffectPose & {
 *   posture: string, activePosture: string, bodyStage: string, bodyTransitioning?: boolean, actionTransitioning?: boolean,
 *   transitioning?: boolean, actionFaceTransitioning?: boolean, prayerFaceTransitioning?: boolean, blushTransitioning?: boolean,
 *   autoBlink: boolean, view: string,
 *   camera: {projection: string, zoom: number, panX: number, panY: number}, effectiveExpression: string,
 *   expressionIntensity: string, tearTrail: string,
 *   cyreneForm?: string, cyreneFormLoading?: boolean, cyreneFormError?: string | null,
 *   poseWeights: Record<string, number>, expressionLayers?: {ears?: string}, earTwitch?: {held: string | null},
 *   actionSample?: boolean, actionSampleTime?: number, faceBlushWeight?: number, earBlushWeight?: number,
 *   eyeEffects?: Partial<Record<EyeId, import('../animation/eye-effect-layer.js').EyeChannel>>,
 *   eyeOpenness?: import('../animation/eye-effect-layer.js').EyeOpenness,
 *   attention?: {gaze?: string, headAttitudeTransitioning?: boolean, headAllowed?: boolean, headAttitude?: string,
 *     effectiveHeadAttitude?: string | null}}} CaptureState */

const numericKeys = /** @type {NumericOption[]} */ (Object.keys(RANGE));
const eyeIds = /** @type {EyeId[]} */ (Object.keys(EYE_EFFECT_DEFAULTS));

/** @param {string} code @param {string} message @param {object} [details] */
export function renderError(code, message, details) {
  return Object.assign(new Error(message), { code }, details && { details });
}

/** @param {string} key */
const flagFor = key => '--' + key.replace(/[A-Z]/gu, letter => '-' + letter.toLowerCase());
/** @param {string} key */
function omitOption(key) {
  const option = flagFor(key);
  return { option, allowedValues: [], suggestion: `omit ${option}`, removeOptions: [option] };
}

/** @param {NumericOption} key @param {number} value */
function validateNumber(key, value) {
  const [min, max] = RANGE[key];
  const integer = ['width', 'height', 'timeoutMs'].includes(key);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    const option = flagFor(key);
    const clamped = Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : RENDER_DEFAULTS[key];
    const correction = integer ? Math.round(clamped) : clamped;
    throw renderError('INVALID_ARGS', `${key} must be ${integer ? 'an integer' : 'a finite number'} in ${min}..${max}.`,
      { option, suggestion: `${option} ${correction}` });
  }
}

/** @param {unknown} value */
function eyeEffectCorrection(value) {
  if (value === true || (typeof value === 'string' && ['true', 'on', 'yes'].includes(value))) return 1;
  if (value === false || (typeof value === 'string' && ['false', 'off', 'no'].includes(value))) return 0;
  return 'auto';
}

/** One schema for the CLI and the importable Node API. Never invoke accessors.
 * @param {unknown} raw @returns {RenderOptions} */
export function normalizeRenderOptions(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(raw)))
    throw renderError('INVALID_ARGS', 'Render options must be a plain object.');
  /** @type {RenderOptions} */
  const options = { ...RENDER_DEFAULTS };
  for (const key of Reflect.ownKeys(raw)) {
    if (typeof key !== 'string' || (!Object.hasOwn(RENDER_DEFAULTS, key) && !RUNTIME_KEYS.some(pathKey => pathKey === key)))
      throw renderError('INVALID_ARGS', `Unknown render option: ${String(key)}`);
    const field = Object.getOwnPropertyDescriptor(raw, key);
    if (!field || !Object.hasOwn(field, 'value')) throw renderError('INVALID_ARGS', 'Accessors are not accepted.');
    Reflect.set(options, key, field.value);
  }
  for (const key of /** @type {(keyof typeof ENUMS)[]} */ (Object.keys(ENUMS))) {
    if (key === 'form' && options.character !== 'cyrene' && Object.hasOwn(raw, key))
      throw renderError('UNSUPPORTED_OPTION', 'Only cyrene supports --form. Omit it for companions.', omitOption(key));
    const values = ENUMS[key];
    if (!values.includes(options[key])) {
      const option = flagFor(key);
      throw renderError('INVALID_ARGS', `${key} must be one of: ${values.join(', ')}`,
        { option, allowedValues: [...values], suggestion: `${option} ${RENDER_DEFAULTS[key]}` });
    }
  }
  for (const key of numericKeys) validateNumber(key, options[key]);
  if (options.character !== 'cyrene' && Object.hasOwn(raw, 'brightEyes'))
    throw renderError('UNSUPPORTED_OPTION', 'Only cyrene supports --bright-eyes. Omit it for companions.', omitOption('brightEyes'));
  for (const id of eyeIds) {
    if (!validEyeEffectValue(options[id])) {
      const option = flagFor(id);
      const details = options.character === 'cyrene' && COMPANION_EYE_EFFECTS.includes(id)
        ? omitOption(id) : { option, suggestion: `${option} ${eyeEffectCorrection(options[id])}` };
      throw renderError('INVALID_ARGS', `${id} must be auto or a finite number in 0..1.`, details);
    }
    options[id] = normalizeEyeEffectRequest(id, options[id]);
  }
  if (conflictingEyeEffects(options.darkEyes, options.brightEyes))
    throw renderError('INCOMPATIBLE_OPTIONS', 'Dark and bright irises are mutually exclusive. Use --dark-eyes 0 for bright irises.',
      { option: '--dark-eyes', allowedValues: ['auto', 0], conflictingOptions: ['--dark-eyes', '--bright-eyes'], suggestion: '--dark-eyes 0' });
  if (conflictingEyeEffects(options.stars, options.hearts)) {
    const conflictingOptions = ['--stars', '--hearts'];
    const details = { option: '--hearts', conflictingOptions };
    if (options.character === 'cyrene')
      throw renderError('INCOMPATIBLE_OPTIONS', 'Stars and hearts both require a companion character. Omit both options for cyrene.',
        { ...details, removeOptions: conflictingOptions, suggestion: 'omit --stars --hearts' });
    throw renderError('INCOMPATIBLE_OPTIONS', 'Stars and hearts share the same eye geometry. Choose one effect.',
      { ...details, suggestion: '--hearts 0' });
  }
  expressionTokens(options.expression);
  options.head = resolveHeadAttitude(options.head).value;
  if (typeof options.posture !== 'string' || !/^[a-z][a-z0-9_-]*$/u.test(options.posture))
    throw renderError('INVALID_ARGS', `posture must be an ID from list --character ${options.character}.`,
      { option: '--posture', suggestion: '--posture idle' });
  for (const key of RUNTIME_KEYS) {
    const value = options[key];
    if (Object.hasOwn(options, key) && (typeof value !== 'string' || !value.trim() || value.includes('\0')
      || /^[a-z][a-z0-9+.-]*:\/\//iu.test(value)))
      throw renderError('INVALID_ARGS', `${key} must be a non-empty local path.`);
  }
  if (options.output !== undefined && !/\.png$/iu.test(options.output))
    throw renderError('INVALID_ARGS', 'output must end in .png.');
  if (options.character !== 'cyrene' && Object.hasOwn(raw, 'earBlush'))
    throw renderError('UNSUPPORTED_OPTION', 'earBlush is exclusive to cyrene; omit it for companions.', omitOption('earBlush'));
  if (options.character !== 'cyrene' && options.tearTrail !== 'off')
    throw renderError('UNSUPPORTED_OPTION', 'Static cheek tear trails require cyrene.',
      { option: '--tear-trail', allowedValues: ['off'], suggestion: '--tear-trail off' });
  if (options.character === 'cyrene') {
    for (const id of COMPANION_EYE_EFFECTS) {
      if (Object.hasOwn(raw, id)) throw renderError('UNSUPPORTED_OPTION', `${id} requires a companion character.`, omitOption(id));
    }
  }
  return options;
}

/** No assets or browser needed for the top-level roster. */
export function renderCatalog() {
  return {
    characters: CHARACTER_IDS.map(id => ({ id, ...CHARACTER_CATALOG[/** @type {keyof typeof CHARACTER_CATALOG} */ (id)] })),
    styles: CHARACTER_STYLE_PRESETS.map(({ id, name, description }) => ({ id, name, description })),
    views: [...CHARACTER_VIEWS], gazeModes: [...GAZE_MODES], headModes: [...HEAD_ATTITUDE_MODES],
    headAttitudes: HEAD_ATTITUDE_OPTIONS.map(({ id, label, axis }) => ({ id, label, axis })),
    expressionIntensities: [...ENUMS.intensity], defaults: { ...RENDER_DEFAULTS },
    note: 'Use list --character ID for resource-verified expressions, stable postures and capabilities.',
  };
}

/** @param {RenderHealth} state */
export function assertRenderHealthy(state) {
  if (!state?.ready || state.disposed || state.contextLost || state.error)
    throw renderError('RENDER_UNAVAILABLE', state?.error || 'Character is not ready or its WebGL context is unavailable.');
  if (state.materialFallbacks?.length) {
    const parts = state.materialFallbacks.map(({ mesh, material, slot, reason }) => `${mesh} [${slot}]: ${material} (${reason})`);
    throw renderError('RENDER_FALLBACK', `Required surface uses a base-color fallback: ${parts.join('; ')}. No screenshot was published.`);
  }
  if (state.shaderErrors?.length || state.shaderFallback || state.characterRender?.status === 'fallback'
    || state.characterStyle?.available !== true)
    throw renderError('RENDER_FALLBACK', 'Enhanced character materials are unavailable; refusing a fallback screenshot.');
}

// Front-facing, 768×1024. Scope by actor because the three akimbo shots differ.
/** @type {Record<string, [view: string, zoom: number, x: number, y: number]>} */
const companionFraming = {
  'mini-cyrene/back_hands': ['portrait', .78, .18, -.1],
  'mini-cyrene/talk_low': ['full', .9, 0, 0],
  'mini-cyrene/akimbo': ['portrait', .762, .009, -.111],
  'mini-cyrene/think': ['portrait', .79, -.035, -.124],
  'mini-cyrene/worry': ['portrait', .79, -.082, -.1],
  'mini-cyrene/chest': ['portrait', .79, -.012, -.098],
  'mini-cyrene/hold_arm': ['portrait', .79, .035, -.095],
  'mem/observe': ['full', 1, 0, .12],
  'mem/akimbo': ['full', .95, 0, .02],
  'mem/lean_in': ['full', .9, 0, 0],
  'mem/happy_lean': ['full', .9, 0, 0],
  'mem/recoil': ['full', .9, 0, 0],
  'mem/sad': ['full', .988, -.064, -.027],
  'mem/consult': ['full', 1.074, .021, .105],
  'mem/take_notes': ['full', .984, .048, .052],
};

// Shot size and PNG aspect ratio are independent. M6 checks margins per shot.
// Capture reads its camera settings exclusively from the request.
/** @param {string} character @param {string} posture */
function recommendedFraming(character, posture) {
  const shot = companionFraming[character + '/' + posture];
  if (shot) {
    const [recommendedView, recommendedZoom, x, y] = shot;
    return { recommendedView, recommendedZoom, recommendedPan: { x, y } };
  }
  if (character === 'cyrene' && posture === 'cup_ear')
    return { recommendedView: 'portrait', recommendedZoom: .8, recommendedPan: { x: -.025, y: 0 } };
  if (character === 'cyrene' && posture === 'talk')
    return { recommendedView: 'portrait', recommendedZoom: .72, recommendedPan: { x: -.12, y: -.07 } };
  if (character === 'cyrene' && posture === 'wave')
    return { recommendedView: 'portrait', recommendedZoom: .76, recommendedPan: { x: .035, y: -.04 } };
  if (character === 'cyrene' && posture === 'shy_hands')
    return { recommendedView: 'portrait', recommendedZoom: .79, recommendedPan: { x: -.04, y: -.04 } };
  if (character === 'cyrene' && posture === 'reach_out')
    return { recommendedView: 'portrait', recommendedZoom: .74, recommendedPan: { x: .14, y: -.045 } };
  if (character === 'cyrene' && posture === 'cheek_rest')
    return { recommendedView: 'portrait', recommendedZoom: .695, recommendedPan: { x: 0, y: -.092 } };
  if (character === 'cyrene' && posture === 'shush')
    return { recommendedView: 'portrait', recommendedZoom: .685, recommendedPan: { x: 0, y: -.095 } };
  if (character === 'cyrene' && posture === 'heart_chest')
    return { recommendedView: 'portrait', recommendedZoom: .733, recommendedPan: { x: .029, y: -.038 } };
  if (character === 'cyrene' && posture === 'hug_self')
    return { recommendedView: 'portrait', recommendedZoom: .64, recommendedPan: { x: -.075, y: -.088 } };
  if (character === 'cyrene' && posture === 'skirt_lift')
    return { recommendedView: 'portrait', recommendedZoom: .74, recommendedPan: { x: -.017, y: -.13 } };
}

/** @param {CatalogState} state */
export function loadedRenderCatalog(state) {
  assertRenderHealthy(state);
  /** @param {Posture} row */
  const capturable = row => row.loop || Number.isFinite(row.sampleTime);
  const eyeEffects = [...(state.capabilities.eyeEffects ?? [])];
  const intensities = state.capabilities.intensity ? [...ENUMS.intensity] : ['normal'];
  const expressions = state.expressionOptions.map(row => describeExpression(state.characterId, row, eyeEffects, intensities));
  return { character: state.characterId, label: state.label,
    expressions, shotGuides: describeShots(state.characterId, state.capabilities),
    capture: { minimumSettleSeconds: FACE_SETTLE_SECONDS, expressionSeparator: ',', headSeparator: ',',
      expressionIntensities: intensities },
    postures: state.actionOptions.filter(capturable).map(row => {
      const { headAllowed } = attentionPolicy(state.characterId, { posture: row.id, activePosture: row.id });
      return { ...row, ...recommendedFraming(state.characterId, row.id), headAllowed,
        description: describePosture(state.characterId, row, headAllowed) };
    }),
    excludedPostures: state.actionOptions.filter(row => !capturable(row)).map(row => ({ ...row, reason: 'No verified representative frame.' })),
    capabilities: { intensity: Boolean(state.capabilities.intensity), blush: Boolean(state.capabilities.blush), faceBlush: Boolean(state.capabilities.blush), earBlush: Boolean(state.capabilities.earBlush),
      forms: state.characterId !== 'cyrene' ? [] : state.capabilities.cyreneForm ? [...ENUMS.form] : ['normal'],
      gaze: Boolean(state.capabilities.attention), head: Boolean(state.capabilities.attention),
      eyeEffects, tearTrail: [...(state.capabilities.tearTrail || [])], oneShotCapture: false,
      layers: ['base', 'brow', 'eye', 'mouth', 'ears'].filter(layer => expressions.some(row => row.layer === layer)),
      intensities: [...intensities], sweat: eyeEffects.includes('sweat'), darkEyes: eyeEffects.includes('darkEyes'),
      ...(eyeEffects.includes('brightEyes') ? { brightEyes: true } : {}),
      pan: { min: RANGE.panX[0], max: RANGE.panX[1] } },
    styles: renderCatalog().styles, views: [...CHARACTER_VIEWS], gazeModes: [...GAZE_MODES],
    headModes: [...HEAD_ATTITUDE_MODES],
    headAttitudes: HEAD_ATTITUDE_OPTIONS.map(({ id, label, axis }) => ({ id, label, axis })),
  };
}

/** @param {RenderOptions} options @param {CatalogState} state @param {readonly string[]} requestedEyeEffects */
export function validateLoadedRender(options, state, requestedEyeEffects = []) {
  validateCatalogRender(options, loadedRenderCatalog(state), requestedEyeEffects);
}

/** @param {RenderOptions} options @param {ReturnType<typeof loadedRenderCatalog>} catalog @param {readonly string[]} requestedEyeEffects */
export function validateCatalogRender(options, catalog, requestedEyeEffects = []) {
  validateNumber('panX', options.panX);
  validateNumber('panY', options.panY);
  if (catalog.character !== options.character) throw renderError('CHARACTER_MISMATCH', 'Loaded character differs from the request.');
  if (options.form === 'technique' && !catalog.capabilities.forms.includes(options.form))
    throw techniqueError('UNSUPPORTED_OPTION', 'This character has no verified technique form.');
  if (options.tearTrail !== 'off' && !catalog.capabilities.tearTrail.includes(options.tearTrail))
    throw renderError('UNSUPPORTED_OPTION', 'This loaded character has no verified cheek tear trail.',
      { option: '--tear-trail', allowedValues: ['off'], suggestion: '--tear-trail off' });
  const { base } = resolveExpression(options.expression, catalog.expressions, options.intensity);
  if (options.gaze !== 'off' && catalog.expressions.find(row => row.id === base)?.suppressesGaze)
    throw renderError('INCOMPATIBLE_OPTIONS', `Expression ${base} suppresses gaze. Use --gaze off.`,
      { option: '--gaze', allowedValues: ['off'], suggestion: '--gaze off' });
  if (!catalog.capture.expressionIntensities.includes(options.intensity))
    throw renderError('UNSUPPORTED_OPTION', 'This loaded character does not support the requested expression intensity.',
      { option: '--intensity', allowedValues: catalog.capture.expressionIntensities, suggestion: '--intensity normal' });
  const head = resolveHeadAttitude(options.head).value;
  const posture = catalog.postures.find(row => row.id === options.posture);
  if (!posture)
    throw renderError('UNSUPPORTED_POSTURE', `Posture ${options.posture} has no verified capture for ${options.character}. Use list --character ${options.character}.`,
      { option: '--posture', allowedValues: catalog.postures.map(row => row.id), suggestion: '--posture idle' });
  if (options.gaze !== 'off' && !catalog.capabilities.gaze)
    throw renderError('UNSUPPORTED_OPTION', 'This loaded character has no verified gaze binding.',
      { option: '--gaze', allowedValues: ['off'], suggestion: '--gaze off' });
  if (head !== 'off' && !catalog.capabilities.head)
    throw renderError('UNSUPPORTED_OPTION', 'This loaded character has no verified head attitude binding.',
      { option: '--head', allowedValues: ['off'], suggestion: '--head off' });
  if (head !== 'off' && !posture.headAllowed)
    throw renderError('INCOMPATIBLE_OPTIONS', `Posture ${options.posture} restricts head attitude. Use --head off and only add --gaze with a compatible expression.`,
      { option: '--head', allowedValues: ['off'], suggestion: '--head off' });
  if ((options.faceBlush > 0 || options.earBlush > 0) && !catalog.capabilities.blush)
    throw renderError('UNSUPPORTED_OPTION', 'This loaded character has no verified independent blush.');
  for (const id of eyeIds) {
    if ((typeof options[id] === 'number' || requestedEyeEffects.includes(id)) && !catalog.capabilities.eyeEffects.includes(id))
      throw renderError('UNSUPPORTED_OPTION', `This loaded character has no verified ${id} binding.`, omitOption(id));
  }
}

/** @param {'UNSUPPORTED_OPTION'|'RENDER_FALLBACK'} code @param {string} message */
export function techniqueError(code, message) {
  return renderError(code, message, { option: '--form', allowedValues: ['normal'], suggestion: '--form normal' });
}

/** @param {number | undefined} a @param {number | undefined} b */
const near = (a, b) => a !== undefined && b !== undefined && Number.isFinite(a) && Math.abs(a - b) < 1e-5;
/** Check actual visible state, not only accepted setters or elapsed wall time.
 * @param {RenderOptions} options @param {CaptureState} state @param {CaptureClock} start */
export function renderStateSettled(options, state, start) {
  return renderPoseSettled(options, state, start) && state.frameCount >= start.frameCount + 3;
}

/** Validate simulated state before submitting the final GPU frames.
 * @param {RenderOptions} options @param {CaptureState} state @param {CaptureClock} start */
export function renderPoseSettled(options, state, start) {
  assertRenderHealthy(state);
  if (state.bodyElapsed < start.bodyElapsed + FACE_SETTLE_SECONDS) return false;
  if (state.characterId !== options.character || state.posture !== options.posture || state.activePosture !== options.posture
    || state.bodyTransitioning || state.actionTransitioning || state.transitioning || state.actionFaceTransitioning
    || state.prayerFaceTransitioning || state.blushTransitioning || state.autoBlink || (state.blinkWeight ?? 0) > 1e-5) return false;
  if (state.characterStyle.id !== options.style || state.view !== options.view || state.camera.projection !== options.projection
    || !near(state.camera.zoom, options.zoom) || !near(state.camera.panX, options.panX) || !near(state.camera.panY, options.panY)) return false;
  if (state.effectiveExpression !== options.expression || state.expressionIntensity !== options.intensity) return false;
  if (state.tearTrail !== options.tearTrail) return false;
  if (options.character === 'cyrene') {
    if (state.cyreneForm !== options.form || state.cyreneFormLoading || state.cyreneFormError) return false;
    if (!['idle', 'hold'].includes(state.bodyStage)) return false;
    const base = state.baseExpression ?? options.expression;
    if (!near(state.poseWeights[base], base === 'neutral' ? 1 : EXPRESSION_INTENSITIES[options.intensity])) return false;
    if (state.expressionLayers?.ears && state.earTwitch?.held !== state.expressionLayers.ears) return false;
  }
  const sampleTime = state.actionOptions.find(row => row.id === options.posture)?.sampleTime;
  if (Number.isFinite(sampleTime) && (!state.actionSample || state.bodyStage !== 'hold' || !near(state.actionSampleTime, sampleTime)))
    return false;
  if (!near(state.faceBlushWeight ?? 0, options.faceBlush) || !near(state.earBlushWeight ?? 0, options.earBlush)) return false;
  for (const id of state.capabilities.eyeEffects ?? []) {
    const effect = state.eyeEffects?.[id], request = normalizeEyeEffectRequest(id, options[id] ?? EYE_EFFECT_DEFAULTS[id]);
    if (!effect || effect.requested !== request) return false;
    let weight = request;
    if (id === 'sweat') weight = request === 'auto'
      ? autoSweatWeight(options.character, state.baseExpression) : Number(request > 0);
    if (isIrisEffect(id) && request === 'auto') weight = 0;
    if (id === 'tears' && request === 'auto') weight = options.character === 'cyrene'
      ? state.poseWeights?.hold_tears ?? 0
      : Number(state.expressionOptions.some(row => row.id === state.baseExpression && row.autoEffects?.includes('tears')));
    if (typeof weight === 'number' && !near(effect.weight, weight)) return false;
    if (id === 'tears' || isIrisEffect(id)) {
      const lids = options.character === 'cyrene' ? cyreneEyeOpenness(state) : state.eyeOpenness;
      if (!lids) return false;
      if (id === 'tears') {
        // The frozen cheek samples have already released the left-corner bead.
        const bead = options.character === 'cyrene' && options.tearTrail === 'off' ? lids.closedLeft : 0;
        if (bead === undefined || !near(effect.closedBead, effect.weight * bead)) return false;
        for (const side of /** @type {const} */ (['left', 'right', 'closedLeft', 'closedRight'])) {
          const openness = lids[side];
          if (openness === undefined || !near(effect[side], effect.weight * openness)) return false;
        }
      } else {
        for (const side of /** @type {const} */ (['left', 'right'])) {
          if (!near(effect[side], effect.weight * darkEyeOpenness(lids, side))) return false;
        }
      }
    }
  }
  if (options.gaze !== 'off' && state.attention?.gaze !== options.gaze) return false;
  if (state.attention?.headAttitudeTransitioning) return false;
  if (options.head !== 'off' && (state.attention?.headAttitude !== options.head
    || (state.attention?.headAllowed !== false && state.attention?.effectiveHeadAttitude !== options.head))) return false;
  return true;
}
