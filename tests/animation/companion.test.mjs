import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ExpressionController, EXPRESSION_IDS, SLEEPY_BLINK_SLOWDOWN } from '../../src/animation/expression-controller.js';
import { PostureController, POSTURE_IDS } from '../../src/animation/posture-controller.js';
import { PostureFaceController } from '../../src/animation/posture-face-controller.js';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { dispatchPerformanceEvent, parsePerformanceEvent } from '../../src/animation/performance-event.js';

const faces = ['playful', 'happy', 'sleepy'];
const bodies = ['worry', 'cover_mouth'];
const stages = ['enter', 'hold', 'exit'];
const def = { enterDuration: .6, holdDuration: 1.5, exitDuration: .4 };
const controller = () => new PostureController({ postures: Object.fromEntries(['pray', 'think', 'akimbo', ...bodies].map(id => [id, def]).concat([['talk', { onceDuration: 1.1 }]])) });
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

for (const id of faces) {
  test(`companion ${id}: amplitude, normalization, latest-target Wink recovery and no blush`, () => {
    assert.ok(EXPRESSION_IDS.includes(id));
    const c = new ExpressionController();
    c.setAutoBlink(false);
    c.setExpression('shy'); c.update(.3); assert.equal(c.getState().blushWeight, 1);
    c.setExpression(id); c.update(.3);
    assert.equal(c.getState().poseWeights[id], 1); assert.equal(c.getState().blushWeight, 0);
    c.setIntensity(.4); c.update(.3);
    near(c.getState().poseWeights[id], .4); near(c.getState().poseWeights.neutral, .6);
    c.triggerWink(); c.update(.2); assert.equal(c.getState().poseWeights.wink, 1);
    c.setExpression('happy'); c.setExpression(id); c.setIntensity(.7); c.update(1);
    near(c.getState().poseWeights[id], .7); near(c.getState().blushWeight, 0);
    near(Object.values(c.getState().poseWeights).reduce((a, b) => a + b, 0), 1);
    c.setIntensity(0); c.update(.3); assert.equal(c.getState().poseWeights.neutral, 1);
    c.setIntensity(1); c.update(.3); assert.equal(c.getState().poseWeights[id], 1);
  });

  test(`companion ${id}: ordinary automatic blink remains enabled`, () => {
    const c = new ExpressionController({ blinkInterval: [.4, .4] });
    c.setExpression(id); c.update(.3);
    let max = 0;
    for (let n = 0; n < 300; n++) { c.update(.01); max = Math.max(max, c.getState().blinkWeight); }
    assert.ok(max > .8, 'New open-eyed emotion incorrectly suppresses blink');
  });
}

for (const id of bodies) {
  test(`companion ${id}: native finite phases, repeat idempotency and continuous idle`, () => {
    assert.ok(POSTURE_IDS.includes(id));
    const c = controller(); c.update(4); assert.equal(c.request(id), true);
    c.update(.2); const entering = c.getState();
    c.request(id); assert.deepEqual(c.getState(), entering);
    c.update(.5); assert.equal(c.getState().bodyStage, 'hold'); near(c.getState().stageTime, .1);
    c.update(6); assert.equal(c.getState().bodyStage, 'hold'); near(c.getState().stageTime, .1);
    const holding = c.getState(); c.request(id); assert.deepEqual(c.getState(), holding);
    c.request('idle'); assert.equal(c.getState().bodyStage, 'exit'); c.update(.4);
    assert.equal(c.getState().activePosture, 'idle'); near(c.getState().idleTime, 11.1);
  });

  test(`companion ${id}: prayer owns the face until its actual exit, then restores newest request`, () => {
    const c = controller(), f = new PostureFaceController(), e = new ExpressionController();
    e.setExpression('shy'); e.update(.3);
    c.request('pray'); c.update(.7); f.update(.3, c.getState());
    e.setExpression('playful'); e.setIntensity(.4); e.update(.3);
    c.request(id); f.update(.1, c.getState());
    assert.equal(c.getState().activePosture, 'pray'); assert.equal(f.weight, 1);
    assert.equal(f.compose(e.getState(), c.getState()).canWink, false);
    c.update(.4); f.update(.1, c.getState()); near(f.weight, .5);
    e.setExpression('happy'); e.update(.3);
    f.update(.1, c.getState()); assert.equal(f.weight, 0);
    const result = f.compose(e.getState(), c.getState());
    assert.equal(result.postureFaceLocked, false); assert.equal(result.canWink, true);
    near(result.poseWeights.happy, .4); assert.equal(result.blushWeight, 0);
    c.update(.7); f.update(.3, c.getState()); assert.equal(f.weight, 0);
  });
}

test('companion rapid requests finish the current finite stages and follow only the latest destination', () => {
  const c = controller(); c.request('worry'); c.update(.1);
  c.request('think'); c.request('cover_mouth'); c.request('talk');
  assert.equal(c.getState().activePosture, 'worry'); assert.equal(c.getState().posture, 'talk');
  c.update(.5); assert.equal(c.getState().bodyStage, 'exit');
  c.update(.4); assert.equal(c.getState().activePosture, 'talk');
  c.update(.2); c.request('worry'); c.update(1.1 - c.getState().stageTime);
  assert.equal(c.getState().activePosture, 'worry'); assert.equal(c.getState().bodyStage, 'enter');
  c.request('cover_mouth'); c.update(8);
  assert.equal(c.getState().activePosture, 'cover_mouth'); assert.equal(c.getState().bodyStage, 'hold');
});

test('legacy body resources reject all unavailable new IDs without changing state', () => {
  const c = new PostureController(def); const before = c.getState();
  for (const id of bodies) { assert.equal(c.request(id), false); assert.deepEqual(c.getState(), before); }
});

test('supported companion expression/posture event combinations validate atomically', () => {
  for (const expression of faces) for (const posture of bodies) {
    const calls = [], handlers = { setExpression: v => calls.push(['face', v]), setPosture: v => calls.push(['body', v]), triggerWink: () => calls.push(['wink']) };
    dispatchPerformanceEvent({ expression, posture, gesture: 'wink' }, handlers);
    assert.deepEqual(calls, [['face', expression], ['body', posture], ['wink']]);
    calls.length = 0;
    assert.throws(() => dispatchPerformanceEvent({ expression, posture: 'back_hands', gesture: 'wink' }, handlers), /posture/);
    assert.deepEqual(calls, []);
    assert.throws(() => dispatchPerformanceEvent({ expression, posture, gesture: 'bow' }, handlers));
    assert.deepEqual(calls, []);
    assert.throws(() => dispatchPerformanceEvent({ expression, posture, duration: 3 }, handlers));
    assert.deepEqual(calls, []);
  }
  assert.deepEqual(parsePerformanceEvent({ posture: 'cover_mouth' }), { posture: 'cover_mouth' });
  assert.throws(() => parsePerformanceEvent({ expression: 'open_smile' }));
  for (const bad of ['constructor', '__proto__', 'body_cover_mouth_hold']) assert.throws(() => parsePerformanceEvent({ posture: bad }));
});

test('new body families preserve exact face mask, pose snapshots, and old sampling', () => {
  const root = new THREE.Group(); root.name = 'Scene';
  for (const name of ['Wrist_L', 'Wrist_R', 'joint_face']) { const node = new THREE.Bone(); node.name = name; root.add(node); }
  const make = (name, t, x) => new THREE.AnimationClip(name, t, [
    new THREE.VectorKeyframeTrack('Wrist_L.position', [0, t], [x, 0, 0, x + .1, .1, 0]),
    new THREE.VectorKeyframeTrack('Wrist_R.position', [0, t], [-x, 0, 0, -x - .1, .1, 0]),
    new THREE.VectorKeyframeTrack('joint_face.position', [0, t], [9, 9, 9, 8, 8, 8]),
  ]);
  const clips = [make('idle', 2, 0)], postures = {};
  for (const [i, id] of ['pray', ...bodies].entries()) {
    postures[id] = {};
    for (const stage of stages) { const name = `${id}_${stage}`; postures[id][stage] = name; clips.push(make(name, .6, i + 1)); }
  }
  const a = createBodyAnimator(root, clips, { faceBoneNames: ['joint_face'], animations: { idle: 'idle', postures } });
  for (const id of bodies) {
    const before = root.getObjectByName('Wrist_L').position.clone();
    a.setPosture(id); a.update(0); near(before.distanceTo(root.getObjectByName('Wrist_L').position), 0);
    a.update(2); assert.equal(a.getState().activePosture, id);
    near(root.getObjectByName('joint_face').position.length(), 0);
    assert.ok(root.getObjectByName('Wrist_L').position.x > 1);
    const paused = a.getState(); a.update(0); assert.deepEqual(a.getState(), paused);
  }
  a.setPosture('idle'); a.update(2); assert.equal(a.getState().activePosture, 'idle');
});

function firstBlinkDuration(id, intensity = 1) {
  const c = new ExpressionController({ blinkInterval: [.1, .1], blinkDuration: .2 });
  c.setAutoBlink(false); c.setExpression(id); c.setIntensity(intensity); c.update(.3); c.setAutoBlink(true);
  let start = null;
  for (let i = 0; i < 1500; i++) {
    c.update(.001); const s = c.getState();
    if (s.blinkPhase !== null && start === null) start = s.elapsed;
    else if (s.blinkPhase === null && start !== null) return s.elapsed - start;
  }
  throw new Error('Blink did not complete');
}

test('sleepy slows the native blink phase continuously by amplitude, not the expression or Wink clocks', () => {
  const ordinary = firstBlinkDuration('neutral'); near(ordinary, .2, .002);
  for (const amplitude of [0, .4, 1]) near(firstBlinkDuration('sleepy', amplitude), ordinary * (1 + (SLEEPY_BLINK_SLOWDOWN - 1) * amplitude), .003);
  for (const id of EXPRESSION_IDS.filter(id => id !== 'sleepy')) near(firstBlinkDuration(id), ordinary, .002);
});

test('sleepy phase does not jump backward or restart when the requested expression changes', () => {
  const c = new ExpressionController({ blinkInterval: [.1, .1], blinkDuration: .2 });
  c.setAutoBlink(false); c.setExpression('sleepy'); c.update(.3); c.setAutoBlink(true); c.update(.15);
  let prior = c.getState().blinkPhase; assert.ok(prior > 0 && prior < 1);
  c.setExpression('playful'); c.update(0); near(c.getState().blinkPhase, prior);
  for (let i = 0; i < 80; i++) {
    c.update(.005); const s = c.getState();
    if (s.blinkPhase === null) break;
    assert.ok(s.blinkPhase >= prior && s.blinkPhase - prior <= .005 / .2 + 1e-12); prior = s.blinkPhase;
  }
  c.update(.4); near(c.getState().blinkTimeScale, 1);
});

test('sleepy blink pause, suspension, disabling and re-enable retain ordinary safety semantics', () => {
  const c = new ExpressionController({ blinkInterval: [.1, .1] });
  c.setAutoBlink(false); c.setExpression('sleepy'); c.update(.3); c.setAutoBlink(true); c.update(.2);
  assert.ok(c.getState().blinkPhase > 0);
  c.setPaused(true); const paused = c.getState(); c.update(100); assert.deepEqual(c.getState(), paused);
  c.setPaused(false); c.setSuspended(true); const hidden = c.getState(); c.update(100); assert.deepEqual(c.getState(), hidden);
  c.setSuspended(false); c.setAutoBlink(false); assert.equal(c.getState().blinkPhase, null); assert.equal(c.getState().blinkWeight, 0);
  c.setAutoBlink(true); assert.equal(c.getState().blinkPhase, null); c.update(.11); assert.ok(c.getState().blinkPhase > 0);
});

test('sleepy keeps the exact existing Wink timing and recovers the newest face and amplitude', () => {
  const c = new ExpressionController(); c.setExpression('sleepy'); c.update(.3);
  c.triggerWink(); c.update(.14); assert.equal(c.getState().winkWeight, 1); assert.equal(c.getState().blinkPhase, null);
  c.setExpression('happy'); c.setIntensity(.4); c.update(.19); assert.equal(c.getState().winkWeight, 1);
  c.update(.27 + 1e-12); assert.equal(c.getState().gesture, null); near(c.getState().poseWeights.happy, .4);
  near(c.getState().blinkTimeScale, 1); assert.equal(c.getState().blushWeight, 0);
});

test('sparse companion bodies retain continuous idle channels, with exact observable coverage and no face writes', () => {
  const root = new THREE.Group(); root.name = 'Scene';
  for (const name of ['Wrist_R', 'HairL_00_JNT', 'joint_face']) { const node = new THREE.Bone(); node.name = name; root.add(node); }
  const idle = new THREE.AnimationClip('idle', 2, [
    new THREE.VectorKeyframeTrack('Wrist_R.position', [0, 2], [0, 0, 0, .2, 0, 0]),
    new THREE.VectorKeyframeTrack('HairL_00_JNT.position', [0, 2], [0, 0, 0, 2, 0, 0]),
    new THREE.QuaternionKeyframeTrack('HairL_00_JNT.quaternion', [0, 2], [0, 0, 0, 2, 0, 0, 0, 2]),
    new THREE.VectorKeyframeTrack('joint_face.position', [0, 2], [9, 9, 9, 8, 8, 8]),
  ]);
  const clips = [idle], postures = {};
  for (const [i, id] of ['pray', ...bodies].entries()) {
    postures[id] = {};
    for (const stage of stages) {
      const name = `${id}_${stage}`; postures[id][stage] = name;
      const tracks = [new THREE.VectorKeyframeTrack('Wrist_R.position', [0, .6], [i + 1, 0, 0, i + 1.1, 0, 0])];
      if (id === 'pray') tracks.push(new THREE.VectorKeyframeTrack('HairL_00_JNT.position', [0, .6], [9, 0, 0, 9.1, 0, 0]));
      clips.push(new THREE.AnimationClip(name, .6, tracks));
    }
  }
  const a = createBodyAnimator(root, clips, { faceBoneNames: ['joint_face'], animations: { idle: 'idle', postures } });
  for (const id of bodies) {
    const diag = a.diagnostics.postureClips[`${id}:hold`]; assert.equal(diag.bodyTracks, 1); assert.equal(diag.idleFallbackTracks, 2); assert.deepEqual(diag.drivenBoneNames, ['Wrist_R']);
    a.setPosture(id); a.update(2.21); const s = a.getState(); assert.equal(s.bodyStage, 'hold');
    near(root.getObjectByName('HairL_00_JNT').position.x, s.idleTime % 2, 1e-6);
    near(root.getObjectByName('HairL_00_JNT').quaternion.w, 1);
    near(root.getObjectByName('joint_face').position.length(), 0);
    assert.equal(s.bodyIdleFallbackTrackCount, 2); near(s.bodyIdleFallbackMaxError, 0, 1e-6);
    const q = root.getObjectByName('Wrist_R').position.clone(); a.update(0); near(q.distanceTo(root.getObjectByName('Wrist_R').position), 0);
  }
  a.setPosture('pray'); a.update(3); assert.ok(root.getObjectByName('HairL_00_JNT').position.x > 9);
  a.setPosture('cover_mouth'); a.update(3); const s = a.getState(); near(root.getObjectByName('HairL_00_JNT').position.x, s.idleTime % 2, 1e-6);
  near(s.bodyIdleFallbackMaxError, 0, 1e-6);
});
