/** Independent manual appearance controls. Prayer gates only the output, never stored requests. */
export const BLUSH_REGIONS = Object.freeze(['face', 'ears']);
export const BLUSH_TRANSITION_SECONDS = .25;
const smoothstep = x => x * x * (3 - 2 * x);
const unit = x => Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0;

function dataObject(value, fields, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError(`${label}必须是普通 JSON 对象。`);
  const result = {};
  const keys = Reflect.ownKeys(value);
  if (!keys.length || keys.some(key => !fields.includes(key))) throw new TypeError(`${label}包含空配置或未知字段。`);
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!Object.hasOwn(descriptor, 'value')) throw new TypeError(`${label}不接受 getter/setter。`);
    result[key] = descriptor.value;
  }
  return result;
}

/** Validate/copy the WHOLE patch before changing either region. Only manual requests are supported. */
export function parseBlushPatch(raw) {
  const value = dataObject(raw, BLUSH_REGIONS, 'blush');
  const result = {};
  for (const region of Object.keys(value)) {
    const control = dataObject(value[region], ['mode', 'value'], `blush.${region}`);
    if (control.mode !== 'manual') throw new RangeError(`blush.${region}.mode 仅支持 manual。`);
    if (typeof control.value !== 'number' || !Number.isFinite(control.value) || control.value < 0 || control.value > 1)
      throw new RangeError(`blush.${region}.value 必须是0–1的有限数字。`);
    result[region] = { mode: 'manual', value: control.value };
  }
  return result;
}

export class BlushController {
  constructor({ duration = BLUSH_TRANSITION_SECONDS } = {}) {
    if (!Number.isFinite(duration) || duration <= 0) throw new RangeError('Blush transition requires a positive finite duration.');
    this.duration = duration;
    this.resetForCapture();
  }

  resetForCapture() {
    this.channels = Object.fromEntries(BLUSH_REGIONS.map(region => [region,
      { value: 0, contribution: 0, transition: null }]));
  }

  set(raw) {
    let patch;
    try { patch = parseBlushPatch(raw); } catch { return false; }
    for (const [region, control] of Object.entries(patch)) {
      const channel = this.channels[region];
      if (channel.value === control.value) continue;
      channel.value = control.value;
      // Retarget the ungated contribution so prayer cannot change the stored fade.
      channel.transition = { time: 0, from: channel.contribution, to: control.value };
    }
    return true;
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    for (const channel of Object.values(this.channels)) {
      const t = channel.transition;
      if (!t) continue;
      t.time = Math.min(this.duration, t.time + dt);
      const w = smoothstep(t.time / this.duration);
      channel.contribution = t.from + (t.to - t.from) * w;
      if (t.time === this.duration) {
        channel.contribution = t.to; channel.transition = null;
      }
    }
  }

  compose(faceState) {
    const prayerGate = 1 - unit(faceState.prayerFaceWeight);
    const controls = {};
    for (const region of BLUSH_REGIONS) {
      const c = this.channels[region];
      controls[region] = { mode: 'manual', value: c.value, effective: c.contribution * prayerGate,
        target: c.value * prayerGate, transitioning: c.transition !== null };
    }
    return { ...faceState, blush: controls, blushWeight: controls.face.effective,
      faceBlushWeight: controls.face.effective, earBlushWeight: controls.ears.effective,
      blushSuppressed: prayerGate < 1, blushSuppressionWeight: 1 - prayerGate,
      blushTransitioning: Object.values(controls).some(c => c.transitioning) };
  }
}
