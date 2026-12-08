import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PostureController } from '../../src/animation/posture-controller.js';
import { PostureFaceController } from '../../src/animation/posture-face-controller.js';
import { ExpressionController } from '../../src/animation/expression-controller.js';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { bindAnimationLibrary } from '../../src/animation/animation-library.js';
import { dispatchPerformanceEvent } from '../../src/animation/performance-event.js';

const definition = { enterDuration: .5, holdDuration: 2, exitDuration: .4 };
const create = () => new PostureController({ postures: { pray: definition, think: definition, akimbo: definition, talk: { onceDuration: 1.2 } } });
const near = (a, b, eps = 1e-7) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('new poses stay normalized, have no blush and restore after Wink', () => {
  const c = new ExpressionController();
  for (const id of ['doubt', 'pout', 'calm_closed']) {
    assert.equal(c.setExpression(id), true); c.update(.3);
    assert.equal(c.getState().poseWeights[id], 1); assert.equal(c.getState().blushWeight, 0);
    assert.equal(c.triggerWink(), true); c.update(.2);
    assert.equal(c.getState().poseWeights.wink, 1);
    c.update(1); assert.equal(c.getState().poseWeights[id], 1);
    near(Object.values(c.getState().poseWeights).reduce((a, b) => a + b, 0), 1);
  }
});

test('calm closed lids remain fixed through natural blink scheduling and mix with closed smile', () => {
  const c = new ExpressionController({ blinkInterval: [.01, .01] });
  c.setExpression('calm_closed'); c.update(.3);
  for (let i = 0; i < 600; i++) { c.update(.01); assert.equal(c.getState().blinkWeight, 0); }
  c.setExpression('closed_smile');
  for (let i = 0; i < 30; i++) { c.update(.01); near(c.getState().blinkWeight, 0); }
  c.setExpression('calm_closed'); c.setIntensity(.4); c.update(.3);
  near(c.getState().poseWeights.calm_closed, .4); near(c.getState().poseWeights.neutral, .6);
  assert.ok(c.getState().blinkWeight <= .6);
});

test('new held postures finish entry/exit and switch only to latest destination', () => {
  const c = create(); c.request('think'); c.update(.2); c.request('akimbo');
  assert.equal(c.getState().activePosture, 'think'); assert.equal(c.getState().posture, 'akimbo');
  c.update(.3); assert.equal(c.getState().bodyStage, 'exit');
  c.request('pray'); c.request('akimbo'); c.update(.4);
  assert.equal(c.getState().activePosture, 'akimbo'); assert.equal(c.getState().bodyStage, 'enter');
  c.update(.6); assert.equal(c.getState().bodyStage, 'hold'); near(c.getState().stageTime, .1);
  c.request('idle'); c.update(.7); assert.equal(c.getState().activePosture, 'idle');
  near(c.getState().idleTime, 2.2);
});

test('Talk plays once, repeated requests do not restart, then automatically returns idle', () => {
  const c = create(); c.update(5); c.request('talk'); c.update(.3);
  const snapshot = c.getState();
  for (let i = 0; i < 20; i++) { assert.equal(c.request('talk'), true); assert.deepEqual(c.getState(), snapshot); }
  c.update(.9); assert.equal(c.getState().posture, 'idle'); assert.equal(c.getState().bodyStage, 'idle');
  near(c.getState().idleTime, 6.2);
  c.update(.3); assert.equal(c.getState().bodyTransitioning, false);
  c.request('talk'); assert.equal(c.getState().stageTime, 0);
});

test('Talk queues behind a finite posture exit and honors a new destination during playback', () => {
  const c = create(); c.request('think'); c.update(.8); c.request('talk');
  assert.equal(c.getState().bodyStage, 'exit'); c.update(.4);
  assert.equal(c.getState().activePosture, 'talk'); assert.equal(c.getState().bodyStage, 'once');
  c.update(.2); c.request('pray'); c.update(1.0);
  assert.equal(c.getState().activePosture, 'pray'); assert.equal(c.getState().bodyStage, 'enter');
  c.update(.5); assert.equal(c.getState().bodyStage, 'hold');
});

test('new state machine consumes huge deltas without looping forever and rejects unsupported requests', () => {
  const c = create(); c.request('think'); c.update(.1); c.request('talk'); c.update(Number.MAX_VALUE);
  assert.equal(c.getState().activePosture, 'idle'); assert.ok(Number.isFinite(c.getState().idleTime));
  const before = c.getState();
  for (const id of [null, undefined, {}, ['pray'], { toString: () => 'think' }, '__proto__', 'dance']) {
    assert.equal(c.request(id), false); assert.deepEqual(c.getState(), before);
  }
  const legacy = new PostureController(definition); assert.equal(legacy.request('think'), false);
});

test('only actual/requested prayer owns the face, not think/akimbo/Talk phases', () => {
  const c = create(), face = new PostureFaceController(), base = new ExpressionController();
  base.setExpression('pout'); base.update(.3);
  for (const id of ['think', 'akimbo', 'talk']) {
    c.request(id); face.update(.3, c.getState());
    assert.equal(face.compose(base.getState(), c.getState()).postureFaceLocked, false);
    c.update(8); c.request('idle'); c.update(2);
  }
  c.request('pray'); c.update(.6); face.update(.3, c.getState());
  c.request('think'); face.update(.1, c.getState());
  assert.equal(face.weight, 1); assert.equal(c.getState().activePosture, 'pray');
  c.update(.4); face.update(.1, c.getState()); near(face.weight, .5);
  face.update(.1, c.getState()); assert.equal(face.weight, 0);
  assert.equal(face.compose(base.getState(), c.getState()).poseWeights.pout, 1);
});

test('new events validate completely before dispatch and keep legacy Wink schema', () => {
  for (const posture of ['think', 'akimbo', 'talk']) {
    const calls = [], handlers = { setExpression: (id) => calls.push(id), setPosture: (id) => calls.push(id), triggerWink: () => calls.push('wink') };
    dispatchPerformanceEvent({ expression: 'doubt', posture, gesture: 'wink' }, handlers);
    assert.deepEqual(calls, ['doubt', posture, 'wink']);
    calls.length = 0;
    assert.throws(() => dispatchPerformanceEvent({ expression: 'pout', posture, gesture: 'talk' }, handlers));
    assert.deepEqual(calls, []);
  }
});

function bodyFixture() {
  const root = new THREE.Group(); root.name = 'Scene';
  for (const name of ['Wrist_L', 'joint_face']) { const bone = new THREE.Bone(); bone.name = name; root.add(bone); }
  const make = (name, length, height) => new THREE.AnimationClip(name, length, [
    new THREE.VectorKeyframeTrack('Wrist_L.position', [0, length], [0, height, 0, 0, height + .01, 0]),
    new THREE.VectorKeyframeTrack('joint_face.position', [0, length], [9, 9, 9, 9, 9, 9]),
  ]);
  const clips = [make('idle', 2, 0)];
  const postures = {};
  for (const [i, id] of ['pray', 'think', 'akimbo'].entries()) {
    postures[id] = {};
    for (const stage of ['enter', 'hold', 'exit']) { const name = `${id}_${stage}`; postures[id][stage] = name; clips.push(make(name, .5, i + 1)); }
  }
  postures.talk = { once: 'talk_once' }; clips.push(make('talk_once', 1, 4));
  const manifest = { faceBoneNames: ['joint_face'], animations: { idle: 'idle', postures } };
  return { root, clips, manifest, animator: createBodyAnimator(root, clips, manifest) };
}

test('multi-body sampling masks faces and preserves paused actual-pose snapshots', () => {
  const f = bodyFixture(), wrist = f.root.getObjectByName('Wrist_L'), face = f.root.getObjectByName('joint_face');
  for (const id of ['think', 'akimbo', 'talk', 'pray', 'idle']) {
    const before = wrist.position.clone();
    f.animator.setPosture(id); f.animator.update(0); near(wrist.position.distanceTo(before), 0);
    for (let n = 0; n < 100; n++) f.animator.update(.01);
    near(face.position.length(), 0);
    assert.ok(wrist.position.toArray().every(Number.isFinite));
  }
  f.animator.setPosture('idle'); f.animator.update(5);
  assert.equal(f.animator.getState().activePosture, 'idle'); assert.ok(wrist.position.y < .02);
});

function libraryFixture() {
  const root = new THREE.Group(); root.name = 'Scene';
  const bone = new THREE.Bone(); bone.name = 'Head_M'; root.add(bone);
  const source = root.clone(true);
  const clip = new THREE.AnimationClip('body_test', 1, [new THREE.VectorKeyframeTrack('Head_M.position', [0, 1], [0, 0, 0, 0, .1, 0])]);
  return { root, source, clip, library: { scene: source, animations: [clip] } };
}

test('animation sidecar binds only matching rest/hierarchy, leaves old clips and target unchanged', () => {
  const f = libraryFixture(), old = new THREE.AnimationClip('old', 1, []);
  const bound = bindAnimationLibrary(f.root, [old], f.library, ['body_test']);
  assert.equal(bound.clips[0], old); assert.notEqual(bound.clips[1].tracks[0], f.clip.tracks[0]);
  assert.equal(f.root.getObjectByName('Head_M').position.y, 0);
  assert.equal(bound.diagnostics.animationLibraryBoundNodes, 1);
  f.source.getObjectByName('Head_M').position.y = .1;
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /rest transform mismatch/);
});

test('identical float32 rest quaternions do not produce a false rotation mismatch', () => {
  const f = libraryFixture();
  for (const tree of [f.root, f.source]) tree.getObjectByName('Head_M').quaternion.set(-.7071067690849304, 0, 0, .7071067690849304);
  assert.ok(f.root.getObjectByName('Head_M').quaternion.angleTo(f.source.getObjectByName('Head_M').quaternion) > 1e-5);
  assert.equal(bindAnimationLibrary(f.root, [], f.library, ['body_test']).clips.length, 1);
  f.source.getObjectByName('Head_M').quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -.1);
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /rest transform mismatch/);
});

test('sidecar rejects malformed component counts, zero quaternions and negative times', () => {
  let f = libraryFixture();
  f.clip.tracks[0] = new THREE.VectorKeyframeTrack('Head_M.position', [0, 1], [0, 1]);
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /sample layout/);
  f = libraryFixture(); f.clip.tracks[0] = new THREE.QuaternionKeyframeTrack('Head_M.quaternion', [0, 1], [0, 0, 0, 0, 0, 0, 0, 1]);
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /quaternion/);
  f = libraryFixture(); f.clip.tracks[0].times[0] = -1;
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /Invalid library samples/);
});

test('sidecar checks unanimated ancestors and finite rest transforms before binding', () => {
  let f = libraryFixture(); f.source.getObjectByName('Head_M').position.x = NaN;
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /Invalid.*rest/);
  f = libraryFixture();
  for (const tree of [f.root, f.source]) {
    const bone = tree.getObjectByName('Head_M'); tree.remove(bone);
    const parent = new THREE.Group(); parent.name = 'UnanimatedParent'; parent.add(bone); tree.add(parent);
  }
  assert.equal(bindAnimationLibrary(f.root, [], f.library, ['body_test']).diagnostics.animationLibraryBoundNodes, 1);
  f.source.getObjectByName('UnanimatedParent').position.y = 10;
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /rest transform mismatch/);
  f.source.getObjectByName('UnanimatedParent').position.y = 0;
  f.source.getObjectByName('UnanimatedParent').name = 'DifferentParent';
  assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /hierarchy mismatch/);
});

test('animation sidecar rejects replacement geometry, duplicate names and nonfinite samples', () => {
  let f = libraryFixture(); assert.throws(() => bindAnimationLibrary(f.root, [f.clip], f.library, ['body_test']), /replace/);
  f = libraryFixture(); f.source.add(new THREE.Mesh()); assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /geometry/);
  f = libraryFixture(); f.clip.tracks[0].values[0] = NaN; assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /Invalid library samples/);
  f = libraryFixture(); f.clip.tracks.push(f.clip.tracks[0].clone()); assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /Duplicate library track/);
  f = libraryFixture(); f.clip.tracks[0].times[1] = 0; assert.throws(() => bindAnimationLibrary(f.root, [], f.library, ['body_test']), /Non-increasing/);
});
