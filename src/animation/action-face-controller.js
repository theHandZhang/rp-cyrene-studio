import { EXPRESSION_IDS } from './expression-controller.js';
import { POSTURE_IDS } from './posture-controller.js';
import { PostureFaceController } from './posture-face-controller.js';

/** Web-authored suggestions, not recovered source animation constraints. */
const SUGGESTIONS = Object.freeze({
  idle: ['neutral', 'gentle', 'calm_closed', 'closed_smile', 'sleepy', 'expectant', 'resigned'],
  think: ['doubt', 'serious', 'trouble', 'calm_closed', 'resigned'],
  akimbo: ['pout', 'angry', 'proud', 'playful', 'shy', 'disdain'],
  talk: ['gentle', 'neutral', 'happy', 'serious', 'expectant'],
  hold_arm: ['serious', 'angry', 'doubt', 'aggrieved', 'calm_closed', 'disdain', 'resigned'],
  spread: ['awkward', 'doubt', 'surprise', 'trouble', 'happy', 'resigned'],
  chest: ['gentle', 'serious', 'proud', 'happy', 'expectant'],
  worry: ['aggrieved', 'trouble', 'sad', 'awkward'],
  cover_mouth: ['playful', 'shy', 'surprise', 'awkward', 'closed_smile'],
  skirt_lift: ['neutral', 'disdain'],
});
const FIELDS = Object.freeze(['defaultExpression', 'recommendedExpressions', 'allowedExpressions']);
export const ACTION_FACE_TRANSITION_DURATION = .20;
const clamp = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const smoothstep = x => x * x * (3 - 2 * x);
const emptyWeights = () => Object.fromEntries(EXPRESSION_IDS.map(id => [id, 0]));
const copyPolicy = value => ({ defaultExpression: value.defaultExpression,
  recommendedExpressions: [...value.recommendedExpressions], allowedExpressions: [...value.allowedExpressions] });
const freezePolicy = value => Object.freeze({ defaultExpression: value.defaultExpression,
  recommendedExpressions: Object.freeze([...value.recommendedExpressions]), allowedExpressions: Object.freeze([...value.allowedExpressions]) });

/** Read JSON-like data without invoking object or array accessors. */
function dataObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const result = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !FIELDS.includes(key)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return null;
    result[key] = descriptor.value;
  }
  return Object.keys(result).length ? result : null;
}
function idArray(value, available, allowEmpty = false) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
  if (value.length > available.length || (!allowEmpty && !value.length) || Reflect.ownKeys(value).length !== value.length + 1) return null;
  const result = [];
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) return null;
    const id = descriptor.value;
    if (typeof id !== 'string' || !available.includes(id) || result.includes(id)) return null;
    result.push(id);
  }
  return result;
}
function normalize(weights, supported) {
  const result = emptyWeights();
  let total = 0;
  for (const id of supported) { result[id] = clamp(weights?.[id]); total += result[id]; }
  if (total <= 1e-12) result.neutral = 1;
  else if (total !== 1) for (const id of supported) result[id] /= total;
  return result;
}
function baseWeights(base, supported) {
  if (base.baseWeights) return normalize(base.baseWeights, supported);
  // ExpressionController publishes baseWeights even at the full Wink peak. This
  // fallback also accepts small, browser-free test fixtures without that field.
  const sum = supported.reduce((total, id) => total + clamp(base.poseWeights?.[id]), 0);
  if (sum > 1e-12) return normalize(base.poseWeights, supported);
  return targetWeights(supported.includes(base.expression) ? base.expression : 'neutral', base.intensity ?? 1);
}
function targetWeights(id, intensity) {
  const weights = emptyWeights(), amount = clamp(intensity);
  weights.neutral = id === 'neutral' ? 1 : 1 - amount;
  if (id !== 'neutral') weights[id] = amount;
  return weights;
}

/**
 * Ordinary action policies choose an effective sustained face without changing
 * the user's latest requested expression or intensity. Selection is checked
 * against the requested destination; rendering follows the ACTUAL body owner.
 * A policy transition snapshots displayed face weights, never a body pose.
 *
 * Prayer remains the original, outermost dedicated-pose override. Its public
 * policy is read-only; all loaded ordinary expressions may still be stored
 * underneath it. Closed-eye ordinary faces only suppress Blink, not Wink.
 */
export class ActionFaceController {
  constructor({ supportedExpressions = EXPRESSION_IDS, supportedPostures = POSTURE_IDS, prayer = null } = {}) {
    const expressions = idArray(supportedExpressions, EXPRESSION_IDS);
    const postures = idArray(supportedPostures, POSTURE_IDS);
    if (!expressions?.includes('neutral')) throw new RangeError('Loaded expressions must be unique supported IDs including neutral.');
    if (!postures?.includes('idle')) throw new RangeError('Loaded postures must be unique supported IDs including idle.');
    if (prayer && !postures.includes('pray')) throw new RangeError('A prayer face requires a loaded prayer posture.');
    this.supportedExpressions = Object.freeze(expressions);
    this.supportedPostures = Object.freeze(postures);
    this._defaults = Object.create(null);
    this._policies = Object.create(null);
    for (const posture of postures) {
      const recommended = (SUGGESTIONS[posture] ?? []).filter(id => expressions.includes(id));
      const policy = posture === 'pray'
        ? { defaultExpression: 'pray_closed', recommendedExpressions: ['pray_closed'], allowedExpressions: ['pray_closed'] }
        : { defaultExpression: recommended[0] ?? 'neutral', recommendedExpressions: recommended.length ? recommended : ['neutral'], allowedExpressions: expressions };
      this._defaults[posture] = this._policies[posture] = freezePolicy(policy);
    }
    this._prayer = prayer ? new PostureFaceController({ poseId: prayer.pose ?? 'pray_closed',
      fadeIn: prayer.fadeIn ?? .20, fadeOut: prayer.fadeOut ?? .20 }) : null;
    this._weights = null;
    this._key = null;
    this._constrained = false;
    this._transition = null;
  }

  /** Accept a non-empty partial patch; validate the complete merged policy first. */
  setPolicy(posture, patch) {
    if (typeof posture !== 'string' || !Object.hasOwn(this._policies, posture) || posture === 'pray') return false;
    const values = dataObject(patch);
    if (!values) return false;
    const candidate = { ...copyPolicy(this._policies[posture]), ...values };
    const allowed = idArray(candidate.allowedExpressions, this.supportedExpressions);
    const recommended = idArray(candidate.recommendedExpressions, this.supportedExpressions, true);
    if (!allowed || !recommended || typeof candidate.defaultExpression !== 'string'
      || !allowed.includes(candidate.defaultExpression) || recommended.some(id => !allowed.includes(id))) return false;
    this._policies[posture] = freezePolicy({ ...candidate, recommendedExpressions: recommended, allowedExpressions: allowed });
    return true;
  }

  getPolicy(posture) {
    return typeof posture === 'string' && Object.hasOwn(this._policies, posture) ? copyPolicy(this._policies[posture]) : false;
  }
  getPolicies() { return Object.fromEntries(this.supportedPostures.map(id => [id, this.getPolicy(id)])); }
  resetPolicy(posture) {
    if (typeof posture !== 'string' || !Object.hasOwn(this._policies, posture) || posture === 'pray') return false;
    this._policies[posture] = this._defaults[posture];
    return true;
  }
  canSelectExpression(id, requestedPosture) {
    if (typeof requestedPosture !== 'string' || !Object.hasOwn(this._policies, requestedPosture) || !this.supportedExpressions.includes(id)) return false;
    return requestedPosture === 'pray' || this._policies[requestedPosture].allowedExpressions.includes(id);
  }
  isLocked(bodyState) { return this._prayer?.isLocked(bodyState) ?? false; }

  _info(base, body) {
    const requested = this.supportedPostures.includes(body?.posture) ? body.posture : 'idle';
    let owner = this.supportedPostures.includes(body?.activePosture) ? body.activePosture : null;
    if (body?.bodyStage === 'idle') owner = 'idle';
    // The old prayer-only API had no activePosture and used stage to identify it.
    if (owner === null) owner = this.supportedPostures.includes('pray') && ['enter', 'hold', 'exit'].includes(body?.bodyStage) ? 'pray' : requested;
    const policy = this._policies[owner];
    const constrained = owner !== 'pray' && !policy.allowedExpressions.includes(base.expression);
    return { owner, requested, constrained, effective: constrained ? policy.defaultExpression : base.expression };
  }

  update(dt, baseState, bodyState) {
    const info = this._info(baseState, bodyState);
    const weights = baseWeights(baseState, this.supportedExpressions);
    const target = info.constrained ? targetWeights(info.effective, baseState.intensity ?? 1) : weights;
    const key = info.constrained ? `${info.owner}:${info.effective}:${clamp(baseState.intensity ?? 1)}` : `free:${info.owner}`;
    if (key !== this._key) {
      if (info.constrained || this._constrained || this._transition) {
        this._transition = { from: { ...(this._weights ?? weights) }, time: 0 };
      }
      this._key = key;
    }
    this._constrained = info.constrained;
    const step = !baseState.paused && !baseState.suspended && Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (this._transition) {
      const transition = this._transition;
      transition.time = Math.min(ACTION_FACE_TRANSITION_DURATION, transition.time + step);
      if (transition.time >= ACTION_FACE_TRANSITION_DURATION) {
        this._weights = target;
        this._transition = null;
      } else {
        const amount = smoothstep(transition.time / ACTION_FACE_TRANSITION_DURATION);
        this._weights = Object.fromEntries(EXPRESSION_IDS.map(id => [id, transition.from[id] * (1 - amount) + target[id] * amount]));
      }
    } else this._weights = target;
    this._prayer?.update(step, bodyState);
    return this.compose(baseState, bodyState);
  }

  /** Pure read/composition: diagnostics never advance a clock or initiate a fade. */
  compose(baseState, bodyState) {
    const info = this._info(baseState, bodyState);
    const actionActive = this._constrained || this._transition !== null;
    const ordinaryWeights = actionActive && this._weights ? this._weights : baseWeights(baseState, this.supportedExpressions);
    let state = baseState;
    if (actionActive && this._weights) {
      const wink = clamp(baseState.winkWeight ?? baseState.poseWeights?.wink ?? 0);
      const poseWeights = Object.fromEntries(EXPRESSION_IDS.map(id => [id, ordinaryWeights[id] * (1 - wink)]));
      poseWeights.wink = wink;
      const sourceOpen = Math.max(0, 1 - (baseState.poseWeights?.closed_smile ?? 0) - (baseState.poseWeights?.calm_closed ?? 0));
      // rawBlinkWeight avoids losing the native blink phase when a disallowed
      // fully closed base face is replaced by an open-eyed default.
      const nativeBlink = Number.isFinite(baseState.rawBlinkWeight) ? clamp(baseState.rawBlinkWeight)
        : sourceOpen > 1e-12 ? clamp((baseState.blinkWeight ?? 0) / sourceOpen) : 0;
      const blinkWeight = baseState.gesture === 'wink' ? 0 : nativeBlink * Math.max(0, 1 - poseWeights.closed_smile - poseWeights.calm_closed);
      state = { ...baseState, poseWeights, winkWeight: wink, blinkWeight, blushWeight: poseWeights.shy };
    }
    const composed = this._prayer ? this._prayer.compose(state, bodyState) : { ...state,
      requestedExpression: baseState.expression, postureFaceLocked: false, prayerFaceWeight: 0,
      prayerFaceTransitioning: false, canWink: true };
    return {
      ...composed,
      effectiveExpression: composed.postureFaceLocked ? 'pray_closed' : info.effective,
      actionFaceConstrained: info.constrained,
      actionFaceOverrideActive: actionActive,
      actionFaceTransitioning: this._transition !== null,
      actionFacePolicyOwner: info.owner,
      actionFaceBaseWeights: { ...ordinaryWeights },
      requestedActionPolicy: this.getPolicy(info.requested),
      activeActionPolicy: this.getPolicy(info.owner),
    };
  }
}
