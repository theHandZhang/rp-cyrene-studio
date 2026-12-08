import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBodyAnimator } from '../../src/animation/body-animation.js';

const near = (a, b, eps = 2e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
function fixture() {
  const root = new THREE.Group(); root.name = 'Rig';
  const wrist = new THREE.Bone(); wrist.name = 'Wrist_L'; root.add(wrist);
  const face = new THREE.Bone(); face.name = 'joint_face'; face.position.y = 7; root.add(face);
  const clip = (name, duration, ys) => new THREE.AnimationClip(name, duration, [
    new THREE.VectorKeyframeTrack('Wrist_L.position', [0, duration / 2, duration], ys.flatMap((y) => [0, y, 0])),
    new THREE.QuaternionKeyframeTrack('Wrist_L.quaternion', [0, duration], [0, 0, 0, 1, 0, 0, 0, 1]),
    new THREE.VectorKeyframeTrack('joint_face.position', [0, duration], [999, 999, 999, 999, 999, 999]),
  ]);
  const clips = [clip('body_idle', 2, [0, .04, 0]), clip('body_pray_enter', 1.5, [0, .5, 1]),
    clip('body_pray_hold', 2.6, [1, 1.02, 1]), clip('body_pray_exit', 1.75, [1, .5, 0])];
  const manifest = { faceBoneNames: ['joint_face'], postureTransitionDuration: .2,
    animations: { idle: 'body_idle', postures: { pray: { enter: 'body_pray_enter', hold: 'body_pray_hold', exit: 'body_pray_exit' } } } };
  return { root, wrist, face, clips, manifest, animator: createBodyAnimator(root, clips, manifest) };
}
function advance(animator, time) {
  for (let elapsed = 0; elapsed < time; elapsed += .01) animator.update(Math.min(.01, time - elapsed));
  return animator.getState();
}

const rig = {
  modelSha256: '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c',
  librarySha256: '32bfa5be682b02f01cb1c6f828e160e45080698709372670cf008644c2cc86b9',
};
function withTalk(identity = rig, clipName = 'body_talk', length = 4.5) {
  const { root, wrist, face, clips, manifest } = fixture();
  const chest = new THREE.Bone(); chest.name = 'Chest_M'; root.add(chest);
  clips[0].tracks.push(new THREE.VectorKeyframeTrack('Chest_M.position', [0, 1, 2], [0, 0, 0, 0, 1, 0, 0, 0, 0]));
  clips.push(new THREE.AnimationClip(clipName, length, [
    new THREE.VectorKeyframeTrack('Wrist_L.position', [0, length], [0, 0, 0, 0, length, 0]),
  ]));
  manifest.animations.postures.talk = { once: clipName };
  return { animator: createBodyAnimator(root, clips, manifest, identity), chest, wrist, face };
}

test('capture resets prayer blends and held samples to the exact idle bones and clock', () => {
  const { animator } = withTalk();
  const cold = animator.getState(), bones = animator.getBodyBoneSample();
  for (const sample of [false, true]) {
    animator.setPosture('pray');
    animator.update(.12);
    if (sample) {
      assert.ok(animator.setPostureSample('talk'));
      animator.update(.36);
    }
    assert.notDeepEqual(animator.getBodyBoneSample(), bones);
    animator.resetForCapture();
    assert.deepEqual(animator.getState(), cold);
    assert.deepEqual(animator.getBodyBoneSample(), bones);
  }
});

test('verified talk holds the exact native sample, keeps idle fallback and replays once from zero', () => {
  const { animator, wrist, chest, face } = withTalk();
  const time = 2.05;
  assert.deepEqual(animator.postureSampleTimes, { talk: time });
  animator.setPosture('pray'); animator.update(.1); // Interrupt an actual transition.
  assert.equal(animator.setPostureSample('talk'), true);
  let held = animator.update(0);
  assert.equal(held.bodyStage, 'hold'); assert.equal(held.actionSampleTime, time);
  assert.equal(held.actionSample, true); assert.equal(held.bodyTransitioning, false);
  near(wrist.position.y, time); near(chest.position.y, .1); near(face.position.y, 7);
  assert.equal(animator.getState().activeBodyClip, 'body_talk');
  const transition = held.transitionId;
  assert.equal(animator.setPostureSample('talk'), true);
  held = animator.update(10.5);
  assert.equal(held.transitionId, transition);
  near(chest.position.y, .6); near(wrist.position.y, time);
  const paused = animator.getBodyBoneSample();
  animator.update(0); assert.deepEqual(animator.getBodyBoneSample(), paused);
  assert.equal(animator.setPosture('talk'), true);
  const start = animator.update(0);
  assert.equal(start.bodyStage, 'once'); assert.equal(start.stageTime, 0);
  assert.equal(start.actionSample, false); assert.equal(start.actionSampleTime, null);
  assert.deepEqual(animator.getBodyBoneSample(), paused);
  animator.update(.5); near(wrist.position.y, .5);
  assert.equal(animator.update(4).bodyStage, 'idle');
  animator.setPosture('talk'); animator.update(.15);
  animator.setPostureSample('talk'); animator.update(0);
  near(wrist.position.y, time);
  assert.equal(animator.setPosture('pray'), true);
  assert.equal(animator.update(.05).bodyStage, 'enter');
});

test('talk capture requires both verified hashes, the calibrated clip name and an in-range frame', () => {
  for (const args of [[{}], [{ ...rig, modelSha256: 'other' }], [{ ...rig, librarySha256: 'other' }],
    [rig, 'other_talk'], [rig, 'body_talk', 1]]) {
    const { animator } = withTalk(...args);
    assert.deepEqual(animator.postureSampleTimes, {});
    assert.equal(animator.setPosture('talk'), true);
    const before = animator.getState();
    assert.equal(animator.setPostureSample('talk'), false);
    assert.deepEqual(animator.getState(), before);
    assert.equal(animator.update(.3).bodyStage, 'once');
  }
});

test('body layer excludes every facial track and reports native stage durations', () => {
  const { animator, face } = fixture();
  assert.equal(animator.diagnostics.bodyFaceTracksExcluded, 1);
  animator.setPosture('pray'); advance(animator, 2.1);
  near(face.position.y, 7); near(face.position.x, 0);
  assert.equal(animator.getState().bodyStage, 'hold');
  assert.equal(animator.diagnostics.postureClips.enter.duration, 1.5);
  assert.equal(animator.diagnostics.postureClips.exit.duration, 1.75);
});

test('legacy adult BackHands mapping is neither exposed nor playable; unrelated unknown mappings still fail', () => {
  const { root, clips, manifest } = fixture();
  const postures = manifest.animations.postures;
  postures.back_hands = postures.pray; // Valid stages would be playable if accidentally registered.
  const animator = createBodyAnimator(root, clips, manifest);
  assert.deepEqual(animator.getState().supportedPostures, ['idle', 'pray']);
  for (const stage of ['enter', 'hold', 'exit']) assert.ok(!Object.hasOwn(animator.diagnostics.postureClips, `back_hands:${stage}`));
  assert.equal(animator.setPosture('pray'), true);
  const before = animator.getState();
  assert.equal(animator.setPosture('back_hands'), false);
  assert.deepEqual(animator.getState(), before);
  assert.ok(Object.hasOwn(postures, 'back_hands'), 'Source manifest was mutated');
  postures.typo = postures.pray;
  assert.throws(() => createBodyAnimator(root, clips, manifest), /Unknown posture mapping: typo/);
});

test('native gesture moves wrist and exits exactly to continuously advancing idle', () => {
  const { animator, wrist } = fixture();
  animator.setPosture('pray'); advance(animator, 2.4);
  assert.ok(wrist.position.y >= 1);
  const before = animator.getState().bodyTime;
  animator.setPosture('idle'); advance(animator, 2.2);
  const state = animator.getState();
  assert.equal(state.bodyStage, 'idle');
  assert.ok(state.bodyTime > before);
  const t = state.bodyTime % 2;
  near(wrist.position.y, t <= 1 ? .04 * t : .04 * (2 - t));
});

test('a zero-time stage request preserves the actually displayed body pose', () => {
  const { animator, wrist } = fixture();
  advance(animator, .4);
  const idle = wrist.position.clone();
  animator.setPosture('pray'); animator.update(0);
  near(wrist.position.distanceTo(idle), 0);
  advance(animator, 1.55); // hold, still inside the enter→hold blend
  const actual = wrist.position.clone();
  animator.setPosture('idle'); animator.update(0);
  near(wrist.position.distanceTo(actual), 0);
  advance(animator, .1);
  assert.ok(wrist.position.y > .8, 'No snap back to neutral while exiting');
});

test('rapid requests finish finite source phases and cannot latch wrist or face', () => {
  const { animator, wrist, face } = fixture();
  animator.setPosture('pray'); advance(animator, .3);
  animator.setPosture('idle'); advance(animator, 1.3);
  assert.equal(animator.getState().bodyStage, 'exit');
  animator.setPosture('pray'); advance(animator, 1.8);
  assert.equal(animator.getState().bodyStage, 'enter');
  animator.setPosture('idle'); advance(animator, 4);
  assert.equal(animator.getState().bodyStage, 'idle');
  assert.ok(wrist.position.y < .05); near(face.position.y, 7);
});

test('body mask rejects missing baseline channels and unresolved clip targets', () => {
  const f = fixture();
  const extra = new THREE.Bone(); extra.name = 'OtherBody'; f.root.add(extra);
  f.clips[1].tracks.push(new THREE.VectorKeyframeTrack('OtherBody.position', [0, 1.5], [0, 0, 0, 0, 1, 0]));
  assert.throws(() => createBodyAnimator(f.root, f.clips, f.manifest), /absent from the idle baseline/);
  f.clips[1].tracks.pop();
  f.clips[1].tracks.push(new THREE.VectorKeyframeTrack('MissingBone.position', [0, 1.5], [0, 0, 0, 0, 1, 0]));
  assert.throws(() => createBodyAnimator(f.root, f.clips, f.manifest), /Unresolved/);
});
