/** Web-only runtime calibration of the doubt pose, not a recovered game recipe. */
export const DOUBT_EYE_TUNING = Object.freeze({
  kind: 'web-runtime-only',
  reference: 'neutral',
  retainedDelta: Object.freeze({ L: 1.25, R: 0.25 }),
  browDelta: Object.freeze({ L: 1.10, M: 1.40, R: 2.70 }),
  mouthBlend: Object.freeze({ sourcePose: 'trouble', weight: 0.70 }),
});

// Exact side-eye region; never broaden this to an `eye*` prefix, which would
// also catch eyebrows, or to shared ancestors (joint_face / nosemid_M).
const eyeStems = [
  'eyeEnd_01', 'eyeEnd', 'eye_All', 'eye', 'eyeconner_inn', 'eyeconner_out',
  'eyedn_M', 'eyedn_inn', 'eyedn_out', 'eyeup_M', 'eyeup_inn', 'eyeup_out',
  'orbit', 'socketUpper',
];
const sideEyes = new Map(eyeStems.flatMap(stem => ['L', 'R'].map(side => [`${stem}_${side}`, side])));

// Exact 13-bone brow mask; restores the exposed right-side furrow attenuated in v08 export.
const browStems = ['brow_Inn', 'brow_Mid', 'brow_Out', 'eyebrow_Inn', 'eyebrow_Mid', 'eyebrow_Out'];
const browRegions = new Map([
  ['brow_M', 'M'],
  ...browStems.flatMap(stem => [['L', `${stem}_L`], ['R', `${stem}_R`]].map(([side, name]) => [name, side])),
]);

// Exact 22-bone mouth mask; replaces the default neutral smile with a questioning curve.
export const DOUBT_MOUTH_BONES = Object.freeze([
  'DownTeeth', 'JawdnEnd_M', 'UpTeeth',
  'lipConner_L', 'lipConner_R',
  'lipLower_00_L', 'lipLower_00_R', 'lipLower_01_L', 'lipLower_01_R', 'lipLower_M',
  'lipUpper_00_L', 'lipUpper_00_R', 'lipUpper_01_L', 'lipUpper_01_R', 'lipUpper_M',
  'mouthLower_M',
  'mouthUpper_01_L', 'mouthUpper_01_R', 'mouthUpper_02_L', 'mouthUpper_02_R', 'mouthUpper_03_L', 'mouthUpper_03_R',
]);

function slerpQuaternion(a, b, t) {
  let ax = a.x, ay = a.y, az = a.z, aw = a.w;
  let bx = b.x, by = b.y, bz = b.z, bw = b.w;
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    bx = -bx; by = -by; bz = -bz; bw = -bw;
    dot = -dot;
  }
  let s0 = 1 - t, s1 = t;
  if (dot <= 1 - 1e-10) {
    const angle = Math.acos(Math.min(1, dot));
    const sin = Math.sin(angle);
    s0 = Math.sin((1 - t) * angle) / sin;
    s1 = Math.sin(t * angle) / sin;
  }
  return a.clone().set(ax * s0 + bx * s1, ay * s0 + by * s1, az * s0 + bz * s1, aw * s0 + bw * s1).normalize();
}

export function blendTRS(base, target, weight) {
  return {
    position: base.position.clone().lerp(target.position, weight),
    quaternion: slerpQuaternion(base.quaternion, target.quaternion, weight),
    scale: base.scale.clone().lerp(target.scale, weight),
  };
}

export function blendTowardPose(bone, pose, weight) {
  if (!pose || weight <= 0) return;
  if (weight >= 1) {
    bone.position.copy(pose.position); bone.quaternion.copy(pose.quaternion); bone.scale.copy(pose.scale);
  } else {
    bone.position.lerp(pose.position, weight); bone.quaternion.slerp(pose.quaternion, weight); bone.scale.lerp(pose.scale, weight);
  }
}

/**
 * Strengthen the doubt expression's exposed right brow, balanced inquisitive
 * eye narrowing, and questioning mouth while keeping intensity, transitions,
 * Wink, and native Blink on their existing layers. Exported animation tracks
 * and input Maps are never mutated.
 */
export function createDoubtRuntimePose(neutral, source, eyeNames, { faceNames = null, mouthPose = null } = {}) {
  const result = new Map(source);
  for (const [name, side] of sideEyes) {
    if (!eyeNames.has(name) || !source.has(name)) continue;
    const base = neutral.get(name), original = source.get(name);
    if (!base) throw new Error(`Doubt eye calibration is missing its neutral reference: ${name}`);
    result.set(name, blendTRS(base, original, DOUBT_EYE_TUNING.retainedDelta[side]));
  }
  if (faceNames) {
    for (const [name, region] of browRegions) {
      if (!faceNames.has(name) || !source.has(name)) continue;
      const base = neutral.get(name), original = source.get(name);
      if (!base) throw new Error(`Doubt brow calibration is missing its neutral reference: ${name}`);
      result.set(name, blendTRS(base, original, DOUBT_EYE_TUNING.browDelta[region]));
    }
    if (mouthPose) {
      const weight = DOUBT_EYE_TUNING.mouthBlend.weight;
      for (const name of DOUBT_MOUTH_BONES) {
        if (!faceNames.has(name) || !source.has(name) || !mouthPose.has(name)) continue;
        const base = neutral.get(name), target = mouthPose.get(name);
        if (!base) throw new Error(`Doubt mouth calibration is missing its neutral reference: ${name}`);
        result.set(name, blendTRS(base, target, weight));
      }
    }
  }
  return result;
}
