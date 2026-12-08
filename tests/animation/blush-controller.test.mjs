import test from 'node:test';
import assert from 'node:assert/strict';
import { BlushController, parseBlushPatch, BLUSH_TRANSITION_SECONDS } from '../../src/animation/blush-controller.js';
import { ExpressionController, EXPRESSION_IDS, WINK_TIMING } from '../../src/animation/expression-controller.js';

const face = (shy = 0, prayerFaceWeight = 0) => ({ poseWeights: { shy }, blushWeight: shy, prayerFaceWeight });
const manual = value => ({ mode: 'manual', value });
const near = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const outputs = (state, cheeks, ears) => {
  near(state.blushWeight, cheeks); near(state.faceBlushWeight, cheeks); near(state.earBlushWeight, ears);
  near(state.blush.face.effective, cheeks); near(state.blush.ears.effective, ears);
};

test('capture returns a paused subtle face, wink and both blush fades to neutral before closed smile', () => {
  const expressions = new ExpressionController({ blinkInterval: [.1, .1] }), blush = new BlushController();
  const cold = new ExpressionController();
  cold.setAutoBlink(false);
  assert.ok(expressions.update(.2).blinkWeight > 0);
  expressions.resetForCapture();
  assert.deepEqual(expressions.getState(), cold.getState());
  expressions.setExpression('shy');
  expressions.setIntensity(.55);
  expressions.triggerWink();
  expressions.setBlinkSleepyWeight(.75);
  expressions.update(.12);
  expressions.setPaused(true);
  blush.set({ face: manual(.7), ears: manual(.4) });
  blush.update(.12);
  assert.ok(blush.compose(expressions.getState()).blushTransitioning);
  expressions.resetForCapture();
  blush.resetForCapture();
  assert.deepEqual(expressions.getState(), cold.getState());
  assert.deepEqual(blush.compose({}), new BlushController().compose({}));
  for (const controller of [expressions, cold]) controller.setExpression('closed_smile');
  assert.deepEqual(expressions.update(.4), cold.update(.4));
  blush.update(.4);
  outputs(blush.compose({}), 0, 0);
});

test('both channels default to manual zero even with a full Shy signal', () => {
  const c = new BlushController();
  for (const shy of [0, .25, .7, 1]) {
    const state = c.compose(face(shy)); outputs(state, 0, 0);
    for (const region of ['face', 'ears']) {
      assert.deepEqual(state.blush[region], { mode: 'manual', value: 0, effective: 0, target: 0, transitioning: false });
    }
    assert.equal(state.blushTransitioning, false); assert.equal(state.blushSuppressed, false);
    assert.equal(state.blushSuppressionWeight, 0);
  }
  assert.equal(c.set({ face: manual(0), ears: manual(0) }), true);
  assert.equal(c.compose(face(1)).blushTransitioning, false);
});

test('manual channels are independent, with zero explicitly turning each off', () => {
  const c = new BlushController();
  assert.equal(c.set({ ears: manual(.8) }), true); c.update(.25);
  outputs(c.compose(face(1)), 0, .8);
  assert.equal(c.set({ face: manual(.6) }), true); c.update(.25);
  outputs(c.compose(face()), .6, .8);
  assert.equal(c.set({ ears: manual(0) }), true); c.update(.25);
  outputs(c.compose(face(1)), .6, 0);
  assert.equal(c.set({ face: manual(0) }), true); c.update(.25);
  outputs(c.compose(face(1)), 0, 0);
});

test('default and manual outputs ignore every emotion, intensity transition and Wink phase', () => {
  for (const [cheeks, ears] of [[0, 0], [.6, 0], [.35, .85]]) {
    const c = new BlushController(), expression = new ExpressionController(); expression.setAutoBlink(false);
    c.set({ face: manual(cheeks), ears: manual(ears) }); c.update(.25);
    for (const id of EXPRESSION_IDS) {
      expression.setExpression(id);
      for (const intensity of [0, .4, 1]) {
        expression.setIntensity(intensity);
        for (const dt of [.07, .3]) outputs(c.compose(expression.update(dt)), cheeks, ears);
        assert.equal(expression.triggerWink(), true);
        for (const dt of [WINK_TIMING.attack / 2, WINK_TIMING.attack / 2, WINK_TIMING.hold,
          WINK_TIMING.release / 2, WINK_TIMING.release / 2 + 1e-10]) {
          outputs(c.compose(expression.update(dt)), cheeks, ears);
        }
        assert.equal(expression.getState().gesture, null);
      }
    }
  }
});

test('composition never uses expression, Shy or legacy blush signals to generate final blush', () => {
  const c = new BlushController(); c.set({ face: manual(.6), ears: manual(.8) }); c.update(.25);
  const input = { prayerFaceWeight: .25, poseWeights: { get shy() { assert.fail('Shy signal was read'); } } };
  // Non-enumerable legacy fields must not be read explicitly; ordinary face fields still pass through.
  for (const field of ['expression', 'intensity', 'winkWeight', 'blushWeight']) {
    Object.defineProperty(input, field, { get() { assert.fail(`${field} signal was read`); } });
  }
  const state = c.compose(input); outputs(state, .45, .6);
  assert.equal(state.poseWeights, input.poseWeights);
});

test('manual contributions use an exact .25 second smoothstep and report their requested targets', () => {
  assert.equal(BLUSH_TRANSITION_SECONDS, .25);
  const c = new BlushController(); c.set({ face: manual(.8), ears: manual(.4) });
  let state = c.compose(face(1)); outputs(state, 0, 0);
  assert.deepEqual(state.blush.face, { mode: 'manual', value: .8, effective: 0, target: .8, transitioning: true });
  for (const weight of [.15625, .5, .84375, 1]) {
    c.update(.0625); state = c.compose(face(1)); outputs(state, .8 * weight, .4 * weight);
    assert.equal(state.blushTransitioning, weight < 1);
    assert.equal(state.blush.face.transitioning, weight < 1); assert.equal(state.blush.ears.transitioning, weight < 1);
  }
  assert.equal(state.faceBlushWeight, .8); assert.equal(state.earBlushWeight, .4);
  c.update(100); assert.deepEqual(c.compose(face(1)), state);
});

test('retargets start at the current contribution without restarting the other channel', () => {
  const c = new BlushController(); c.set({ face: manual(1), ears: manual(.8) }); c.update(.125);
  outputs(c.compose(face()), .5, .4);
  c.set({ face: manual(0) }); outputs(c.compose(face(1)), .5, .4);
  c.update(.125); let state = c.compose(face(1)); outputs(state, .25, .8);
  assert.equal(state.blush.face.transitioning, true); assert.equal(state.blush.ears.transitioning, false);
  c.set({ face: manual(.9) }); outputs(c.compose(face()), .25, .8);
  c.update(.125); outputs(c.compose(face()), .575, .8);
  c.update(.125); state = c.compose(face()); outputs(state, .9, .8);
  assert.equal(state.faceBlushWeight, .9); assert.equal(state.blushTransitioning, false);
});

test('retargeting to the current output never dips or brightens', () => {
  const c = new BlushController(); c.set({ face: manual(1), ears: manual(.8) }); c.update(.125);
  c.set({ face: manual(.5), ears: manual(.4) });
  for (let i = 0; i < 12; i++) { c.update(.025); outputs(c.compose(face(i % 2)), .5, .4); }
  assert.equal(c.compose(face()).blushTransitioning, false);
});

test('zero/invalid dt and repeated targets do not advance or restart a transition', () => {
  const c = new BlushController(); c.set({ ears: manual(.7) }); c.update(.1);
  const before = c.compose(face());
  for (const dt of [0, -1, NaN, Infinity, -Infinity, undefined, null, '0.1']) c.update(dt);
  assert.deepEqual(c.compose(face()), before);
  c.set({ ears: manual(.7) }); c.update(.15);
  assert.equal(c.compose(face()).earBlushWeight, .7); assert.equal(c.compose(face()).blushTransitioning, false);
});

test('runtime pause and suspension freeze contributions while retaining the latest manual request', () => {
  const c = new BlushController(), expression = new ExpressionController(); expression.setAutoBlink(false);
  const tick = dt => { const running = !expression.paused && !expression.suspended; expression.update(dt); c.update(running ? dt : 0); };
  c.set({ face: manual(1), ears: manual(.8) }); tick(.125); outputs(c.compose(expression.getState()), .5, .4);
  for (const pause of [value => expression.setPaused(value), value => expression.setSuspended(value)]) {
    pause(true); const frozen = c.compose(expression.getState()).blush;
    tick(100); assert.deepEqual(c.compose(expression.getState()).blush, frozen);
    c.set({ face: manual(.2), ears: manual(0) }); c.set({ face: manual(.7), ears: manual(.3) });
    const stored = c.compose(expression.getState()); tick(100);
    assert.deepEqual(c.compose(expression.getState()), stored);
    near(stored.blush.face.value, .7); near(stored.blush.ears.value, .3);
    pause(false); tick(.25); outputs(c.compose(expression.getState()), .7, .3);
    c.set({ face: manual(1), ears: manual(.8) }); tick(.125);
  }
});

test('prayer alone gates both manual channels once and reports suppression without losing requests', () => {
  const c = new BlushController(); c.set({ face: manual(.8), ears: manual(.6) }); c.update(.25);
  for (const prayer of [0, .25, .5, 1, .5, 0]) {
    const state = c.compose(face(1 - prayer, prayer)); outputs(state, .8 * (1 - prayer), .6 * (1 - prayer));
    near(state.blush.face.value, .8); near(state.blush.ears.value, .6);
    near(state.blush.face.target, .8 * (1 - prayer)); near(state.blush.ears.target, .6 * (1 - prayer));
    assert.equal(state.blushSuppressed, prayer > 0); near(state.blushSuppressionWeight, prayer);
    assert.equal(state.blushTransitioning, false);
  }
});

test('requests during prayer keep transitioning underneath suppression and restore only the latest values', () => {
  const c = new BlushController(); c.set({ face: manual(.8), ears: manual(.6) }); c.update(.25);
  c.set({ face: manual(.2), ears: manual(.9) }); c.update(.125);
  let state = c.compose(face(1, 1)); outputs(state, 0, 0);
  assert.equal(state.blush.face.target, 0); assert.equal(state.blush.face.transitioning, true);
  c.set({ face: manual(.3), ears: manual(0) }); c.update(.25);
  state = c.compose(face(1, 1)); outputs(state, 0, 0);
  assert.equal(state.blush.face.value, .3); assert.equal(state.blush.ears.value, 0);
  assert.equal(state.blushTransitioning, false); assert.equal(state.blushSuppressed, true);
  outputs(c.compose(face(1, .5)), .15, 0); outputs(c.compose(face(1)), .3, 0);
});

test('retargeting during partial prayer snapshots the ungated contribution and preserves continuity', () => {
  const c = new BlushController(); c.set({ face: manual(1), ears: manual(.8) }); c.update(.125);
  outputs(c.compose(face(1, .5)), .25, .2);
  c.set({ face: manual(.2), ears: manual(0) }); outputs(c.compose(face(1, .5)), .25, .2);
  c.update(.125); outputs(c.compose(face(1, .5)), .175, .1);
  outputs(c.compose(face(0)), .35, .2);
  c.update(.125); outputs(c.compose(face(1, 1)), 0, 0); outputs(c.compose(face()), .2, 0);
});

test('prayer gate clamps finite weights and ignores missing or malformed weights', () => {
  const c = new BlushController(); c.set({ face: manual(1), ears: manual(.5) }); c.update(.25);
  for (const prayer of [-1, NaN, Infinity, -Infinity, undefined, null, '1']) {
    const state = c.compose({ prayerFaceWeight: prayer }); outputs(state, 1, .5);
    assert.equal(state.blushSuppressed, false);
  }
  outputs(c.compose({}), 1, .5); outputs(c.compose({ prayerFaceWeight: 2 }), 0, 0);
});

test('auto requests reject atomically in either region, including during an in-flight transition', () => {
  const patches = [{ face: { mode: 'auto' } }, { ears: { mode: 'auto' } },
    { face: { mode: 'auto', value: 0 } }, { face: manual(.2), ears: { mode: 'auto' } },
    { ears: manual(.2), face: { mode: 'auto' } }, { face: { mode: 'auto' }, ears: manual(.2) }];
  for (const patch of patches) {
    const c = new BlushController(), reference = new BlushController();
    for (const controller of [c, reference]) { controller.set({ face: manual(.8), ears: manual(.6) }); controller.update(.1); }
    const before = c.compose(face(1, .5));
    assert.throws(() => parseBlushPatch(patch), /manual/); assert.equal(c.set(patch), false);
    assert.deepEqual(c.compose(face(1, .5)), before);
    c.update(.15); reference.update(.15);
    assert.deepEqual(c.compose(face(1)), reference.compose(face(1)));
  }
});

test('malformed patches reject both channels without evaluating accessors or changing in-flight fades', () => {
  const c = new BlushController(); c.set({ face: manual(.6), ears: manual(.9) }); c.update(.1);
  const before = c.compose(face()); let getters = 0;
  const bad = [null, undefined, [], {}, true, 'manual', { face: null }, { ears: [] }, { face: {} },
    { face: { mode: 'manual' } }, { face: { value: .2 } }, { face: manual(.3), ears: { mode: 'unknown', value: .4 } },
    ...[-.1, 1.1, Infinity, -Infinity, NaN, '0', null, undefined, false].map(value => ({ ears: manual(.4), face: manual(value) })),
    { cheek: manual(.2) }, { face: { ...manual(.4), extra: true } }, Object.create({ face: manual(.2) }),
    { face: Object.create(manual(.2)) }, { get face() { getters++; return manual(.2); } },
    { face: { get mode() { getters++; return 'manual'; }, value: .2 } },
    { face: { mode: 'manual', get value() { getters++; return .2; } } },
    { face: manual(.2), [Symbol('x')]: true }, { face: { ...manual(.2), [Symbol('x')]: true } },
    JSON.parse('{"face":{"mode":"manual","value":0.2},"__proto__":{}}')];
  for (const patch of bad) {
    assert.throws(() => parseBlushPatch(patch)); assert.equal(c.set(patch), false); assert.deepEqual(c.compose(face()), before);
  }
  assert.equal(getters, 0); c.update(.15); outputs(c.compose(face()), .6, .9);
  assert.equal(c.compose(face()).blushTransitioning, false);
});

test('parser and setter detach requests and accept null-prototype JSON data', () => {
  const raw = { face: manual(.2), ears: manual(.7) }, parsed = parseBlushPatch(raw), c = new BlushController();
  assert.equal(c.set(raw), true); raw.face.value = 1; parsed.ears.value = 0; c.update(.25);
  outputs(c.compose(face()), .2, .7); assert.equal(raw.ears.value, .7); assert.equal(parsed.face.value, .2);
  const nullPrototype = Object.assign(Object.create(null), { ears: Object.assign(Object.create(null), manual(.4)) });
  assert.deepEqual(parseBlushPatch(nullPrototype), { ears: manual(.4) });
  assert.equal(c.set(nullPrototype), true); c.update(.25); outputs(c.compose(face()), .2, .4);
});

test('compose is pure and its diagnostics do not expose mutable channel state', () => {
  const c = new BlushController(); c.set({ face: manual(.8), ears: manual(.4) }); c.update(.125);
  const input = Object.freeze({ ...face(1), expression: 'shy', intensity: .7, gesture: 'wink', winkWeight: .3 });
  const state = c.compose(input), expected = c.compose(input); assert.deepEqual(state, expected);
  assert.equal(state.expression, input.expression); assert.equal(state.poseWeights, input.poseWeights);
  state.blush.face.mode = 'auto'; state.blush.face.value = 1; state.blush.face.effective = 1; state.blush.ears.target = 0;
  assert.deepEqual(c.compose(input), expected); assert.equal(input.blushWeight, 1);
});

test('custom transition duration is honored and invalid durations are rejected', () => {
  for (const duration of [0, -1, NaN, Infinity, -Infinity, null, '0.25']) assert.throws(() => new BlushController({ duration }));
  const c = new BlushController({ duration: .5 }); c.set({ face: manual(1) }); c.update(.25);
  outputs(c.compose(face()), .5, 0); assert.equal(c.compose(face()).blushTransitioning, true);
  c.update(.25); outputs(c.compose(face()), 1, 0); assert.equal(c.compose(face()).blushTransitioning, false);
});
