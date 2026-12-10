/** Browser-free body state machine. Native durations, explicit animation time. */
export const HAND_GESTURE_IDS = Object.freeze(['wave', 'shy_hands', 'reach_out', 'cheek_rest', 'shush', 'heart_chest', 'hug_self', 'skirt_lift']);
export const POSTURE_IDS = Object.freeze(['idle', 'pray', 'think', 'akimbo', 'talk', 'hold_arm', 'spread', 'chest', 'worry', 'cover_mouth', 'cup_ear', ...HAND_GESTURE_IDS]);
export const BODY_STAGES = Object.freeze(['idle', 'enter', 'hold', 'exit', 'once']);

function duration(value, name, allowZero = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || (allowZero ? value < 0 : value <= 0)) {
    throw new RangeError(`${name} must be a finite ${allowZero ? 'non-negative' : 'positive'} number of seconds.`);
  }
  return value;
}
const addTime = (time, dt) => Math.min(Number.MAX_VALUE, time + dt);
function loopTime(time, dt, length) {
  const a = time % length, b = dt % length;
  return a >= length - b ? a - (length - b) : a + b;
}

/** Requested and active posture are intentionally different during transitions.
 * Finish native enter/exit/one-shot clips, then follow the latest request. Held
 * poses never add to each other. Idle time is continuous throughout. Repeated
 * requests are idempotent, including a one-shot which has already started.
 * Renderers blend from an actual displayed snapshot on each transitionId.
 */
export class PostureController {
  constructor({ enterDuration, holdDuration, exitDuration, postures, blendDuration = 0.20 } = {}) {
    const definitions = postures ?? { pray: { enterDuration, holdDuration, exitDuration } };
    this.postures = Object.create(null);
    for (const [id, value] of Object.entries(definitions)) {
      if (id === 'idle' || !POSTURE_IDS.includes(id) || !value || typeof value !== 'object') throw new RangeError('Unknown body posture definition.');
      this.postures[id] = Object.freeze(value.onceDuration !== undefined
        ? { once: duration(value.onceDuration, `${id}.onceDuration`), sampleTime: value.sampleTime }
        : { enter: duration(value.enterDuration, `${id}.enterDuration`),
          hold: duration(value.holdDuration, `${id}.holdDuration`), exit: duration(value.exitDuration, `${id}.exitDuration`) });
    }
    if (!Object.keys(this.postures).length) throw new RangeError('At least one body posture is required.');
    Object.freeze(this.postures);
    this.durations = this.postures.pray; // Previous single-posture API, read-only.
    this.blendDuration = duration(blendDuration, 'blendDuration', true);
    this.resetForCapture();
  }

  resetForCapture() {
    this.posture = 'idle';
    this.activePosture = 'idle';
    this.bodyStage = 'idle';
    this.stageTime = 0;
    this.idleTime = 0;
    this.previousStage = null;
    this.previousPosture = null;
    this.previousTime = 0;
    this.blendTime = this.blendDuration;
    this.transitionId = 0;
  }

  get actionSample() { return this.bodyStage === 'hold' && this.postures[this.activePosture].sampleTime !== undefined; }

  request(id) {
    if (typeof id !== 'string' || !POSTURE_IDS.includes(id) || (id !== 'idle' && !Object.hasOwn(this.postures, id))) return false;
    const sampled = this.actionSample;
    if (id === this.posture && !sampled) return true;
    this.posture = id;
    if (sampled || (this.bodyStage === 'idle' && id !== 'idle')) this._start(id);
    else if (this.bodyStage === 'hold' && id !== this.activePosture) this._transition('exit');
    return true;
  }
  setPosture(id) { return this.request(id); }
  setPostureSample(id) {
    const time = typeof id === 'string' ? this.postures[id]?.sampleTime : undefined;
    if (!Number.isFinite(time) || time < 0 || time > this.postures[id].once) return false;
    if (this.activePosture !== id || this.bodyStage !== 'hold') {
      this.posture = id;
      this._transition('hold', id, time);
    }
    return true;
  }

  _start(id) {
    if (id === 'idle') this._transition('idle', 'idle');
    else this._transition(this.postures[id].once !== undefined ? 'once' : 'enter', id);
  }
  _transition(stage, posture = this.activePosture, sampleTime = null) {
    // A screenshot sample takes effect even on a paused viewer. Requests to
    // play again still blend from the actual displayed pose and start at zero.
    const blend = this.blendDuration > 0 && sampleTime === null;
    this.previousStage = blend ? this.bodyStage : null;
    this.previousPosture = blend ? this.activePosture : null;
    this.previousTime = blend ? this.stageTime : 0;
    this.bodyStage = stage;
    this.activePosture = posture;
    this.stageTime = sampleTime ?? (stage === 'idle' ? this.idleTime : 0);
    this.blendTime = 0;
    this.transitionId += 1;
  }
  _sampleTime(stage, posture, time, dt) {
    if (stage === 'idle') return addTime(time, dt);
    if (stage === 'hold' && this.postures[posture].once !== undefined) return time;
    const length = this.postures[posture][stage];
    return stage === 'hold' ? loopTime(time, dt, length) : Math.min(length, addTime(time, dt));
  }
  _advance(dt) {
    this.idleTime = addTime(this.idleTime, dt);
    this.stageTime = this._sampleTime(this.bodyStage, this.activePosture, this.stageTime, dt);
    if (this.previousStage !== null) {
      this.previousTime = this._sampleTime(this.previousStage, this.previousPosture, this.previousTime, dt);
      this.blendTime = Math.min(this.blendDuration, addTime(this.blendTime, dt));
      if (this.blendTime >= this.blendDuration * (1 - 4 * Number.EPSILON)) {
        this.blendTime = this.blendDuration;
        this.previousStage = this.previousPosture = null;
        this.previousTime = 0;
      }
    }
  }
  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return this.getState();
    let remaining = dt;
    // A fixed destination reaches idle/hold after at most four finite boundaries.
    while (remaining > 0) {
      if (this.bodyStage === 'idle' || this.bodyStage === 'hold') { this._advance(remaining); break; }
      const untilBoundary = this.postures[this.activePosture][this.bodyStage] - this.stageTime;
      const step = Math.min(remaining, untilBoundary);
      this._advance(step);
      remaining -= step;
      if (step >= untilBoundary) {
        if (this.bodyStage === 'enter') this._transition(this.posture === this.activePosture ? 'hold' : 'exit');
        else {
          if (this.bodyStage === 'once' && this.posture === this.activePosture) this.posture = 'idle';
          this._start(this.posture);
        }
      }
    }
    return this.getState();
  }
  getState() {
    const blendProgress = this.previousStage === null || this.blendDuration === 0 ? 1 : Math.min(1, this.blendTime / this.blendDuration);
    return {
      posture: this.posture, activePosture: this.activePosture,
      actionSample: this.actionSample, actionSampleTime: this.actionSample ? this.stageTime : null,
      bodyStage: this.bodyStage, stageTime: this.stageTime,
      bodyTransitioning: this.bodyStage === 'enter' || this.bodyStage === 'exit' || blendProgress < 1,
      previousStage: this.previousStage, previousPosture: this.previousPosture, previousTime: this.previousTime,
      blendProgress, blendDuration: this.blendDuration, transitionId: this.transitionId, idleTime: this.idleTime,
    };
  }
}
