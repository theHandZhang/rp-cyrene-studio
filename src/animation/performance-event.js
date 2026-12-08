// @ts-check
import { ADULT_OVERLAYS, expressionTokens, resolveExpression, validExpressionIntensity } from './expression-selection.js';
import { EXPRESSION_IDS } from './expression-controller.js';
import { POSTURE_IDS } from './posture-controller.js';
import { parseBlushPatch } from './blush-controller.js';
import { eyeEffectsConflictError, parseEyeEffectsPatch, validTearTrail } from './eye-effect-layer.js';

const EXPRESSION_OPTIONS = [...EXPRESSION_IDS.map(id => ({ id })), ...ADULT_OVERLAYS];
const EVENT_FIELDS = Object.freeze(['expression', 'intensity', 'gesture', 'posture', 'blush', 'eyeEffects', 'tearTrail']);
export const GESTURE_IDS = Object.freeze(['wink', 'ear_twitch']);

/** @typedef {import('./eye-effect-layer.js').EyeEffectsPatch} EyeEffectsPatch */
/** @typedef {Partial<Record<'face'|'ears', {mode: 'manual', value: number}>>} BlushPatch */
/** @typedef {'normal'|'subtle'} Intensity */
/** @typedef {'drop'|'stream'|'off'} TearTrail */
/** @typedef {{expression?: string, intensity?: Intensity, gesture?: 'wink'|'ear_twitch'|'none'|null,
 *   posture?: string, blush?: BlushPatch, eyeEffects?: EyeEffectsPatch,
 *   tearTrail?: TearTrail}} PerformanceEvent */

/** Validate the entire event before callers perform any mutations. No browser needed.
 * @param {unknown} raw @param {readonly import('./expression-selection.js').ExpressionOption[]} expressionOptions
 * @param {{expression?: string, expressionIntensity?: Intensity}} current @returns {PerformanceEvent} */
export function parsePerformanceEvent(raw, expressionOptions = EXPRESSION_OPTIONS, current = {}) {
  const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('表现事件必须是 JSON 对象。');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error('表现事件必须是普通 JSON 对象。');
  const keys = Reflect.ownKeys(value);
  if (keys.some(key => typeof key !== 'string' || !EVENT_FIELDS.includes(key))) throw new Error(`只接受 ${EVENT_FIELDS.join('、')} 字段。`);
  /** @type {Record<string, unknown>} */
  const event = {};
  for (const key of /** @type {string[]} */ (keys)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw new Error('表现事件不接受 getter/setter 字段。');
    event[key] = descriptor.value;
  }
  /** @type {Intensity|undefined} */
  let intensity;
  if (Object.hasOwn(event, 'intensity')) {
    if (!validExpressionIntensity(event.intensity))
      throw Object.assign(new Error('intensity 只接受 normal 或 subtle。'), { code: 'INVALID_ARGS' });
    intensity = event.intensity;
  }
  if (event.expression !== undefined || event.intensity !== undefined)
    resolveExpression(event.expression === undefined ? current.expression ?? 'neutral' : event.expression, expressionOptions,
      intensity ?? current.expressionIntensity ?? 'normal');
  const hasGesture = typeof event.gesture === 'string' && GESTURE_IDS.includes(event.gesture);
  if (event.gesture !== undefined && event.gesture !== null && event.gesture !== 'none' && !hasGesture) throw new Error('gesture 仅支持 wink、ear_twitch、none 或 null。');
  if (event.posture !== undefined && (typeof event.posture !== 'string' || !POSTURE_IDS.includes(event.posture))) throw new Error('posture 仅支持 ' + POSTURE_IDS.join('、') + '。');
  if (Object.hasOwn(event, 'blush')) event.blush = parseBlushPatch(event.blush);
  if (Object.hasOwn(event, 'eyeEffects')) event.eyeEffects = parseEyeEffectsPatch(event.eyeEffects);
  if (Object.hasOwn(event, 'tearTrail') && !validTearTrail(event.tearTrail))
    throw Object.assign(new TypeError('tearTrail 只接受 off、drop 或 stream。'), { code: 'INVALID_ARGS' });
  if (event.expression === undefined && event.intensity === undefined && event.posture === undefined && !hasGesture && event.blush === undefined && event.eyeEffects === undefined && event.tearTrail === undefined)
    throw new Error('请指定表情、强度、姿态、泛红、眼部特效或一次动作。');
  return /** @type {PerformanceEvent} */ (event);
}

/**
 * Runtime preflight validates the FINAL requested pair, not an intermediate setter
 * order. Prayer's fixed face still permits storing any supported daily expression.
 * No mutation occurs here; config/asset failures are caught before dispatch.
 * @param {PerformanceEvent} event
 * @param {{supportedExpressions: readonly string[], supportedPostures: readonly string[], posture: string,
 *   canSelectExpression?: (expression: string, posture: string) => boolean, intensityAvailable?: boolean,
 *   blushAvailable?: boolean, earTwitchAvailable?: boolean, eyeEffectIds?: readonly string[],
 *   eyeEffects?: Parameters<typeof eyeEffectsConflictError>[1], tearTrailAvailable?: boolean}} capabilities
 */
export function validatePerformanceRequest(event, { supportedExpressions, supportedPostures, posture, canSelectExpression, intensityAvailable = false, blushAvailable = true, earTwitchAvailable = false, eyeEffectIds = [], eyeEffects, tearTrailAvailable = false }) {
  if (event.intensity !== undefined && !intensityAvailable)
    throw Object.assign(new Error('当前资源不支持设置表情强度。'), { code: 'UNSUPPORTED_OPTION' });
  if (event.expression !== undefined && !expressionTokens(event.expression).every(id => supportedExpressions.includes(id))) throw new Error('当前资源尚未提供该表情：' + event.expression);
  const target = event.posture ?? posture;
  if (!supportedPostures.includes(target))
    throw Object.assign(new Error('当前资源不支持该身体姿态：' + target), { code: 'UNSUPPORTED_POSTURE' });
  if (event.expression !== undefined && canSelectExpression && !canSelectExpression(event.expression, target)) throw new Error(`动作 ${target} 的允许集合不包含表情 ${event.expression}；请求未应用。`);
  if (event.blush && !blushAvailable) throw new Error('当前材质无法使用独立泛红控制；请求未应用。');
  if (event.eyeEffects && Object.keys(event.eyeEffects).some(id => !eyeEffectIds.includes(id)))
    throw Object.assign(new Error('当前资源不支持请求的眼部特效。'), { code: 'UNSUPPORTED_OPTION' });
  const conflict = event.eyeEffects && eyeEffectsConflictError(event.eyeEffects, eyeEffects);
  if (conflict) throw conflict;
  if (event.tearTrail && event.tearTrail !== 'off' && !tearTrailAvailable)
    throw Object.assign(new Error('当前资源不支持脸颊泪痕定格。'), { code: 'UNSUPPORTED_OPTION' });
  if (event.gesture === 'ear_twitch' && !earTwitchAvailable) throw new Error('当前资源无法使用抖耳朵；请求未应用。');
  return event;
}

/**
 * Legacy avatar-engine event dispatcher. Pass validateEvent for
 * capability/combination checks BEFORE handlers.
 * Arbitrary handler exceptions are not rolled back.
 * @param {unknown} raw
 * @param {{setExpression?: (value: string) => void, setExpressionIntensity?: (value: Intensity) => void,
 *   setPosture?: (value: string) => void, setBlush?: (value: BlushPatch) => void,
 *   setEyeEffects?: (value: EyeEffectsPatch) => void,
 *   setTearTrail?: (value: TearTrail) => void, triggerWink?: () => void, triggerEarTwitch?: () => void,
 *   validateEvent?: (event: PerformanceEvent) => unknown}} handlers
 */
export function dispatchPerformanceEvent(raw, { setExpression, setExpressionIntensity, setPosture, triggerWink, triggerEarTwitch, setBlush, setEyeEffects, setTearTrail, validateEvent }) {
  const event = parsePerformanceEvent(raw);
  if (event.expression !== undefined && typeof setExpression !== 'function') throw new TypeError('缺少 setExpression 处理器。');
  if (event.intensity !== undefined && typeof setExpressionIntensity !== 'function') throw new TypeError('缺少 setExpressionIntensity 处理器。');
  if (event.posture !== undefined && typeof setPosture !== 'function') throw new TypeError('缺少 setPosture 处理器。');
  if (event.gesture === 'wink' && typeof triggerWink !== 'function') throw new TypeError('缺少 triggerWink 处理器。');
  if (event.gesture === 'ear_twitch' && typeof triggerEarTwitch !== 'function') throw new TypeError('缺少 triggerEarTwitch 处理器。');
  if (event.blush !== undefined && typeof setBlush !== 'function') throw new TypeError('缺少 setBlush 处理器。');
  if (event.eyeEffects !== undefined && typeof setEyeEffects !== 'function') throw new TypeError('缺少 setEyeEffects 处理器。');
  if (event.tearTrail !== undefined && typeof setTearTrail !== 'function') throw new TypeError('缺少 setTearTrail 处理器。');
  if (validateEvent !== undefined) {
    if (typeof validateEvent !== 'function') throw new TypeError('validateEvent 必须是函数。');
    if (validateEvent(event) === false) throw new Error('表现事件不兼容；请求未应用。');
  }
  // Leave subtle before selecting an occupied face, or leave the occupied
  // face first when entering subtle. Runtime actors commit the pair together.
  if (event.intensity === 'normal') setExpressionIntensity?.('normal');
  if (event.expression !== undefined) setExpression?.(event.expression);
  if (event.intensity === 'subtle') setExpressionIntensity?.('subtle');
  if (event.posture !== undefined) setPosture?.(event.posture);
  if (event.blush !== undefined) setBlush?.(event.blush);
  if (event.eyeEffects !== undefined) setEyeEffects?.(event.eyeEffects);
  if (event.tearTrail !== undefined) setTearTrail?.(event.tearTrail);
  if (event.gesture === 'wink') triggerWink?.();
  if (event.gesture === 'ear_twitch') triggerEarTwitch?.();
  return event;
}
