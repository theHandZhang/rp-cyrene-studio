import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3 } from 'three';
import { verifiedAdultAnimationLibrary } from '../../src/animation/animation-library.js';

const digits = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];
const parent = new Map([['Spine1_M','Root_M'], ['Spine2_M','Spine1_M'], ['Chest_M','Spine2_M']]);
const signedLengths = new Map();
for (const side of ['L', 'R']) {
  const sign = side === 'L' ? -1 : 1;
  for (const [bone, ancestor, length] of [
    ['Scapula','Chest_M'], ['Shoulder','Scapula',.08573], ['Elbow','Shoulder',.22779],
    ['Wrist','Elbow',.190975], ['ShoulderPart1','Shoulder',.113895], ['ElbowPart1','Elbow',.095488],
  ]) {
    const name = bone + '_' + side;
    parent.set(name, ancestor === 'Chest_M' ? ancestor : ancestor + '_' + side);
    if (length) signedLengths.set(name, sign * length);
  }
  for (const digit of digits) for (let joint = 1; joint <= 3; joint++) {
    const name = digit + 'Finger' + joint + '_' + side;
    parent.set(name, joint === 1 ? 'Wrist_' + side : digit + 'Finger' + (joint-1) + '_' + side);
  }
}
const validRotation = value => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite)
  && Math.abs(Math.hypot(...value) - 1) < .001;

// Local review only. The input hash pair is calculated/verified by the adult asset loader.
// Build new clips without mutating a single bone or track of the source animation.
export function createStudyClips({ root, modelSha256, librarySha256, library, faceNames, idleRows }, recipe) {
  if (!verifiedAdultAnimationLibrary(modelSha256, librarySha256) || library?.baseModelSha256 !== modelSha256
    || library?.sha256 !== librarySha256 || !['wave','shy_hands'].includes(recipe?.id)) return null;
  if (!['enter','hold','exit'].every(stage => Number.isFinite(recipe[stage]) && recipe[stage] > 0)) return null;
  const targets = Object.entries(recipe.bones ?? {});
  if (!targets.length || targets.some(([name,row]) => !parent.has(name) || !/_[LR]$/.test(name)
    || !validRotation(row?.hold) || (row.lift !== undefined && !validRotation(row.lift))
    || (row.release !== undefined && !validRotation(row.release))
    || (row.approach !== undefined && !validRotation(row.approach)))) return null;
  const sides = new Set(targets.map(([name]) => name.slice(-1)));
  if (sides.size !== (recipe.id === 'wave' ? 1 : 2)) return null;
  const names = new Set();
  for (const [name] of targets) for (let current=name; current; current=parent.get(current)) names.add(current);
  const bones = new Map(), bound = new Set();
  root.traverse(node => {
    if (names.has(node.name)) bones.set(node.name, bones.has(node.name) ? null : node);
    if (node.isSkinnedMesh) for (const bone of node.skeleton.bones) bound.add(bone);
  });
  for (const name of names) {
    const bone=bones.get(name), ancestor=parent.get(name);
    if (!bone?.isBone || !bound.has(bone) || faceNames.has(name) || (ancestor && bone.parent !== bones.get(ancestor))) return null;
    const length=signedLengths.get(name);
    if (length !== undefined && bone.position.distanceTo(new Vector3(length,0,0)) > .0005) return null;
  }
  const rotations = new Map();
  for (const row of idleRows) if (row.property === 'quaternion') rotations.set(row.node, row.interpolant);
  const rows = [];
  for (const [name,target] of targets) {
    const track = rotations.get(bones.get(name));
    if (!track) return null;
    const values = Array.from(track.evaluate(0));
    if (!validRotation(values)) return null;
    const idle = new Quaternion().fromArray(values).normalize();
    const hold = new Quaternion().fromArray(target.hold).normalize();
    const lift = target.lift ? new Quaternion().fromArray(target.lift).normalize() : idle.clone().slerp(hold,.6);
    const release = target.release ? new Quaternion().fromArray(target.release).normalize() : lift;
    const approach = target.approach ? new Quaternion().fromArray(target.approach).normalize() : null;
    rows.push({ name, idle, lift, release, approach, hold });
  }
  const beat = recipe.waveBeat;
  if (beat && (recipe.id !== 'wave' || !targets.some(([name]) => name === beat.bone && /^Wrist_[LR]$/.test(name))
    || !Array.isArray(beat.axis) || beat.axis.length !== 3 || !beat.axis.every(Number.isFinite)
    || Math.abs(Math.hypot(...beat.axis)-1) > .001 || !Number.isFinite(beat.degrees) || Math.abs(beat.degrees)>22)) return null;
  const axis = beat ? new Vector3(...beat.axis).normalize() : null;
  const clips = {};
  for (const stage of ['enter','hold','exit']) {
    const duration=recipe[stage], count=stage==='hold' ? 1 : 49;
    const times=Array.from({length:count},(_,i)=>count===1 ? 0 : duration*i/(count-1));
    const tracks=rows.map(({name,idle,lift,release,approach,hold})=>{
      const control = stage === 'exit' ? release : lift;
      const values=times.flatMap(time=>{
        if (stage==='hold') return hold.toArray();
        const u=stage==='enter' ? time/duration : 1-time/duration;
        const t=u*u*(3-2*u);
        const middle = control.clone().slerp(approach ?? hold,t);
        const rotation = idle.clone().slerp(control,t).slerp(middle,t);
        if (approach) rotation.slerp(middle.slerp(approach.clone().slerp(hold,t),t),t);
        if (beat?.bone===name && stage==='enter' && u>.55 && u<1) {
          const envelope=Math.sin(Math.PI*(u-.55)/.45)**2;
          rotation.multiply(new Quaternion().setFromAxisAngle(axis, beat.degrees*Math.PI/180*envelope));
        }
        return rotation.toArray();
      });
      return new QuaternionKeyframeTrack(name+'.quaternion', times, values);
    });
    clips[stage]=new AnimationClip('study_'+recipe.id+'_'+stage,duration,tracks);
  }
  return clips;
}
