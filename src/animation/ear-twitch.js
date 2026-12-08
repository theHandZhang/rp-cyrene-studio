import { createHeldPoseBlend } from './held-pose-blend.js';
import { EAR_SAMPLES } from './expression-selection.js';
import { Quaternion, Vector3 } from 'three';

// Authored Web gesture on the original rig, NOT a recovered game animation.
export const EAR_TWITCH_MODEL_SHA256 = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
export const EAR_TWITCH_BONES = Object.freeze(['EarL_00_JNT', 'EarR_00_JNT']);
export const EAR_TWITCH_TUNING = Object.freeze({
  kind: 'web-additive-ear-gesture', profile: 'active-rhythmic-soft-end-v5', duration: 1.82, rightDelay: .02,
  period: .50, cycles: 3, attackDuration: .12, settleStart: 1.20, settleDuration: .60,
  liftRadians: 12.8 * Math.PI / 180, foldRadians: 1.6 * Math.PI / 180, rightGain: .96,
});
// Held droops have their own local pitch targets. Express them in the blend's
// existing pulse units so interruptions still start at the displayed rotation.
const pitchWeight = degrees => degrees * Math.PI / 180 / EAR_TWITCH_TUNING.liftRadians;
const heldPoses = {
  ear_down: { left: pitchWeight(-21), right: pitchWeight(-21) },
  ear_asymmetric: { left: .70, right: pitchWeight(-18) },
};
// Keep the small +9.6° / -6.4° beats unchanged through 1.20s. Instead of
// squeezing a full last downbeat into a 100ms fade, gradually slow its phase
// clock to rest over 600ms. No extra oscillation, stale pose or amplitude jump.
// The phase offset makes the biased sine cross native zero at both endpoints.
const WAVE_PHASE = Math.asin(.2);
function ease01(value) {
  const x = Math.max(0, Math.min(1, value));
  return Math.max(0, Math.min(1, x * x * x * (10 + x * (-15 + 6 * x))));
}
function pulse(time) {
  const { period, cycles, attackDuration, settleStart, settleDuration } = EAR_TWITCH_TUNING;
  const phaseEnd = period * cycles, end = settleStart + settleDuration;
  if (!Number.isFinite(time) || time <= 0 || time >= end) return 0;
  let phaseTime = time;
  if (time > settleStart) {
    const remaining = (end - time) / settleDuration;
    // Integral of a quintic velocity ramp: phase speed falls continuously
    // from 1 to 0, with matching acceleration at both the join and handoff.
    // settleDuration / 2 is exactly the remaining native phase distance.
    phaseTime = phaseEnd - settleDuration * remaining ** 4 * (2.5 - 3 * remaining + remaining ** 2);
  }
  const wave = Math.max(-.50, Math.min(.75, .125 + .625 * Math.sin(2 * Math.PI * phaseTime / period - WAVE_PHASE)));
  return wave * ease01(time / attackDuration);
}

/** Signed, bounded local ear angles relative to the latest native body pose. */
export function sampleEarTwitch(time) {
  if (!Number.isFinite(time) || time <= 0 || time >= EAR_TWITCH_TUNING.duration) return { left: 0, right: 0 };
  return { left: pulse(time), right: pulse(time - EAR_TWITCH_TUNING.rightDelay) * EAR_TWITCH_TUNING.rightGain };
}

/**
 * Exact two-bone additive layer. Call restore() BEFORE the body sampler so its
 * transition snapshots never capture our previous offset, then update(dt) AFTER
 * body/face sampling. Repeated zero-time redraws cannot accumulate a rotation.
 * The caller supplies dt=0 during pause/hidden/context-loss/inactive periods.
 */
export function createEarTwitch({ root, modelSha256, faceBoneNames = [] } = {}) {
  const matches = EAR_TWITCH_BONES.map(() => []);
  root?.traverse(node => {
    const i = EAR_TWITCH_BONES.indexOf(node.name);
    if (i !== -1) matches[i].push(node);
  });
  const faceNames = new Set(faceBoneNames);
  const reason = modelSha256 !== EAR_TWITCH_MODEL_SHA256 ? '未验证的昔涟模型，抖耳朵不可用'
    : matches.some((nodes, i) => nodes.length !== 1 || !nodes[0].isBone || nodes[0].parent?.name !== 'Head_M' || faceNames.has(EAR_TWITCH_BONES[i]))
      ? '左右耳骨骼或面部排除范围不匹配，抖耳朵不可用' : null;
  const rows = reason ? [] : matches.map(([bone], i) => ({ bone, sign: i === 0 ? 1 : -1, baseline: bone.quaternion.clone() }));
  const y = new Vector3(0, 1, 0), z = new Vector3(0, 0, 1), lift = new Quaternion(), fold = new Quaternion();
  let time = null, count = 0, applied = false, disposed = false;
  let held = null;
  const heldBlend = createHeldPoseBlend({ left: 0, right: 0, weight: 0 }, .30);
  function offsets() {
    const { left, right, weight } = heldBlend.value;
    if (time === null) return { left, right };
    // If live playback starts during release, fade the native pulse in under
    // the outgoing hold rather than snapping or adding two full rotations.
    const live = sampleEarTwitch(time);
    return { left: left + (1 - weight) * live.left, right: right + (1 - weight) * live.right };
  }
  function restore() {
    if (!applied) return;
    for (const row of rows) row.bone.quaternion.copy(row.baseline);
    applied = false;
  }
  return {
    get available() { return !disposed && reason === null; },
    get heldTransitioning() { return heldBlend.transitioning; },
    setHeld(id) {
      if (disposed || (id !== null && (reason || time !== null || (!Object.hasOwn(heldPoses, id) && !Object.hasOwn(EAR_SAMPLES, id))))) return false;
      if (id !== held) {
        held = id;
        const pose = heldPoses[id] ?? sampleEarTwitch(EAR_SAMPLES[id]);
        heldBlend.set({ ...pose, weight: id === null ? 0 : 1 });
      }
      return true;
    },
    trigger() {
      if (disposed || reason || held || time !== null) return false;
      time = 0; count++;
      return true;
    },
    restore,
    resetForCapture() {
      restore();
      time = held = null;
      count = 0;
      heldBlend.reset();
    },
    update(dt) {
      if (disposed || reason) return;
      restore();
      heldBlend.update(dt);
      if (time !== null && Number.isFinite(dt) && dt > 0) {
        time += dt;
        if (time >= EAR_TWITCH_TUNING.duration) time = null;
      }
      const { left, right } = offsets();
      if (left === 0 && right === 0) return; // Inactive frames are exact no-ops.
      for (const [i, row] of rows.entries()) {
        const value = i === 0 ? left : right;
        row.baseline.copy(row.bone.quaternion);
        // Original ear X points outward; mirrored local Y rotations lift or
        // lower the tips. A tiny local Z fold never translates the ear root.
        lift.setFromAxisAngle(y, row.sign * value * EAR_TWITCH_TUNING.liftRadians);
        // A deep static droop needs pitch, but a large rearward fold pushes
        // the tip through the side hair. The live pulse stays below this cap.
        fold.setFromAxisAngle(z, -Math.min(1, Math.abs(value)) * EAR_TWITCH_TUNING.foldRadians);
        if (value !== 0) row.bone.quaternion.multiply(lift).multiply(fold).normalize();
      }
      applied = true;
    },
    getState() {
      return { available: !disposed && reason === null, reason: disposed ? '已释放' : reason,
        active: time !== null, settling: time !== null && time >= EAR_TWITCH_TUNING.settleStart,
        time, count, duration: EAR_TWITCH_TUNING.duration,
        held, heldTransitioning: heldBlend.transitioning, offsets: offsets(), boneNames: [...EAR_TWITCH_BONES], kind: EAR_TWITCH_TUNING.kind, profile: EAR_TWITCH_TUNING.profile };
    },
    dispose() { restore(); disposed = true; time = null; },
  };
}
