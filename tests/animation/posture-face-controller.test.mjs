import test from 'node:test';
import assert from 'node:assert/strict';
import { ExpressionController } from '../../src/animation/expression-controller.js';
import { PostureFaceController } from '../../src/animation/posture-face-controller.js';

const idle = { posture: 'idle', bodyStage: 'idle' };
const enter = { posture: 'pray', bodyStage: 'enter' };
const hold = { posture: 'pray', bodyStage: 'hold' };
const exit = { posture: 'idle', bodyStage: 'exit' };
const near = (a, b, e = 1e-10) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
function setup(expression = 'neutral') {
  const base = new ExpressionController({ blinkInterval: [.1, .1], blinkDuration: .2, blinkProfile: [0, 1, 0], random: () => 0 });
  base.setExpression(expression); base.update(.3);
  return { base, overlay: new PostureFaceController() };
}
function valid(state) {
  near(Object.values(state.poseWeights).reduce((a, b) => a + b, 0), 1);
  for (const weight of Object.values(state.poseWeights)) assert.ok(weight >= 0 && weight <= 1 && Number.isFinite(weight));
}

test('prayer owns a non-selectable dedicated face independently of closed_smile', () => {
  const { base, overlay } = setup('closed_smile');
  assert.equal(base.setExpression('pray_closed'), false);
  overlay.update(.21, enter);
  const state = overlay.compose(base.getState(), hold);
  assert.equal(state.poseWeights.pray_closed, 1);
  assert.equal(state.poseWeights.closed_smile, 0);
  assert.equal(state.effectiveExpression, 'pray_closed');
  assert.equal(state.requestedExpression, 'closed_smile');
  valid(state);
});

test('face lock is immediate as a request but no animation time elapses while paused', () => {
  const { base, overlay } = setup('gentle');
  overlay.update(0, enter);
  assert.equal(overlay.weight, 0);
  assert.equal(overlay.compose(base.getState(), enter).canWink, false);
  for (let i = 0; i < 50; i++) overlay.update(0, enter);
  assert.equal(overlay.weight, 0);
  overlay.update(.1, enter);
  near(overlay.weight, .5);
  valid(overlay.compose(base.getState(), enter));
});

test('hold and exit keep source closed face despite blink, Wink and zero expression intensity', () => {
  const { base, overlay } = setup('shy');
  base.setIntensity(0); base.update(.3); base.triggerWink(); base.update(.2);
  overlay.update(.21, hold);
  for (const body of [hold, exit]) {
    overlay.update(.5, body);
    const state = overlay.compose(base.getState(), body);
    assert.equal(state.poseWeights.pray_closed, 1);
    assert.equal(state.poseWeights.wink, 0);
    assert.equal(state.winkWeight, 0);
    assert.equal(state.blinkWeight, 0);
    assert.equal(state.blushWeight, 0);
    assert.equal(state.gesture, null);
    assert.equal(state.canWink, false);
    valid(state);
  }
});

test('latest requested emotion is queued under the posture and restored after exit', () => {
  const { base, overlay } = setup('gentle');
  overlay.update(.21, hold);
  base.setExpression('closed_smile'); base.update(.3);
  base.setExpression('sad'); base.update(.3);
  assert.equal(overlay.compose(base.getState(), hold).poseWeights.sad, 0);
  overlay.update(.1, idle);
  const half = overlay.compose(base.getState(), idle);
  near(half.poseWeights.pray_closed, .5); near(half.poseWeights.sad, .5); valid(half);
  assert.equal(half.canWink, false);
  overlay.update(.11, idle);
  const restored = overlay.compose(base.getState(), idle);
  assert.equal(restored.poseWeights.sad, 1); assert.equal(restored.poseWeights.pray_closed, 0);
  assert.equal(restored.canWink, true); assert.equal(restored.effectiveExpression, 'sad');
});

test('rapid exit-to-enter never flashes open and fade-out reversal is continuous', () => {
  const { base, overlay } = setup();
  overlay.update(.21, hold);
  overlay.update(.2, exit); overlay.update(.01, enter);
  assert.equal(overlay.weight, 1);
  overlay.update(.1, idle);
  const before = overlay.weight;
  overlay.update(0, enter);
  assert.equal(overlay.weight, before);
  overlay.update(.21, enter);
  assert.equal(overlay.weight, 1);
  valid(overlay.compose(base.getState(), enter));
});

test('effective blush and blink fade with the posture override, never latch', () => {
  const { base, overlay } = setup('shy');
  overlay.update(.1, enter);
  const half = overlay.compose(base.getState(), enter);
  near(half.blushWeight, .5); valid(half);
  overlay.update(.11, hold);
  assert.equal(overlay.compose(base.getState(), hold).blushWeight, 0);
  overlay.update(.21, idle);
  assert.equal(overlay.compose(base.getState(), idle).blushWeight, 1);
});

test('invalid time does not advance the override weight, huge finite time reaches endpoint', () => {
  const { overlay } = setup();
  overlay.update(.1, enter);
  for (const dt of [NaN, Infinity, -1, 0, undefined]) { overlay.update(dt, enter); near(overlay.weight, .5); }
  overlay.update(Number.MAX_VALUE, enter); assert.equal(overlay.weight, 1);
  overlay.update(Number.MAX_VALUE, idle); assert.equal(overlay.weight, 0);
});

test('only verified pose id and finite positive blend durations are accepted', () => {
  for (const poseId of ['closed_smile', '__proto__', null]) assert.throws(() => new PostureFaceController({ poseId }));
  for (const duration of [0, -1, Infinity, NaN, '0.2']) {
    assert.throws(() => new PostureFaceController({ fadeIn: duration }));
    assert.throws(() => new PostureFaceController({ fadeOut: duration }));
  }
});
