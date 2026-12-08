/** Browser-free expression state machine. All time is explicit, in seconds. */
export const EXPRESSION_IDS = Object.freeze([
  'neutral', 'happy', 'proud', 'shy', 'angry', 'gentle', 'surprise', 'trouble', 'sad', 'closed_smile',
  'doubt', 'pout', 'calm_closed', 'aggrieved', 'awkward', 'serious', 'playful', 'sleepy',
  'expectant', 'resigned', 'disdain', 'sulky', 'hold_tears', 'stunned', 'tender', 'bite_lip',
]);
export const POSE_IDS = Object.freeze([...EXPRESSION_IDS, 'wink']);
export const DEFAULT_BLINK_PROFILE = Object.freeze([0, 0.035, 0.32, 0.89, 1, 0.86, 0.5, 0.1, 0]);
export const WINK_TIMING = Object.freeze({ attack: 0.14, hold: 0.19, release: 0.27 });
// Web timing only: keep the native blink profile, scale phase speed continuously.
export const SLEEPY_BLINK_SLOWDOWN = 2.4;

export function clamp01(value) {
  return typeof value === 'number' && !Number.isNaN(value) ? Math.max(0, Math.min(1, value)) : 0;
}
const smoothstep = (value) => { const x = clamp01(value); return x * x * (3 - 2 * x); };
export function winkWeightAt(time) {
  const { attack, hold, release } = WINK_TIMING;
  if (time < attack) return smoothstep(time / attack);
  if (time <= attack + hold) return 1;
  return 1 - smoothstep((time - attack - hold) / release);
}
const emptyWeights = () => Object.fromEntries(EXPRESSION_IDS.map((id) => [id, 0]));
const normalized = (weights) => {
  const result = emptyWeights();
  let total = 0;
  for (const id of EXPRESSION_IDS) { result[id] = clamp01(weights[id]); total += result[id]; }
  if (total <= 1e-12) result.neutral = 1;
  else for (const id of EXPRESSION_IDS) result[id] /= total;
  return result;
};

/** Accept the native manifest array, or { samples, duration } without browser dependencies. */
function readBlinkProfile(profile) {
  const input = Array.isArray(profile) ? profile : profile?.samples;
  if (!Array.isArray(input) || input.length < 2) return [...DEFAULT_BLINK_PROFILE];
  const values = input.map((sample) => clamp01(typeof sample === 'number' ? sample : sample?.weight ?? sample?.value));
  // Natural blink endpoints must not leave the eyelids closed between gestures.
  values[0] = 0;
  values[values.length - 1] = 0;
  return values;
}

export class ExpressionController {
  constructor({ transitionDuration = 0.28, blinkProfile = DEFAULT_BLINK_PROFILE, blinkDuration,
    blinkInterval = [2.8, 5.4], random = Math.random } = {}) {
    this.transitionDuration = Math.max(0.001, Number(transitionDuration) || 0.28);
    this.blinkProfile = readBlinkProfile(blinkProfile);
    this.blinkDuration = Math.max(0.06, Number(blinkDuration ?? blinkProfile?.duration) || 0.20);
    this.blinkInterval = [Math.max(0.1, Number(blinkInterval[0]) || 2.8), Math.max(0.1, Number(blinkInterval[1]) || 5.4)];
    this.random = typeof random === 'function' ? random : Math.random;
    this._reset(true);
  }

  resetForCapture() { this._reset(false); }

  _reset(autoBlink) {
    this.expression = 'neutral';
    this.intensity = 1;
    this.paused = false;
    this.suspended = false;
    this.autoBlink = autoBlink;
    this.effectiveSleepyWeight = null;
    this.baseWeights = { ...emptyWeights(), neutral: 1 };
    this.transition = null;
    this.winkTime = null;
    this.winkWeight = 0;
    this.winkCount = 0;
    this.blinkWeight = 0;
    this.blinkTime = null;
    this.nextBlink = autoBlink ? this._blinkDelay() : 0;
    this.elapsed = 0;
  }

  _blinkDelay() {
    const [a, b] = this.blinkInterval;
    return Math.min(a, b) + Math.abs(b - a) * clamp01(this.random());
  }

  _blinkTimeScale() { return 1 / (1 + (SLEEPY_BLINK_SLOWDOWN - 1) * (this.effectiveSleepyWeight ?? this.baseWeights.sleepy)); }

  // Runtime-only input from the action-face layer; null keeps the legacy clock.
  setBlinkSleepyWeight(value = null) {
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > 1)) return false;
    this.effectiveSleepyWeight = value;
    return true;
  }

  _beginTransition() {
    const target = emptyWeights();
    target.neutral = this.expression === 'neutral' ? 1 : 1 - this.intensity;
    if (this.expression !== 'neutral') target[this.expression] = this.intensity;
    this.transition = { from: { ...this.baseWeights }, target, time: 0 };
  }

  setExpression(id) {
    // Do not accept Object.prototype names, arbitrary clip paths, or aliases.
    if (!EXPRESSION_IDS.includes(id)) return false;
    if (this.expression !== id) { this.expression = id; this._beginTransition(); }
    return true;
  }

  setIntensity(value) {
    const intensity = clamp01(value);
    if (intensity !== this.intensity) { this.intensity = intensity; this._beginTransition(); }
    return intensity;
  }

  triggerWink() {
    // Retriggering an in-flight gesture neither stacks it nor restarts its attack.
    if (this.winkTime !== null) return false;
    this.winkTime = 0;
    this.winkWeight = 0;
    this.winkCount += 1;
    this.blinkTime = null;
    this.blinkWeight = 0;
    this.nextBlink = this._blinkDelay();
    return true;
  }

  setPaused(value) { this.paused = Boolean(value); }
  setSuspended(value) { this.suspended = Boolean(value); }
  setAutoBlink(value) {
    const enabled = Boolean(value);
    if (enabled !== this.autoBlink) {
      this.autoBlink = enabled;
      this.blinkTime = null;
      this.blinkWeight = 0;
      this.nextBlink = this._blinkDelay();
    }
  }

  update(dt) {
    if (this.paused || this.suspended || !Number.isFinite(dt) || dt <= 0) return this.getState();
    this.elapsed += dt;
    if (this.transition) {
      const transition = this.transition;
      transition.time += dt;
      if (transition.time >= this.transitionDuration) {
        // An exact target is important: stale Shy blush must become exactly zero.
        this.baseWeights = { ...transition.target };
        this.transition = null;
      } else {
        const amount = smoothstep(transition.time / this.transitionDuration);
        for (const id of EXPRESSION_IDS) {
          this.baseWeights[id] = transition.from[id] * (1 - amount) + transition.target[id] * amount;
        }
        this.baseWeights = normalized(this.baseWeights);
      }
    }

    if (this.winkTime !== null) {
      this.winkTime += dt;
      const { attack, hold, release } = WINK_TIMING;
      const time = this.winkTime;
      if (time < attack + hold + release) this.winkWeight = winkWeightAt(time);
      else { this.winkTime = null; this.winkWeight = 0; this.nextBlink = this._blinkDelay(); }
      this.blinkTime = null;
      this.blinkWeight = 0;
      // Even on the final Wink tick no automatic blink can start over recovery.
      return this.getState();
    }

    if (this.autoBlink) {
      const timeScale = this._blinkTimeScale();
      if (this.blinkTime !== null) {
        this.blinkTime += dt * timeScale;
      } else {
        this.nextBlink -= dt;
        if (this.nextBlink <= 0) this.blinkTime = Math.min(-this.nextBlink * timeScale, this.blinkDuration);
      }
      if (this.blinkTime !== null) {
        if (this.blinkTime >= this.blinkDuration) {
          this.blinkTime = null;
          this.blinkWeight = 0;
          this.nextBlink = this._blinkDelay();
        } else {
          const position = (this.blinkTime / this.blinkDuration) * (this.blinkProfile.length - 1);
          const index = Math.floor(position);
          const fraction = position - index;
          this.blinkWeight = this.blinkProfile[index] * (1 - fraction) + this.blinkProfile[index + 1] * fraction;
        }
      }
    } else this.blinkWeight = 0;
    return this.getState();
  }

  getState() {
    const poseWeights = {};
    for (const id of EXPRESSION_IDS) poseWeights[id] = this.baseWeights[id] * (1 - this.winkWeight);
    poseWeights.wink = this.winkWeight;
    return {
      expression: this.expression,
      poseWeights,
      baseWeights: { ...this.baseWeights },
      gesture: this.winkTime !== null ? 'wink' : null,
      winkWeight: this.winkWeight,
      winkTime: this.winkTime,
      winkCount: this.winkCount,
      // Both held closed-eye expressions suppress automatic lid overlays.
      // Wink still owns its complete peak and restores the latest requested face.
      rawBlinkWeight: this.blinkWeight,
      blinkWeight: this.blinkWeight * Math.max(0, 1 - poseWeights.closed_smile - poseWeights.calm_closed),
      // Source-R shader activation follows the EFFECTIVE face mixture, not a latched uniform.
      blushWeight: poseWeights.shy,
      paused: this.paused,
      suspended: this.suspended,
      autoBlink: this.autoBlink,
      blinkPhase: this.blinkTime === null ? null : this.blinkTime / this.blinkDuration,
      blinkTimeScale: this._blinkTimeScale(),
      blinkNativeDuration: this.blinkDuration,
      intensity: this.intensity,
      transitioning: this.transition !== null,
      elapsed: this.elapsed,
    };
  }
}
