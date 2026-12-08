import { AnimationClip, Euler, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { verifiedAdultAnimationLibrary } from './animation-library.js';

// A Web-authored pose, NOT a recovered/source animation. Identity checks use the
// caller's hash of the loaded model bytes and the already verified/bound v12 library.
const RAD = Math.PI / 180;
const q = values => new Quaternion().fromArray(values).normalize();

// Local unit quaternions, calibrated on body_idle frame 0 (metres, +Y up, +Z
// forward). The lift control is outboard and in front of the shoulder, not a
// straight interpolation through the sleeve/hair. The hold was solved as a
// two-link arm in its pole plane (upper .2278 m, forearm .1910 m, local -X),
// with the elbow flexing about +Z and pronation split across the forearm.
// At hold the wrist sits outside and below the left ear; the fingers rise up
// and slightly back while the palm faces forward and in toward the listener.
const ARM = {
  // bone: [parent, lift control, held pose]
  Chest_M: ['Spine2_M', [-.0164401, -.0264429, -.0308333, .9990394], [-.0151420, -.0471646, -.0210287, .9985510]],
  Neck_M: ['Chest_M', [.0042249, .0045516, .1508536, .9885366], [-.0136827, -.0048192, .1532468, .9880815]],
  Head_M: ['Neck_M', [-.0231580, -.0015529, -.0972888, .9949855], [-.0461270, -.0223853, -.0857691, .9949949]],
  Scapula_L: ['Chest_M', [-.7553517, -.0685856, .6508304, .0340537], [-.7425939, -.0517566, .6675899, .0141196]],
  Shoulder_L: ['Scapula_L', [.1266337, .4255351, -.0047756, .8960251], [.6480256, .3810913, .2697987, .6016984]],
  ShoulderPart1_L: ['Shoulder_L', [-.0186206, 0, 0, .9998266], [.0224820, 0, 0, .9997472]],
  Elbow_L: ['Shoulder_L', [-.0341743, -.0569970, .8557534, .5130980], [.0213334, .0773246, .9608786, .2651003]],
  ElbowPart1_L: ['Elbow_L', [-.0100807, 0, 0, .9999492], [.0121714, 0, 0, .9999259]],
  Wrist_L: ['Elbow_L', [-.0205676, -.1831967, .0846014, .9792132], [.0241899, -.1087932, -.2792582, .9537263]],
};
// Left hand: +Y flexes into the palm, +Z spreads about the palm normal. Keep
// the three knuckles of each digit independent; outer fingers curl a little
// more than the index. The thumb's unusual bind axes need their own socket.
const DIGITS = {
  Index: { curl: [18, 22, 16], roll: -4, spread: -4 },
  Middle: { curl: [21, 27, 17], roll: -.6, spread: -.65 },
  Ring: { curl: [26, 30, 20], roll: 3.3, spread: 2.3 },
  Pinky: { curl: [29, 34, 21], roll: 6.5, spread: 5.2 },
};
const THUMB = [[-.6248813, .1613415, .0983829, .7575045], [0, Math.sin(9.5 * RAD), 0, Math.cos(9.5 * RAD)], [0, Math.sin(9.5 * RAD), 0, Math.cos(9.5 * RAD)]];
const nameOf = (digit, i) => `${digit}Finger${i}_L`;
const targetRows = Object.entries(ARM).map(([name, [parent, lift, hold]]) => ({ name, parent, lift: q(lift), hold: q(hold) }));
for (const digit of ['Thumb', ...Object.keys(DIGITS)]) {
  for (let i = 0; i < 3; i++) {
    const tuning = DIGITS[digit];
    const hold = digit === 'Thumb' ? q(THUMB[i]) : new Quaternion().setFromEuler(new Euler(
      (i ? 0 : tuning.roll) * RAD, tuning.curl[i] * RAD, (i ? 0 : tuning.spread) * RAD, 'ZXY'));
    targetRows.push({ name: nameOf(digit, i + 1), parent: i ? nameOf(digit, i) : 'Wrist_L', lift: null, hold });
  }
}
const dependencies = [...targetRows, { name: 'EarL_00_JNT', parent: 'Head_M' }]; // landmark only, never tracked
const stages = { enter: .96, hold: 2.4, exit: .84 };

/** Build sparse ordinary TRS clips without ever modifying the imported object,
 * manifest or clips. Null means just omit this optional capability. Held joints
 * use fixed calibrated locals; all other tracks (including the other arm, ear,
 * hair and clothing) remain on the live native idle beneath the posture.
 */
export function createCuppedEarClips({ root, modelSha256, library, faceNames, idleRows }) {
  if (library?.baseModelSha256 !== modelSha256 || !verifiedAdultAnimationLibrary(modelSha256, library?.sha256)) return null;
  const names = new Set(dependencies.map(row => row.name));
  const byName = new Map(), bound = new Set();
  root.traverse(node => {
    if (names.has(node.name)) byName.set(node.name, byName.has(node.name) ? null : node);
    if (node.isSkinnedMesh) for (const bone of node.skeleton.bones) bound.add(bone);
  });
  if (dependencies.some(({ name, parent }) => {
    const bone = byName.get(name);
    return !bone?.isBone || !bound.has(bone) || bone.parent?.name !== parent || faceNames.has(name);
  })) return null;
  const closeLength = (name, length) => byName.get(name).position.distanceTo(new Vector3(-length, 0, 0)) < .0005;
  if (!closeLength('Elbow_L', .2278) || !closeLength('Wrist_L', .1910)) return null;
  const baseline = new Map(idleRows.filter(row => row.property === 'quaternion').map(row => [row.node, row]));
  if (targetRows.some(({ name }) => !baseline.has(byName.get(name)))) return null;
  const rows = targetRows.map(({ name, lift, hold }) => {
    const idle = q(baseline.get(byName.get(name)).interpolant.evaluate(0));
    return { name, idle, lift: lift ?? idle.clone().slerp(hold, .65), hold };
  });
  const result = {};
  for (const [stage, duration] of Object.entries(stages)) {
    const count = stage === 'hold' ? 1 : 25;
    const times = Array.from({ length: count }, (_, i) => count === 1 ? 0 : duration * i / (count - 1));
    const tracks = rows.map(({ name, idle, lift, hold }) => {
      const values = times.flatMap(time => {
        if (stage === 'hold') return hold.toArray();
        const u = stage === 'enter' ? time / duration : 1 - time / duration;
        const t = u * u * (3 - 2 * u);
        // Spherical quadratic Bézier, eased at both ends. Round the lift control
        // instead of stopping at a waypoint or changing direction abruptly.
        return idle.clone().slerp(lift, t).slerp(lift.clone().slerp(hold, t), t).toArray();
      });
      return new QuaternionKeyframeTrack(`${name}.quaternion`, times, values);
    });
    result[stage] = new AnimationClip(`web_cup_ear_${stage}`, duration, tracks);
  }
  return result;
}
