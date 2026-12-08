import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationClip, Bone, Group, Quaternion, QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Vector3, VectorKeyframeTrack } from 'three';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { attentionPolicy, createAttentionController } from '../../src/animation/attention-controller.js';

const modelSha256 = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
const librarySha = '32bfa5be682b02f01cb1c6f828e160e45080698709372670cf008644c2cc86b9';
const legacy = ['idle', 'pray', 'talk'];
const vec = a => new Vector3().fromArray(a);
const near = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, `${a} not near ${b}`);
const xyz = b => b.getWorldPosition(new Vector3());
const worldQ = b => b.getWorldQuaternion(new Quaternion());

// Small mesh-free kinematic fixture in the measured adult idle frame. No GLB,
// texture, network, DOM, or production-pose quaternions are needed by the tests.
function fixture() {
  const root = new Group(), bones = {};
  const add = (name, parent, p = [0, 0, 0], q = [0, 0, 0, 1]) => {
    const b = bones[name] = new Bone(); b.name = name; b.position.fromArray(p); b.quaternion.fromArray(q).normalize();
    (bones[parent] ?? root).add(b); return b;
  };
  add('Spine2_M', null, [-.00798, 1.09642, .03323], [.50847, .50897, .49235, .48989]);
  add('Chest_M', 'Spine2_M', [.07814, 0, 0], [-.01708, -.01261, -.03737, .99908]);
  add('Neck_M', 'Chest_M', [.14902, -.0516, 0], [.01603, .01118, .15022, .98846]);
  add('Head_M', 'Neck_M', [.07569, 0, 0], [-.00742, .0122, -.1038, .9945]);
  add('Scapula_L', 'Chest_M', [.11899, -.03057, .01605], [-.76296, -.08044, .63967, .04734]);
  add('Shoulder_L', 'Scapula_L', [-.08573, 0, 0], [-.00052, .49035, -.04898, .87015]);
  add('ShoulderPart1_L', 'Shoulder_L', [-.11390, 0, 0]);
  add('Elbow_L', 'Shoulder_L', [-.22779, 0, 0], [.05351, -.00839, .15476, .98647]);
  add('ElbowPart1_L', 'Elbow_L', [-.09549, 0, 0]);
  add('Wrist_L', 'Elbow_L', [-.19098, 0, 0], [-.11354, -.08694, -.06563, .98754]);
  const sockets = { Thumb: [-.01630, -.01875, .01047], Index: [-.07587, -.01676, -.00469], Middle: [-.07564, .00035, -.00744],
    Ring: [-.07153, .01746, -.00637], Pinky: [-.06734, .03224, -.00114] };
  for (const [digit, socket] of Object.entries(sockets)) {
    for (let i = 1; i <= 3; i++) add(`${digit}Finger${i}_L`, i === 1 ? 'Wrist_L' : `${digit}Finger${i - 1}_L`, i === 1 ? socket : [i === 2 ? -.035 : -.022, 0, 0]);
  }
  add('Wrist_R', 'Chest_M', [-.24, .15, 0]);
  add('EarL_00_JNT', 'Head_M', [.04478, .00127, .07262]); add('EarR_00_JNT', 'Head_M', [.045, .001, -.073]);
  add('joint_face', 'Head_M');
  for (const side of ['L', 'R']) { add(`eye_All_${side}`, 'joint_face'); add(`eye_${side}`, `eye_All_${side}`); }
  root.updateMatrixWorld(true);
  const skin = new Skeleton(Object.values(bones)), mesh = new SkinnedMesh(); root.add(mesh); mesh.bind(skin);
  const idle = new AnimationClip('body_idle', 2, Object.values(bones).map(b => new QuaternionKeyframeTrack(b.name + '.quaternion', [0, 2], [...b.quaternion.toArray(), ...b.quaternion.toArray()])));
  idle.tracks.push(new VectorKeyframeTrack('Wrist_R.position', [0, 1, 2], [-.24, .15, 0, -.21, .18, 0, -.24, .15, 0]));
  const clip = (name, d) => new AnimationClip(name, d, [new VectorKeyframeTrack('Wrist_R.position', [0, d], [-.24, .15, 0, -.16, .20, 0])]);
  const clips = [idle, clip('in', .3), clip('held', .8), clip('out', .3), clip('talk_once', .7)];
  const manifest = { animations: { idle: 'body_idle', postures: { pray: { enter: 'in', hold: 'held', exit: 'out' }, talk: { once: 'talk_once' } } },
    faceBoneNames: ['joint_face', 'eye_All_L', 'eye_L', 'eye_All_R', 'eye_R'], animationLibrary: { baseModelSha256: modelSha256, sha256: librarySha } };
  return { root, bones, skin, clips, manifest, create: () => createBodyAnimator(root, clips, manifest, { modelSha256 }) };
}
const step = (anim, dt) => { const n = Math.ceil(dt * 90); for (let i = 0; i < n; i++) anim.update(dt / n); return anim.getState(); };

test('cup_ear is bound to the loaded adult v12 profile, exact skinned chain and idle quaternion channels', () => {
  const guards = [f => { delete f.manifest.animationLibrary; }, f => { f.manifest.animationLibrary.sha256 = '0'.repeat(64); },
    f => { f.manifest.animationLibrary.baseModelSha256 = '0'.repeat(64); }, f => { f.bones.Chest_M.add(f.bones.MiddleFinger2_L); },
    f => { f.bones.Elbow_L.position.x += .01; }, f => { f.manifest.faceBoneNames.push('Wrist_L'); },
    f => { f.skin.bones = f.skin.bones.filter(b => b.name !== 'Wrist_L'); },
    f => { const duplicate = new Bone(); duplicate.name = 'EarL_00_JNT'; f.root.add(duplicate); },
    f => { f.clips[0].tracks = f.clips[0].tracks.filter(t => t.name !== 'IndexFinger3_L.quaternion'); }];
  for (const change of guards) { const f = fixture(); change(f); const a = f.create(); assert.deepEqual(a.supportedPostures, legacy); assert.equal(a.setPosture('cup_ear'), false); }
  const f = fixture();
  for (const args of [[], [{ modelSha256: '0'.repeat(64) }]]) assert.deepEqual(createBodyAnimator(f.root, f.clips, f.manifest, ...args).supportedPostures, legacy);
  const before = structuredClone(f.manifest), names = f.clips.map(c => c.name);
  const a = f.create(); assert.deepEqual(a.supportedPostures, [...legacy, 'cup_ear']);
  assert.deepEqual(f.manifest, before); assert.deepEqual(f.clips.map(c => c.name), names);
  f.manifest.animations.postures.cup_ear = f.manifest.animations.postures.pray;
  assert.throws(() => createBodyAnimator(f.root, f.clips, f.manifest), /Reserved Web posture/);
});

test('held cup uses rotations only: ear-height cupped left palm, physiological hinge, lean and freely moving idle right hand', () => {
  const f = fixture(), a = f.create(), b = f.bones;
  const initial = a.getBodyBoneSample(), face = b.joint_face.quaternion.toArray();
  const start = xyz(b.Wrist_L), initialHead = worldQ(b.Head_M), initialChest = worldQ(b.Chest_M);
  a.setPosture('cup_ear'); a.update(0); assert.deepEqual(a.getBodyBoneSample(), initial);
  let s = step(a, 1.37); assert.equal(s.bodyStage, 'hold'); assert.equal(s.activeBodyClip, 'web_cup_ear_hold');
  const d = a.diagnostics.postureClips['cup_ear:hold'];
  assert.equal(d.origin, 'web-authored'); assert.equal(d.bodyTracks, 24); assert.ok(d.idleFallbackTracks > 0);
  assert.equal(d.drivenBoneNames.some(n => n.endsWith('_R') || /^(Ear|eye|joint_face)/.test(n)), false);
  for (const [name, pose] of Object.entries(a.getBodyBoneSample())) {
    assert.deepEqual(pose.scale, initial[name].scale, name);
    if (name !== 'Wrist_R') assert.deepEqual(pose.position, initial[name].position, name);
  }
  assert.deepEqual(b.joint_face.quaternion.toArray(), face);
  const wrist = xyz(b.Wrist_L), ear = xyz(b.EarL_00_JNT), elbow = xyz(b.Elbow_L), shoulder = xyz(b.Shoulder_L);
  const top = xyz(b.MiddleFinger3_L), palm = xyz(b.MiddleFinger1_L), normal = vec([0, 0, 1]).applyQuaternion(worldQ(b.Wrist_L));
  assert.ok(wrist.y - start.y > .40 && wrist.x > ear.x + .04 && wrist.x < ear.x + .11 && wrist.y < ear.y, 'left wrist comes up outside ear, never across the face');
  assert.ok(palm.y < ear.y + .018 && palm.y > ear.y - .04 && top.y > ear.y && top.y < ear.y + .08);
  assert.ok(normal.x < -.68 && normal.z > .25 && normal.z < .69, 'palm faces inward with a forward opening, not a front-facing wave');
  assert.ok(elbow.y < wrist.y - .09 && elbow.x > wrist.x + .025, 'elbow remains below and outside the lifted wrist');
  near(elbow.distanceTo(shoulder), .22779, 1e-5); near(elbow.distanceTo(wrist), .19098, 1e-5);
  const angle = shoulder.clone().sub(elbow).angleTo(wrist.clone().sub(elbow)) * 180 / Math.PI;
  assert.ok(angle > 23 && angle < 54, `anatomical interior elbow angle: ${angle}°`);
  assert.ok(worldQ(b.Head_M).angleTo(initialHead) > .10 && worldQ(b.Chest_M).angleTo(initialChest) > .045);
  const held = b.Wrist_L.quaternion.toArray(), relaxing = b.Wrist_R.position.x; s = step(a, .34);
  assert.deepEqual(b.Wrist_L.quaternion.toArray(), held); assert.notEqual(b.Wrist_R.position.x, relaxing);
  near(s.bodyIdleFallbackMaxError, 0); assert.deepEqual(b.EarL_00_JNT.quaternion.toArray(), initial.EarL_00_JNT.quaternion);
});

test('pause and retargets preserve displayed pose; the one-shot queue and contact gate recover the latest settings', () => {
  const f = fixture(), a = f.create(), attention = createAttentionController({ root: f.root, id: 'cyrene', modelSha256 });
  assert.ok(attention.available); attention.setGaze('left');
  a.setPosture('cup_ear'); step(a, .39); const entering = a.getBodyBoneSample(), frozen = a.getState();
  for (let i = 0; i < 20; i++) a.update(0);
  assert.deepEqual(a.getState(), frozen); assert.deepEqual(a.getBodyBoneSample(), entering);
  // The finite entered action must finish, then the last requested one-shot runs once.
  a.setPosture('pray'); a.setPosture('talk'); a.update(0); assert.deepEqual(a.getBodyBoneSample(), entering);
  step(a, .70); assert.equal(a.getState().bodyStage, 'exit');
  let policy = attentionPolicy('cyrene', a.getState()); attention.setPolicy(policy);
  assert.equal(policy.headAllowed, false); assert.equal(policy.eyeWeight, 1);
  assert.equal(attention.setHeadAttitude('tilt_left'), false);
  assert.equal(attention.setGaze('right'), true);
  step(a, .84); assert.equal(a.getState().bodyStage, 'once');
  // Repeating a one-shot doesn't restart; a later cup request starts only after it finishes.
  a.setPosture('talk'); a.setPosture('cup_ear'); step(a, .73); assert.equal(a.getState().activePosture, 'cup_ear');
  step(a, 1.31); assert.equal(a.getState().bodyStage, 'hold');
  a.setPosture('idle'); const s = step(a, 1.18); assert.equal(s.bodyStage, 'idle'); assert.equal(s.bodyTransitioning, false);
  policy = attentionPolicy('cyrene', s); attention.setPolicy(policy); assert.equal(policy.headAllowed, true);
  assert.equal(attention.getState().gaze, 'right'); assert.equal(attention.setHeadAttitude('tilt_left'), true);
  assert.equal(attention.setHeadAttitude('off'), true);
  near(s.bodySourcePoseMaxError, 0);
  near(f.bones.Wrist_L.quaternion.angleTo(new Quaternion(-.11354, -.08694, -.06563, .98754).normalize()), 0, 5e-5);
  attention.dispose();
});
