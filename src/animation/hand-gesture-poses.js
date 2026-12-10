import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { verifiedAdultAnimationLibrary } from './animation-library.js';
import { recipe as wave } from './hand-poses/wave.js';
import { recipe as shyHands } from './hand-poses/shy_hands.js';
import { recipe as reachOut } from './hand-poses/reach_out.js';
import { recipe as cheekRest } from './hand-poses/cheek_rest.js';
import { recipe as shush } from './hand-poses/shush.js';
import { recipe as heartChest } from './hand-poses/heart_chest.js';
import { recipe as hugSelf } from './hand-poses/hug_self.js';
import { recipe as skirtLift } from './hand-poses/skirt_lift.js';

// The reviewed quaternions are parent-local. Both arm chains descend from
// the same spine. Left and right arm lengths have opposite signs on local X.
const parents = new Map([
  ['Spine1_M', 'Root_M'], ['Spine2_M', 'Spine1_M'], ['Chest_M', 'Spine2_M'],
  ['Neck_M', 'Chest_M'], ['Head_M', 'Neck_M'],
  ['Skirt_JNT', 'Root_M'],
  ['Ribbon_JNT', 'Skirt_JNT'], ['RibbonShortL_a_00_JNT', 'Ribbon_JNT'], ['RibbonShortR_a_00_JNT', 'Ribbon_JNT'],
  ['SkirtR_a_00_JNT', 'SkirtR_00_JNT'], ['SkirtFR_a_00_JNT', 'SkirtFR_00_JNT'],
  ['SkirtR_a_01_JNT', 'SkirtR_a_00_JNT'], ['SkirtFR_a_01_JNT', 'SkirtFR_a_00_JNT'],
  ['SkirtFR_b_00_JNT', 'SkirtFR_a_00_JNT'],
]);
for (const [panel, count] of Object.entries({ F: 2, FL: 4, FR: 3, L: 5, R: 5, B: 5, BL: 9, BR: 9 })) {
  let parent = 'Skirt_JNT';
  for (let i = 0; i < count; i++) {
    const name = `Skirt${panel}_0${i}_JNT`;
    parents.set(name, parent);
    parent = name;
  }
}
// The baked cloth depends on the original skirt skin even where there is no
// authored rotation track. Reject an incomplete dress before enabling the lift.
const dressBindings = [...parents.keys()].filter(name => name.endsWith('_JNT'));
const armLengths = new Map();
for (const side of ['L', 'R']) {
  parents.set(`ChestRibbonF${side}_01_JNT`, 'Shoulder_' + side);
  parents.set(`ShoulderAssF${side}_00_JNT`, 'Shoulder_' + side);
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
const recipes = [wave, shyHands, reachOut, cheekRest, shush, heartChest, hugSelf, skirtLift];

function sampledLiftClips() {
  const { fps, holdFrame, lastFrame, bones } = skirtLift;
  const clips = {};
  for (const [stage, first, last] of [['enter', 0, holdFrame], ['hold', holdFrame, holdFrame], ['exit', holdFrame, lastFrame]]) {
    const times = Float32Array.from({ length: last - first + 1 }, (_, i) => i / fps);
    const tracks = Object.entries(bones).map(([name, values]) =>
      new QuaternionKeyframeTrack(name + '.quaternion', times, values.slice(4 * first, 4 * (last + 1))));
    clips[stage] = new AnimationClip(`web_skirt_lift_${stage}`, skirtLift[stage], tracks);
  }
  return clips;
}

function buildRecipe(recipe, bones, bound, faceNames, idleRotations) {
  const names = new Set(recipe === skirtLift ? dressBindings : []);
  for (const target of Object.keys(recipe.bones)) {
    for (let name = target; name; name = parents.get(name)) names.add(name);
  }
  for (const name of names) {
    const bone = bones.get(name), parent = parents.get(name);
    if (!bone?.isBone || !bound.has(bone) || faceNames.has(name) || (parent && bone.parent !== bones.get(parent))) return null;
    const length = armLengths.get(name);
    if (length !== undefined && !(bone.position.distanceTo(new Vector3(length, 0, 0)) <= .0005)) return null;
    if (recipe === skirtLift) {
      const idle = idleRotations.get(bone)?.evaluate(0);
      if (idle?.length !== 4 || !idle.every(Number.isFinite) || Math.abs(Math.hypot(...idle) - 1) >= .001) return null;
    }
  }
  if (recipe === skirtLift) return sampledLiftClips();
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
