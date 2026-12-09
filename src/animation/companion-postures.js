import { AnimationClip, Euler, Quaternion } from 'three';
import { COMPANION_EXPRESSION_PROFILES } from './companion-expressions.js';
import { POSTURES_V2 } from '../resources/companion-posture-libraries.js';
import { motionDigest } from '../resources/build-profile.js';

const MOTION_HASHES = Object.freeze({
  'mini-cyrene': '3af74f462c8f4c03e5563dc147fc28284e695723cd2e49cae6a30752d9cd9f42',
  mem: '20e01956b9d6f86b11087cd4eb5efa170da33866933d794bf5d9fa669b02908a',
});
export const MEM_AKIMBO_SHA256 = '24ae75d5c429bae442631da0a7a63d650fb4e89053469370262c0c9cb8e5ea36';
const SAMPLE_TIMES = Object.freeze({
  'mini-cyrene': Object.freeze({ talk: 2.45, back_hands: 3.45 }),
  mem: Object.freeze({ happy: 1.65, observe: 2.5, akimbo: 3.2 }),
});
const MEM_POSES = Object.freeze([
  { id: 'lean_in', label: '前倾凑近', rotation: [16, 0, 0], shift: [0, .005, .018] },
  { id: 'happy_lean', label: '开心歪身', rotation: [4, 3, -14], shift: [.012, .012, 0] },
  { id: 'recoil', label: '受惊后仰', rotation: [-17, 0, 5], shift: [0, .018, -.015] },
]);

export function verifiedMotions(manifest) {
  return COMPANION_EXPRESSION_PROFILES[manifest.id]?.modelSha256 === manifest.modelSha256
    && motionDigest(MOTION_HASHES[manifest.id]) === manifest.motionLibrary?.sha256;
}

export const hasVerifiedMemAkimbo = manifest => manifest.id === 'mem' && verifiedMotions(manifest)
  && manifest.akimboMotionLibrary?.file === 'akimbo.json' && manifest.akimboMotionLibrary.sha256 === motionDigest(MEM_AKIMBO_SHA256);

export function verifiedPosturesV2(manifest) {
  const entry = manifest.posturesV2MotionLibrary;
  const expected = POSTURES_V2[manifest.id];
  return Boolean(Object.hasOwn(POSTURES_V2, manifest.id) && entry && verifiedMotions(manifest) &&
    entry.file === expected.file && entry.sha256 === motionDigest(expected.sha256));
}

// Validate the complete optional pack before any track reaches the mixer or the skirt solver.
export function validatePosturesV2(manifest, library) {
  if (!verifiedPosturesV2(manifest) || library?.assetId !== manifest.id || library.modelSha256 !== manifest.modelSha256)
    throw new Error('伙伴姿态库与角色或模型不匹配');
  const { actions } = POSTURES_V2[manifest.id];
  if (!Array.isArray(library.actions) || !Array.isArray(library.clips)
    || library.actions.length !== actions.length || library.clips.length !== actions.length)
    throw new Error('伙伴姿态库清单不完整');
  for (const { id, sampleTime } of actions) {
    const row = library.actions.find(a => a.id === id);
    const clip = library.clips.find(c => c.name === id);
    if (row?.clip !== id || row.loop !== false || !(clip?.duration > sampleTime)
      || manifest.actions.some(a => a.id === id || a.clip === id))
      throw new Error('伙伴姿态库动作不匹配：' + id);
    if (clip.tracks.some(t => /^(裙|外套)_/u.test(t.bone)))
      throw new Error('伙伴姿态库不得驱动裙摆或外套');
  }
}

function sampleClip(name, source, time, edit = () => {}) {
  const tracks = source.tracks.map(track => {
    const values = Array.from(track.createInterpolant().evaluate(time));
    edit(track.name, values);
    return new track.constructor(track.name, [0], values);
  });
  return new AnimationClip(name, 1, tracks);
}

function memPoses(root, idle) {
  const torso = root.getObjectByName('上半身');
  const center = root.getObjectByName('センター');
  if (!torso?.isBone || torso.parent?.name !== '腰' || !center?.isBone || center.parent?.name !== '全ての親'
    || torso.position.distanceToSquared({ x: 0, y: .0259010866, z: .0145661552 }) > 1e-10
    || center.position.distanceToSquared({ x: 0, y: .0817505792, z: 0 }) > 1e-10) return [];
  const rotationTrack = torso.uuid + '.quaternion', positionTrack = center.uuid + '.position';
  if (![rotationTrack, positionTrack].every(name => idle.tracks.some(track => track.name === name))) return [];
  const sourceSampleTime = .55;
  return MEM_POSES.map(({ id, label, rotation, shift }) => {
    const offset = new Quaternion().setFromEuler(new Euler(...rotation.map(degrees => degrees * Math.PI / 180)));
    const clip = sampleClip(id, idle, sourceSampleTime, (name, values) => {
      if (name === rotationTrack) new Quaternion().fromArray(values).premultiply(offset).normalize().toArray(values);
      if (name === positionTrack) for (let axis = 0; axis < 3; axis++) values[axis] += shift[axis];
    });
    return { definition: { id, label, loop: true, pose: true, sourceSampleTime }, clip };
  });
}

/** Source motions keep their original Web playback. A capture variant is one
 * measured sample of the same clip, with its own crossfade action.
 */
export function companionPostures(root, clips, manifest, extraClips = []) {
  const byName = new Map(clips.map(clip => [clip.name, clip]));
  const verified = verifiedMotions(manifest);
  const times = verified ? SAMPLE_TIMES[manifest.id] : {};
  const definitions = [...manifest.actions];
  if (hasVerifiedMemAkimbo(manifest) && byName.has('akimbo') && !definitions.some(row => row.id === 'akimbo'))
    definitions.push({ id: 'akimbo', label: '叉腰', clip: 'akimbo', loop: false });
  const postures = definitions.map(({ id, label, clip: clipName, loop }) => {
    const clip = byName.get(clipName);
    if (!clip || clip.duration <= 0 || !clip.tracks.length) throw new Error('伙伴动作缺失：' + clipName);
    const time = times[id];
    const sampled = !loop && Number.isFinite(time) && time < clip.duration;
    const definition = { id, label, loop, ...(sampled ? { sampleTime: time } : {}) };
    return { definition, clip, ...(sampled ? { sample: sampleClip(id + ':sample', clip, time) } : {}) };
  });
  const occupied = id => definitions.some(row => row.id === id);
  if (verified && manifest.id === 'mini-cyrene') {
    const talk = postures.find(row => row.definition.id === 'talk' && row.definition.sampleTime !== undefined);
    if (talk && talk.clip.duration > 3.65 && !occupied('talk_low')) {
      postures.push({ definition: { id: 'talk_low', label: '低手交谈', loop: true, pose: true, sourceSampleTime: 3.65 },
        clip: sampleClip('talk_low', talk.clip, 3.65) });
    }
  }
  if (verified && manifest.id === 'mem') {
    const idle = postures.find(row => row.definition.id === 'idle').clip;
    postures.push(...memPoses(root, idle).filter(row => !occupied(row.definition.id)));
  }
  if (verifiedPosturesV2(manifest) && extraClips.length) {
    const extra = new Map(extraClips.map(clip => [clip.name, clip]));
    const { actions } = POSTURES_V2[manifest.id];
    if (extraClips.length === actions.length && actions.every(({ id, sampleTime }) =>
      !occupied(id) && !byName.has(id) && extra.get(id)?.duration > sampleTime && extra.get(id).tracks.length)) {
      for (const definition of actions) {
        const clip = extra.get(definition.id);
        postures.push({ definition: { ...definition, loop: false }, clip,
          sample: sampleClip(definition.id + ':sample', clip, definition.sampleTime) });
      }
    }
  }
  return postures;
}
