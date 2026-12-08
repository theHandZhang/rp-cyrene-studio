import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { verifiedAdultAnimationLibrary } from './animation-library.js';
import { recipe as wave } from './hand-poses/wave.js';
import { recipe as shyHands } from './hand-poses/shy_hands.js';
import { recipe as reachOut } from './hand-poses/reach_out.js';
import { recipe as cheekRest } from './hand-poses/cheek_rest.js';
import { recipe as shush } from './hand-poses/shush.js';
import { recipe as heartChest } from './hand-poses/heart_chest.js';
import { recipe as hugSelf } from './hand-poses/hug_self.js';

// The reviewed quaternions are parent-local. Both arm chains descend from
// the same spine. Left and right arm lengths have opposite signs on local X.
const parents = new Map([
  ['Spine1_M', 'Root_M'], ['Spine2_M', 'Spine1_M'], ['Chest_M', 'Spine2_M'],
  ['Neck_M', 'Chest_M'], ['Head_M', 'Neck_M'],
  ['Skirt_JNT', 'Root_M'],
  ['SkirtR_00_JNT', 'Skirt_JNT'], ['SkirtR_01_JNT', 'SkirtR_00_JNT'],
  ['SkirtFR_00_JNT', 'Skirt_JNT'], ['SkirtFR_01_JNT', 'SkirtFR_00_JNT'],
  ['SkirtR_a_00_JNT', 'SkirtR_00_JNT'], ['SkirtFR_a_00_JNT', 'SkirtFR_00_JNT'],
  ['SkirtBR_00_JNT', 'Skirt_JNT'],
  ['SkirtR_a_01_JNT', 'SkirtR_a_00_JNT'], ['SkirtFR_a_01_JNT', 'SkirtFR_a_00_JNT'],
  ['SkirtR_02_JNT', 'SkirtR_01_JNT'], ['SkirtFR_02_JNT', 'SkirtFR_01_JNT'],
]);
const armLengths = new Map();
for (const side of ['L', 'R']) {
  const sign = side === 'L' ? -1 : 1;
  for (const [bone, parent, length] of [
    ['Scapula', 'Chest_M'], ['Shoulder', 'Scapula', .08573], ['Elbow', 'Shoulder', .22779],
    ['Wrist', 'Elbow', .190975], ['ShoulderPart1', 'Shoulder', .113895], ['ElbowPart1', 'Elbow', .095488],
  ]) {
    const name = bone + '_' + side;
    parents.set(name, parent === 'Chest_M' ? parent : parent + '_' + side);
    if (length) armLengths.set(name, sign * length);
  }
  for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
    for (let joint = 1; joint <= 3; joint++) {
      parents.set(`${digit}Finger${joint}_${side}`, joint === 1 ? 'Wrist_' + side : `${digit}Finger${joint - 1}_${side}`);
    }
  }
}
const recipes = [wave, shyHands, reachOut, cheekRest, shush, heartChest, hugSelf];

function buildRecipe(recipe, bones, bound, faceNames, idleRotations) {
  const names = new Set();
  for (const target of Object.keys(recipe.bones)) {
    for (let name = target; name; name = parents.get(name)) names.add(name);
  }
  for (const name of names) {
    const bone = bones.get(name), parent = parents.get(name);
    if (!bone?.isBone || !bound.has(bone) || faceNames.has(name) || (parent && bone.parent !== bones.get(parent))) return null;
    const length = armLengths.get(name);
    if (length !== undefined && !(bone.position.distanceTo(new Vector3(length, 0, 0)) <= .0005)) return null;
  }
  const rows = [];
  for (const [name, pose] of Object.entries(recipe.bones)) {
    const track = idleRotations.get(bones.get(name));
    if (!track) return null;
    const sample = track.evaluate(0);
    if (sample.length !== 4 || !sample.every(Number.isFinite) || Math.abs(Math.hypot(...sample) - 1) >= .001) return null;
    const lift = new Quaternion().fromArray(pose.lift).normalize();
    rows.push({ name, idle: new Quaternion().fromArray(sample).normalize(), lift,
      release: pose.release ? new Quaternion().fromArray(pose.release).normalize() : lift,
      approach: pose.approach ? new Quaternion().fromArray(pose.approach).normalize() : null,
      hold: new Quaternion().fromArray(pose.hold).normalize() });
  }
  const beat = recipe.waveBeat;
  const axis = beat ? new Vector3(...beat.axis).normalize() : null;
  const clips = {};
  for (const stage of ['enter', 'hold', 'exit']) {
    const duration = recipe[stage];
    const times = stage === 'hold' ? [0] : Array.from({ length: 49 }, (_, i) => duration * i / 48);
    const tracks = rows.map(({ name, idle, lift, release, approach, hold }) => {
      const control = stage === 'exit' ? release : lift;
      const values = times.flatMap(time => {
        if (stage === 'hold') return hold.toArray();
        const u = stage === 'enter' ? time / duration : 1 - time / duration;
        const t = u * u * (3 - 2 * u);
        // The clasp has a second control near contact so the upper fingers
        // can approach the supporting hand from the same side throughout.
        const middle = control.clone().slerp(approach ?? hold, t);
        const rotation = idle.clone().slerp(control, t).slerp(middle, t);
        if (approach) rotation.slerp(middle.slerp(approach.clone().slerp(hold, t), t), t);
        if (beat?.bone === name && stage === 'enter' && u > .55 && u < 1) {
          const envelope = Math.sin(Math.PI * (u - .55) / .45) ** 2;
          rotation.multiply(new Quaternion().setFromAxisAngle(axis, beat.degrees * Math.PI / 180 * envelope));
        }
        return rotation.toArray();
      });
      return new QuaternionKeyframeTrack(name + '.quaternion', times, values);
    });
    clips[stage] = new AnimationClip(`web_${recipe.id}_${stage}`, duration, tracks);
  }
  return clips;
}

/** Validate each recipe and its ancestors independently on the loaded rig. */
export function createHandGestureClips({ root, modelSha256, librarySha256, library, faceNames, idleRows }) {
  if (!verifiedAdultAnimationLibrary(modelSha256, librarySha256) || library?.baseModelSha256 !== modelSha256
    || library.sha256 !== librarySha256) return {};
  const bones = new Map(), bound = new Set();
  root.traverse(node => {
    if (parents.has(node.name) || node.name === 'Root_M') bones.set(node.name, bones.has(node.name) ? null : node);
    if (node.isSkinnedMesh) for (const bone of node.skeleton?.bones ?? []) bound.add(bone);
  });
  const idleRotations = new Map(idleRows.filter(row => row.property === 'quaternion').map(row => [row.node, row.interpolant]));
  const result = {};
  for (const recipe of recipes) {
    const clips = buildRecipe(recipe, bones, bound, faceNames, idleRotations);
    if (clips) result[recipe.id] = clips;
  }
  return result;
}
