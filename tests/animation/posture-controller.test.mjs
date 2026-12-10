import test from 'node:test';
import assert from 'node:assert/strict';
import { PostureController, POSTURE_IDS, BODY_STAGES } from '../../src/animation/posture-controller.js';

const durations = Object.freeze({ enterDuration: 1, holdDuration: 2, exitDuration: 0.75 });
const create = (options = {}) => new PostureController({ ...durations, ...options });
const near = (a, b, epsilon = 1e-9) => assert.ok(Math.abs(a - b) <= epsilon, `${a} != ${b}`);
function valid(state) {
  assert.ok(POSTURE_IDS.includes(state.posture));
  assert.ok(BODY_STAGES.includes(state.bodyStage));
  for (const key of ['stageTime', 'previousTime', 'idleTime', 'blendProgress', 'transitionId']) {
    assert.ok(Number.isFinite(state[key]) && state[key] >= 0, `${key}: ${state[key]}`);
  }
  assert.ok(state.blendProgress <= 1);
  assert.equal(typeof state.bodyTransitioning, 'boolean');
}

test('posture starts at continuous natural idle and rejects unknown IDs atomically', () => {
  const controller = create();
  assert.deepEqual(controller.getState(), {
    posture: 'idle', activePosture: 'idle', bodyStage: 'idle', stageTime: 0, bodyTransitioning: false,
    actionSample: false, actionSampleTime: null,
    previousStage: null, previousPosture: null, previousTime: 0, blendProgress: 1, blendDuration: 0.2,
    transitionId: 0, idleTime: 0,
  });
  controller.update(8);
  const before = controller.getState();
  for (const id of ['neutral', 'wink', 'toString', '__proto__', 'Pray', '', null, undefined, {}, 0]) {
    assert.equal(controller.request(id), false);
    assert.equal(controller.setPosture(id), false);
    assert.deepEqual(controller.getState(), before);
  }
  assert.equal(before.stageTime, 8);
  assert.equal(before.idleTime, 8);
});

test('enter plays completely, hold loops, then exit returns to uninterrupted idle time', () => {
  const controller = create();
  controller.update(3);
  assert.equal(controller.setPosture('pray'), true);
  let state = controller.getState();
  assert.equal(state.posture, 'pray');
  assert.equal(state.bodyStage, 'enter');
  assert.equal(state.stageTime, 0);
  assert.equal(state.previousStage, 'idle');
  assert.equal(state.previousTime, 3);
  assert.equal(state.blendProgress, 0);
  assert.equal(state.transitionId, 1);
  assert.equal(state.bodyTransitioning, true);
  state = controller.update(1);
  assert.equal(state.bodyStage, 'hold');
  assert.equal(state.stageTime, 0);
  assert.equal(state.previousStage, 'enter');
  assert.equal(state.previousTime, 1);
  assert.equal(state.transitionId, 2);
  state = controller.update(6.5);
  assert.equal(state.bodyStage, 'hold');
  near(state.stageTime, 0.5);
  assert.equal(state.bodyTransitioning, false);
  assert.equal(state.transitionId, 2);
  controller.setPosture('idle');
  state = controller.getState();
  assert.equal(state.posture, 'idle');
  assert.equal(state.bodyStage, 'exit');
  assert.equal(state.previousStage, 'hold');
  near(state.previousTime, 0.5);
  state = controller.update(0.75);
  assert.equal(state.bodyStage, 'idle');
  near(state.stageTime, 11.25);
  near(state.idleTime, 11.25);
  assert.equal(state.previousStage, 'exit');
  state = controller.update(0.2);
  near(state.stageTime, 11.45);
  assert.equal(state.bodyTransitioning, false);
  assert.equal(state.previousStage, null);
  assert.equal(state.blendProgress, 1);
});

test('idle requested during entry changes target immediately but never truncates entry', () => {
  const controller = create();
  controller.request('pray');
  controller.update(0.25);
  controller.request('idle');
  let state = controller.getState();
  assert.equal(state.posture, 'idle');
  assert.equal(state.bodyStage, 'enter');
  near(state.stageTime, 0.25);
  assert.equal(state.transitionId, 1);
  state = controller.update(0.75);
  assert.equal(state.bodyStage, 'exit');
  assert.equal(state.stageTime, 0);
  assert.equal(state.previousStage, 'enter');
  assert.equal(state.previousTime, 1);
  state = controller.update(0.95);
  assert.equal(state.bodyStage, 'idle');
  assert.equal(state.posture, 'idle');
  assert.equal(state.bodyTransitioning, false);
  near(state.idleTime, 1.95);
});

test('latest pray request during entry wins without restarting or detouring through exit', () => {
  const controller = create();
  controller.request('pray');
  controller.update(0.3);
  controller.request('idle');
  controller.request('pray');
  assert.equal(controller.getState().transitionId, 1);
  near(controller.getState().stageTime, 0.3);
  const state = controller.update(0.7);
  assert.equal(state.bodyStage, 'hold');
  assert.equal(state.posture, 'pray');
  assert.equal(state.transitionId, 2);
});

test('pray requested during exit waits for its endpoint before entering again', () => {
  const controller = create();
  controller.request('pray');
  controller.update(1.4);
  controller.request('idle');
  controller.update(0.25);
  controller.request('pray');
  let state = controller.getState();
  assert.equal(state.posture, 'pray');
  assert.equal(state.bodyStage, 'exit');
  near(state.stageTime, 0.25);
  assert.equal(state.transitionId, 3);
  state = controller.update(0.5);
  assert.equal(state.bodyStage, 'enter');
  assert.equal(state.stageTime, 0);
  assert.equal(state.previousStage, 'exit');
  near(state.previousTime, 0.75);
  assert.equal(state.transitionId, 4);
  state = controller.update(1.4);
  assert.equal(state.bodyStage, 'hold');
  assert.equal(state.posture, 'pray');
  near(state.stageTime, 0.4);
  assert.equal(state.transitionId, 5);
});

test('rapid reversal during exit retains only latest target and never jumps hand stages', () => {
  const controller = create();
  controller.request('pray');
  controller.update(1);
  controller.request('idle');
  controller.update(0.1);
  controller.request('pray');
  controller.request('idle');
  controller.request('pray');
  controller.request('idle');
  assert.equal(controller.getState().bodyStage, 'exit');
  assert.equal(controller.getState().transitionId, 3);
  const state = controller.update(1);
  assert.equal(state.bodyStage, 'idle');
  assert.equal(state.posture, 'idle');
  assert.equal(state.transitionId, 4);
});

test('duplicate requests in every stage are idempotent and do not reset clips or blends', () => {
  const controller = create();
  const repeat = (id) => {
    const before = controller.getState();
    for (let i = 0; i < 20; i++) {
      assert.equal(controller.request(id), true);
      assert.equal(controller.setPosture(id), true);
      assert.deepEqual(controller.getState(), before);
    }
  };
  controller.update(0.8);
  repeat('idle');
  controller.request('pray');
  controller.update(0.1);
  repeat('pray');
  controller.update(1.2);
  repeat('pray');
  controller.request('idle');
  controller.update(0.1);
  repeat('idle');
  controller.request('pray');
  repeat('pray');
});

test('outgoing sampling advances, clamps finite clips, and loops the hold source', () => {
  const controller = create({ blendDuration: 0.4 });
  controller.update(2);
  controller.request('pray');
  let state = controller.update(0.1);
  near(state.previousTime, 2.1);
  near(state.blendProgress, 0.25);
  near(state.stageTime, 0.1);
  controller.update(0.9);
  state = controller.update(0.1);
  assert.equal(state.previousStage, 'enter');
  near(state.previousTime, 1);
  near(state.blendProgress, 0.25);
  controller.update(1.8);
  controller.request('idle');
  state = controller.update(0.2);
  assert.equal(state.previousStage, 'hold');
  near(state.previousTime, 0.1);
  near(state.stageTime, 0.2);
  near(state.blendProgress, 0.5);
});

test('transition IDs identify interrupted blends so rendering can snapshot the actual pose', () => {
  const controller = create({ blendDuration: 0.5 });
  controller.request('pray');
  controller.update(1.05);
  const hold = controller.getState();
  assert.equal(hold.bodyStage, 'hold');
  near(hold.blendProgress, 0.1);
  controller.request('idle');
  const exit = controller.getState();
  assert.equal(exit.transitionId, hold.transitionId + 1);
  assert.equal(exit.previousStage, 'hold');
  near(exit.previousTime, 0.05);
  assert.equal(exit.blendProgress, 0);
  assert.equal(exit.bodyTransitioning, true);
});

test('large deltas cross all necessary boundaries without discarding the target', () => {
  const controller = create();
  controller.request('pray');
  let state = controller.update(1001.25);
  assert.equal(state.bodyStage, 'hold');
  near(state.stageTime, 0.25);
  assert.equal(state.transitionId, 2);
  controller.request('idle');
  controller.update(0.125);
  controller.request('pray');
  state = controller.update(1e12);
  assert.equal(state.bodyStage, 'hold');
  assert.equal(state.posture, 'pray');
  near(state.stageTime, (1e12 - 0.625 - 1) % 2);
  assert.equal(state.transitionId, 5);
  valid(state);
  controller.request('idle');
  state = controller.update(1e12);
  assert.equal(state.bodyStage, 'idle');
  assert.equal(state.posture, 'idle');
  assert.equal(state.bodyTransitioning, false);
  valid(state);
});

test('a huge delta during a cancelled entry reaches idle rather than deadlocking', () => {
  const controller = create();
  controller.request('pray');
  controller.update(0.1);
  controller.request('idle');
  const state = controller.update(100);
  assert.equal(state.bodyStage, 'idle');
  assert.equal(state.posture, 'idle');
  assert.equal(state.transitionId, 3);
  near(state.stageTime, 100.1);
  valid(state);
});

test('finite extreme deltas keep all sampling clocks finite and loop hold in constant time', () => {
  const controller = create();
  controller.request('pray');
  for (let i = 0; i < 3; i++) {
    const state = controller.update(Number.MAX_VALUE);
    assert.equal(state.bodyStage, 'hold');
    assert.equal(state.posture, 'pray');
    assert.ok(state.stageTime < durations.holdDuration);
    valid(state);
  }
  controller.request('idle');
  valid(controller.update(Number.MAX_VALUE));
  assert.equal(controller.getState().bodyStage, 'idle');
});

test('zero blend duration is supported while stage-boundary safety is unchanged', () => {
  const controller = create({ blendDuration: 0 });
  controller.request('pray');
  let state = controller.getState();
  assert.equal(state.previousStage, null);
  assert.equal(state.blendProgress, 1);
  assert.equal(state.bodyTransitioning, true);
  state = controller.update(1);
  assert.equal(state.bodyStage, 'hold');
  assert.equal(state.bodyTransitioning, false);
  controller.request('idle');
  state = controller.update(0.75);
  assert.equal(state.bodyStage, 'idle');
  assert.equal(state.bodyTransitioning, false);
});

test('state only advances on an explicit valid update, suitable for pause and hidden tabs', () => {
  const controller = create();
  controller.request('pray');
  controller.update(0.08);
  const before = controller.getState();
  for (const dt of [NaN, Infinity, -Infinity, -1, 0, undefined, null, '1', {}, []]) {
    assert.deepEqual(controller.update(dt), before);
  }
  for (let i = 0; i < 10; i++) assert.deepEqual(controller.getState(), before);
  const resumed = controller.update(0.01);
  near(resumed.stageTime, 0.09);
  near(resumed.idleTime, 0.09);
});

test('snapshot mutation cannot change the controller state', () => {
  const controller = create();
  controller.request('pray');
  const snapshot = controller.getState();
  snapshot.posture = 'idle';
  snapshot.bodyStage = 'exit';
  snapshot.stageTime = 999;
  assert.equal(controller.getState().posture, 'pray');
  assert.equal(controller.getState().bodyStage, 'enter');
  assert.equal(controller.getState().stageTime, 0);
});

test('constructor rejects missing or invalid real clip durations and invalid blend duration', () => {
  assert.throws(() => new PostureController(), RangeError);
  assert.throws(() => new PostureController({}), RangeError);
  for (const key of ['enterDuration', 'holdDuration', 'exitDuration']) {
    for (const value of [undefined, null, 0, -1, NaN, Infinity, -Infinity, '1', {}]) {
      assert.throws(() => create({ [key]: value }), RangeError, `${key}=${String(value)}`);
    }
  }
  for (const value of [null, -1, NaN, Infinity, -Infinity, '0.2', {}]) {
    assert.throws(() => create({ blendDuration: value }), RangeError);
  }
  assert.equal(create().getState().blendDuration, 0.2);
  assert.equal(create({ blendDuration: 0 }).getState().blendDuration, 0);
});

test('switching between verified hand postures finishes each entry and exit on its own clock', () => {
  const legacy = create();
  const ids = ['wave', 'shy_hands', 'reach_out', 'cheek_rest', 'shush', 'heart_chest', 'hug_self', 'skirt_lift'];
  for (const id of ids) assert.equal(legacy.setPosture(id), false);

  const controller = new PostureController({ postures: Object.fromEntries(ids.map(id => [id, durations])) });
  assert.equal(controller.setPosture('wave'), true);
  controller.update(.5);
  assert.equal(controller.setPosture('shy_hands'), true);
  let s = controller.update(.5);
  assert.equal(s.activePosture, 'wave');
  assert.equal(s.bodyStage, 'exit');
  s = controller.update(durations.exitDuration);
  assert.equal(s.activePosture, 'shy_hands');
  assert.equal(s.bodyStage, 'enter');
  s = controller.update(durations.enterDuration + 2 * durations.holdDuration + .25);
  assert.equal(s.bodyStage, 'hold');
  assert.equal(s.actionSample, false);
  near(s.stageTime, .25);
  assert.equal(controller.setPostureSample('shy_hands'), false);
  assert.equal(controller.setPosture('shy_hands'), true);
  assert.deepEqual(controller.getState(), s);
  for (const id of ids.slice(2)) {
    assert.equal(controller.setPosture(id), true);
    assert.equal(controller.getState().bodyStage, 'exit');
    s = controller.update(durations.exitDuration);
    assert.equal(s.activePosture, id);
    assert.equal(s.bodyStage, 'enter');
    assert.equal(controller.setPostureSample(id), false);
    assert.equal(controller.update(durations.enterDuration).bodyStage, 'hold');
  }
  assert.equal(controller.setPosture('idle'), true);
  assert.equal(controller.update(durations.exitDuration).bodyStage, 'idle');
});
