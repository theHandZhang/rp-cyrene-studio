import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { verifiedAdultAnimationLibrary } from '../../src/animation/animation-library.js';

const digits = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
const stages = ['enter', 'hold', 'exit'];
const unit = values => values?.length === 4 && Array.from(values).every(Number.isFinite)
  && Math.abs(Math.hypot(...values) - 1) < 1e-5;
const rotation = values => new Quaternion().fromArray(values).normalize();

// Independent Step 1 clip builder retained for the runtime track equivalence test.
// The chest may continue moving if both the neck and the arm chain follow it.
export function createStudyClips({ root, modelSha256, librarySha256, library, faceNames, idleRows }, recipe) {
  if (!verifiedAdultAnimationLibrary(modelSha256, librarySha256)
    || library?.baseModelSha256 !== modelSha256 || library.sha256 !== librarySha256)
    throw Error('The contact study requires the verified adult model and v12 library');
  if (!['cheek_rest', 'shush'].includes(recipe.id) || !stages.every(k => Number.isFinite(recipe[k]) && recipe[k] > 0))
    throw Error('Invalid contact recipe');
  const side = Object.hasOwn(recipe.bones, 'Wrist_R') ? 'R' : 'L';
  const parent = { Chest_M:'Spine2_M', Neck_M:'Chest_M', Head_M:'Neck_M' };
  for (const [name, ancestor] of Object.entries({ Scapula:'Chest_M', Shoulder:'Scapula', ShoulderPart1:'Shoulder',
    Elbow:'Shoulder', ElbowPart1:'Elbow', Wrist:'Elbow' })) {
    parent[name + '_' + side] = ancestor.endsWith('_M') ? ancestor : ancestor + '_' + side;
  }
  for (const digit of digits) for (let joint = 1; joint <= 3; joint++) {
    parent[digit + 'Finger' + joint + '_' + side] = (joint === 1 ? 'Wrist' : digit + 'Finger' + (joint - 1)) + '_' + side;
  }
  const idle = new Map(idleRows.filter(r => r.property === 'quaternion').map(r => [r.node, r.interpolant]));
  const required = Object.keys(parent).filter(k => k !== 'Chest_M');
  if (!required.every(k => Object.hasOwn(recipe.bones, k))) throw Error('Incomplete stabilized arm and head chain');
  const nodes = new Map(), skinned = new Set();
  root.traverse(n => {
    if (Object.hasOwn(parent,n.name)) nodes.set(n.name,nodes.has(n.name) ? null : n);
    if (n.isSkinnedMesh) n.skeleton.bones.forEach(b => skinned.add(b));
  });
  for (const [joint, length] of [['Elbow', .22779], ['Wrist', .190975]]) {
    if (!(nodes.get(joint + '_' + side)?.position.distanceTo(new Vector3(side === 'R' ? length : -length, 0, 0)) < .0005))
      throw Error('Contact study arm length differs from the calibrated rig');
  }
  const rows = Object.entries(recipe.bones).map(([name, target]) => {
    const node = nodes.get(name);
    if (!node?.isBone || !skinned.has(node) || node.parent?.name !== parent[name] || !idle.has(node) || faceNames.has(name))
      throw Error('Unsafe or unbound contact track: ' + name);
    const baseline = idle.get(node).evaluate(0);
    if (![baseline, target.lift, target.hold].every(unit)) throw Error('Non-unit rotation on ' + name);
    return { name, start:rotation(baseline), lift:rotation(target.lift), end:rotation(target.hold) };
  });
  return Object.fromEntries(stages.map(stage => {
    const duration = recipe[stage];
    const times = stage === 'hold' ? [0] : Array.from({length:49}, (_,i) => duration*i/48);
    const tracks = rows.map(({name,start,lift,end}) => {
      const values = times.flatMap(time => {
        if (stage === 'hold') return end.toArray();
        const u = stage === 'enter' ? time / duration : 1 - time / duration;
        const t = u * u * (3 - 2 * u);
        return start.clone().slerp(lift,t).slerp(lift.clone().slerp(end,t),t).toArray();
      });
      return new QuaternionKeyframeTrack(name + '.quaternion',times,values);
    });
    return [stage,new AnimationClip('study_' + recipe.id + '_' + stage,duration,tracks)];
  }));
}
