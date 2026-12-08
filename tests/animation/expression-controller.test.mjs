import test from 'node:test';
import assert from 'node:assert/strict';
import { ExpressionController, EXPRESSION_IDS, POSE_IDS, WINK_TIMING } from '../../src/animation/expression-controller.js';

const near = (a, b, epsilon = 1e-10) => assert.ok(Math.abs(a - b) <= epsilon, `${a} != ${b}`);
function advance(controller, seconds, step = 1 / 120) {
  let state;
  for (let time = 0; time < seconds; time += step) state = controller.update(Math.min(step, seconds - time));
  return state ?? controller.getState();
}
function validWeights(state) {
  near(Object.values(state.poseWeights).reduce((sum, value) => sum + value, 0), 1);
  for (const value of Object.values(state.poseWeights)) assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
}

test('neutral is default; only the explicit hold-expression enum is accepted', () => {
  const controller = new ExpressionController();
  assert.equal(controller.getState().expression, 'neutral');
  assert.equal(controller.getState().poseWeights.neutral, 1);
  for (const id of ['toString', '__proto__', 'wink', 'blinkClosed', null, {}, 'Happy']) assert.equal(controller.setExpression(id), false);
  assert.equal(controller.getState().expression, 'neutral');
  for (const id of EXPRESSION_IDS) assert.equal(controller.setExpression(id), true);
});

test('every held expression has an indefinite, exact normalized endpoint', () => {
  const controller = new ExpressionController();
  controller.setAutoBlink(false);
  for (const id of EXPRESSION_IDS) {
    controller.setExpression(id);
    const state = advance(controller, 1);
    assert.equal(state.poseWeights[id], 1);
    assert.equal(advance(controller, 4).poseWeights[id], 1);
    validWeights(state);
  }
});

test('rapid transitions preserve continuity and normalization without a stale target', () => {
  const controller = new ExpressionController();
  for (let i = 0; i < 100; i++) {
    const before = controller.getState().poseWeights;
    controller.setExpression(EXPRESSION_IDS[i % EXPRESSION_IDS.length]);
    assert.deepEqual(controller.getState().poseWeights, before);
    validWeights(controller.update(0.017));
  }
  controller.setExpression('gentle');
  const state = advance(controller, 0.4);
  assert.equal(state.poseWeights.gentle, 1);
  assert.equal(state.transitioning, false);
});

test('Wink has a full peak regardless of intensity and returns to latest target', () => {
  const controller = new ExpressionController();
  controller.setExpression('shy');
  controller.setIntensity(0.35);
  advance(controller, 0.4);
  assert.equal(controller.triggerWink(), true);
  const peak = advance(controller, WINK_TIMING.attack + 0.03);
  assert.equal(peak.poseWeights.wink, 1);
  assert.equal(peak.winkWeight, 1);
  assert.equal(peak.blushWeight, 0);
  assert.equal(peak.blinkWeight, 0);
  controller.setExpression('angry');
  controller.setExpression('happy');
  const recovered = advance(controller, 1);
  near(recovered.poseWeights.happy, 0.35);
  near(recovered.poseWeights.neutral, 0.65);
  assert.equal(recovered.gesture, null);
  assert.equal(recovered.winkWeight, 0);
  assert.equal(recovered.blushWeight, 0);
  validWeights(recovered);
});

test('rapid Wink triggers do not stack, restart, or indefinitely delay recovery', () => {
  const controller = new ExpressionController();
  assert.equal(controller.triggerWink(), true);
  for (let i = 0; i < 50; i++) {
    assert.equal(controller.triggerWink(), false);
    validWeights(controller.update(0.01));
  }
  const state = advance(controller, 0.2);
  assert.equal(state.gesture, null);
  assert.equal(state.winkCount, 1);
  assert.equal(state.poseWeights.neutral, 1);
  assert.equal(controller.triggerWink(), true);
  assert.equal(controller.getState().winkCount, 2);
});

test('intensity clamps to [0,1], blends with neutral, and does not weaken full Wink', () => {
  const controller = new ExpressionController();
  controller.setExpression('proud');
  controller.setIntensity(5);
  assert.equal(advance(controller, 0.4).poseWeights.proud, 1);
  controller.setIntensity(-3);
  let state = advance(controller, 0.4);
  assert.equal(state.intensity, 0);
  assert.equal(state.poseWeights.neutral, 1);
  controller.triggerWink();
  assert.equal(advance(controller, 0.2).poseWeights.wink, 1);
  advance(controller, 1);
  controller.setIntensity(0.4);
  state = advance(controller, 0.4);
  near(state.poseWeights.neutral, 0.6);
  near(state.poseWeights.proud, 0.4);
  controller.setIntensity(NaN);
  assert.equal(advance(controller, 0.4).poseWeights.neutral, 1);
  controller.setIntensity(Infinity);
  assert.equal(advance(controller, 0.4).poseWeights.proud, 1);
});

test('Shy blush equals effective weight on every tick and clears exactly for every other expression', () => {
  const controller = new ExpressionController();
  for (const id of EXPRESSION_IDS.filter((item) => item !== 'shy')) {
    controller.setExpression('shy');
    controller.setIntensity(0.7);
    advance(controller, 0.4);
    near(controller.getState().blushWeight, 0.7);
    controller.setExpression(id);
    for (let tick = 0; tick < 40; tick++) {
      const state = controller.update(0.01);
      assert.equal(state.blushWeight, state.poseWeights.shy);
      validWeights(state);
    }
    assert.equal(controller.getState().blushWeight, 0);
  }
});

test('pause and visibility suspension freeze transition, gesture, and blink clocks without catch-up', () => {
  const controller = new ExpressionController({ random: () => 0, blinkInterval: [0.2, 0.2] });
  controller.setExpression('shy');
  controller.triggerWink();
  controller.update(0.08);
  controller.setPaused(true);
  const paused = controller.getState();
  assert.deepEqual(controller.update(100), paused);
  controller.setPaused(false);
  controller.setSuspended(true);
  const suspended = controller.getState();
  assert.deepEqual(controller.update(100), suspended);
  controller.setSuspended(false);
  const resumed = controller.update(0.01);
  near(resumed.winkTime, 0.09);
  near(resumed.elapsed, 0.09);
  assert.equal(resumed.gesture, 'wink');
});

test('native blink profile is sampled only outside Wink and disabling blink clears it immediately', () => {
  const controller = new ExpressionController({ blinkProfile: [0, 0.2, 1, 0.3, 0], blinkDuration: 0.2,
    blinkInterval: [0.1, 0.1], random: () => 0 });
  controller.update(0.1);
  assert.equal(controller.update(0.1).blinkWeight, 1);
  controller.triggerWink();
  assert.equal(controller.getState().blinkWeight, 0);
  for (let i = 0; i < 59; i++) assert.equal(controller.update(0.01).blinkWeight, 0);
  advance(controller, 0.03);
  assert.equal(controller.getState().gesture, null);
  advance(controller, 0.2);
  assert.ok(controller.getState().blinkWeight > 0);
  controller.setAutoBlink(false);
  assert.equal(controller.getState().blinkWeight, 0);
  assert.equal(advance(controller, 10).blinkWeight, 0);
});

test('invalid or negative delta cannot corrupt state', () => {
  const controller = new ExpressionController();
  const before = controller.getState();
  for (const dt of [NaN, Infinity, -1, 0, undefined]) assert.deepEqual(controller.update(dt), before);
});

test('Wink can recover a newly requested Shy at exact intensity without carrying old blush', () => {
  const controller = new ExpressionController();
  controller.setExpression('angry');
  advance(controller, 0.4);
  controller.triggerWink();
  controller.setIntensity(0.45);
  controller.setExpression('shy');
  assert.equal(advance(controller, 0.2).blushWeight, 0);
  const recovered = advance(controller, 0.7);
  near(recovered.blushWeight, 0.45);
  assert.equal(recovered.blushWeight, recovered.poseWeights.shy);
  controller.setExpression('neutral');
  assert.equal(advance(controller, 0.4).blushWeight, 0);
});

test('automatic blink is a separate eye layer and cannot alter base face or blush weights', () => {
  const controller = new ExpressionController({ blinkProfile: [0, 1, 0], blinkDuration: 0.2,
    blinkInterval: [0.5, 0.5], random: () => 0 });
  controller.setExpression('shy');
  controller.setIntensity(0.6);
  advance(controller, 0.4);
  const base = controller.getState().poseWeights;
  let sawBlink = false;
  for (let i = 0; i < 200; i++) {
    const state = controller.update(0.01);
    assert.deepEqual(state.poseWeights, base);
    assert.equal(state.blushWeight, 0.6);
    if (state.blinkWeight > 0) sawBlink = true;
  }
  assert.equal(sawBlink, true);
});

test('sad and closed_smile are held expressions and automatically extend the pose enum', () => {
  assert.ok(EXPRESSION_IDS.includes('sad'));
  assert.ok(EXPRESSION_IDS.includes('closed_smile'));
  assert.deepEqual(POSE_IDS, [...EXPRESSION_IDS, 'wink']);
  assert.equal(new Set(POSE_IDS).size, POSE_IDS.length);
  assert.equal(Object.isFrozen(EXPRESSION_IDS), true);
  assert.equal(Object.isFrozen(POSE_IDS), true);
});

test('a full closed smile holds its eyes without automatic blink opening the target', () => {
  const controller = new ExpressionController({ transitionDuration: 0.01, blinkProfile: [0, 1, 0],
    blinkDuration: 0.2, blinkInterval: [0.1, 0.1], random: () => 0 });
  controller.setExpression('closed_smile');
  controller.update(0.1);
  const peak = controller.update(0.1);
  assert.equal(peak.poseWeights.closed_smile, 1);
  assert.equal(peak.blinkWeight, 0);
  for (let i = 0; i < 500; i++) {
    const state = controller.update(0.01);
    assert.equal(state.expression, 'closed_smile');
    assert.equal(state.poseWeights.closed_smile, 1);
    assert.equal(state.blinkWeight, 0);
    assert.equal(state.blushWeight, 0);
    validWeights(state);
  }
});

test('automatic blink attenuation follows the effective closed-smile mixture, not only its ID', () => {
  for (const intensity of [0, 0.35, 1]) {
    const controller = new ExpressionController({ transitionDuration: 0.01, blinkProfile: [0, 1, 0],
      blinkDuration: 0.2, blinkInterval: [0.1, 0.1], random: () => 0 });
    controller.setExpression('closed_smile');
    controller.setIntensity(intensity);
    controller.update(0.1);
    const peak = controller.update(0.1);
    near(peak.poseWeights.closed_smile, intensity);
    near(peak.blinkWeight, 1 - intensity);
    near(peak.poseWeights.neutral, 1 - intensity);
    validWeights(peak);
  }
  const controller = new ExpressionController({ transitionDuration: 0.4, blinkProfile: [0, 1, 0],
    blinkDuration: 0.2, blinkInterval: [0.1, 0.1], random: () => 0 });
  controller.setExpression('closed_smile');
  controller.update(0.1);
  const halfway = controller.update(0.1);
  near(halfway.poseWeights.closed_smile, 0.5);
  near(halfway.blinkWeight, 0.5);
  controller.setExpression('sad');
  assert.deepEqual(controller.getState().poseWeights, halfway.poseWeights);
  near(controller.getState().blinkWeight, 0.5);
  const recovered = advance(controller, 0.5);
  assert.equal(recovered.poseWeights.sad, 1);
  assert.equal(recovered.poseWeights.closed_smile, 0);
  validWeights(recovered);
});

test('Wink keeps its complete peak and returns to each newly requested face at current intensity', () => {
  for (const target of ['sad', 'closed_smile']) {
    const controller = new ExpressionController();
    controller.setExpression('shy');
    advance(controller, 0.4);
    controller.setIntensity(0.45);
    controller.triggerWink();
    controller.setExpression(target === 'sad' ? 'closed_smile' : 'sad');
    controller.setExpression(target);
    const peak = advance(controller, WINK_TIMING.attack + 0.02);
    assert.equal(peak.poseWeights.wink, 1);
    assert.equal(peak.winkWeight, 1);
    assert.equal(peak.poseWeights.closed_smile, 0);
    assert.equal(peak.blushWeight, 0);
    assert.equal(peak.blinkWeight, 0);
    validWeights(peak);
    const recovered = advance(controller, 0.8);
    assert.equal(recovered.expression, target);
    near(recovered.poseWeights[target], 0.45);
    near(recovered.poseWeights.neutral, 0.55);
    assert.equal(recovered.winkWeight, 0);
    assert.equal(recovered.gesture, null);
    assert.equal(recovered.blushWeight, 0);
    validWeights(recovered);
  }
});

test('Wink initiated from a held closed smile restores that same smile without opening via blink', () => {
  const controller = new ExpressionController({ blinkProfile: [0, 1, 0],
    blinkDuration: 0.2, blinkInterval: [0.1, 0.1], random: () => 0 });
  controller.setExpression('closed_smile');
  advance(controller, 0.4);
  controller.triggerWink();
  assert.equal(advance(controller, 0.2).poseWeights.wink, 1);
  const recovered = advance(controller, 1);
  assert.equal(recovered.poseWeights.closed_smile, 1);
  assert.equal(recovered.blinkWeight, 0);
  assert.equal(recovered.blushWeight, 0);
  assert.equal(recovered.gesture, null);
  validWeights(recovered);
});
