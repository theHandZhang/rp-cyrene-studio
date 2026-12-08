import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ExpressionController, EXPRESSION_IDS } from '../../src/animation/expression-controller.js';
import { PostureController, POSTURE_IDS } from '../../src/animation/posture-controller.js';
import { PostureFaceController } from '../../src/animation/posture-face-controller.js';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { dispatchPerformanceEvent, parsePerformanceEvent } from '../../src/animation/performance-event.js';

const faces = ['aggrieved', 'awkward', 'serious'];
const bodies = ['hold_arm', 'spread', 'chest'];
const stages = ['enter', 'hold', 'exit'];
const def = { enterDuration: .6, holdDuration: 1.5, exitDuration: .4 };
const controller = () => new PostureController({ postures: Object.fromEntries(['pray', 'think', 'akimbo', ...bodies].map(id => [id, def]).concat([['talk', { onceDuration: 1.1 }]])) });
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

for (const id of faces) {
  test(`dialogue ${id}: amplitude, normalization, latest-target Wink recovery and no blush`, () => {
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

  test(`dialogue ${id}: ordinary automatic blink remains enabled`, () => {
    const c = new ExpressionController({ blinkInterval: [.4, .4] });
    c.setExpression(id); c.update(.3);
    let max = 0;
    for (let n = 0; n < 300; n++) { c.update(.01); max = Math.max(max, c.getState().blinkWeight); }
    assert.ok(max > .8, 'New open-eyed emotion incorrectly suppresses blink');
  });
}

for (const id of bodies) {
  test(`dialogue ${id}: native finite phases, repeat idempotency and continuous idle`, () => {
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

  test(`dialogue ${id}: prayer owns the face until its actual exit, then restores newest request`, () => {
    const c = controller(), f = new PostureFaceController(), e = new ExpressionController();
    e.setExpression('shy'); e.update(.3);
    c.request('pray'); c.update(.7); f.update(.3, c.getState());
    e.setExpression('aggrieved'); e.setIntensity(.4); e.update(.3);
    c.request(id); f.update(.1, c.getState());
    assert.equal(c.getState().activePosture, 'pray'); assert.equal(f.weight, 1);
    assert.equal(f.compose(e.getState(), c.getState()).canWink, false);
    c.update(.4); f.update(.1, c.getState()); near(f.weight, .5);
    e.setExpression('awkward'); e.update(.3);
    f.update(.1, c.getState()); assert.equal(f.weight, 0);
    const result = f.compose(e.getState(), c.getState());
    assert.equal(result.postureFaceLocked, false); assert.equal(result.canWink, true);
    near(result.poseWeights.awkward, .4); assert.equal(result.blushWeight, 0);
    c.update(.7); f.update(.3, c.getState()); assert.equal(f.weight, 0);
  });
}

test('dialogue rapid requests finish the current finite stages and follow only the latest destination', () => {
  const c = controller(); c.request('hold_arm'); c.update(.1);
  c.request('spread'); c.request('chest'); c.request('talk');
  assert.equal(c.getState().activePosture, 'hold_arm'); assert.equal(c.getState().posture, 'talk');
  c.update(.5); assert.equal(c.getState().bodyStage, 'exit');
  c.update(.4); assert.equal(c.getState().activePosture, 'talk');
  c.update(.2); c.request('spread'); c.update(1.1 - c.getState().stageTime);
  assert.equal(c.getState().activePosture, 'spread'); assert.equal(c.getState().bodyStage, 'enter');
  c.request('chest'); c.update(8);
  assert.equal(c.getState().activePosture, 'chest'); assert.equal(c.getState().bodyStage, 'hold');
});

test('legacy body resources reject all unavailable new IDs without changing state', () => {
  const c = new PostureController(def); const before = c.getState();
  for (const id of bodies) { assert.equal(c.request(id), false); assert.deepEqual(c.getState(), before); }
});

test('all nine new expression/posture event combinations validate atomically', () => {
  for (const expression of faces) for (const posture of bodies) {
    const calls = [], handlers = { setExpression: v => calls.push(['face', v]), setPosture: v => calls.push(['body', v]), triggerWink: () => calls.push(['wink']) };
    dispatchPerformanceEvent({ expression, posture, gesture: 'wink' }, handlers);
    assert.deepEqual(calls, [['face', expression], ['body', posture], ['wink']]);
    calls.length = 0;
    assert.throws(() => dispatchPerformanceEvent({ expression, posture, gesture: 'bow' }, handlers));
    assert.deepEqual(calls, []);
    assert.throws(() => dispatchPerformanceEvent({ expression, posture, duration: 3 }, handlers));
    assert.deepEqual(calls, []);
  }
  assert.deepEqual(parsePerformanceEvent({ posture: 'chest' }), { posture: 'chest' });
  assert.deepEqual(parsePerformanceEvent({ expression: 'awkward' }), { expression: 'awkward' });
  for (const bad of ['constructor', '__proto__', 'body_chest_hold']) assert.throws(() => parsePerformanceEvent({ posture: bad }));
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
