import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePerformanceEvent, dispatchPerformanceEvent, validatePerformanceRequest } from '../../src/animation/performance-event.js';
import { EXPRESSION_IDS } from '../../src/animation/expression-controller.js';

function recorder(initial = {}) {
  const calls = [];
  const state = { expression: 'neutral', posture: 'pray', winkCount: 0, ...initial };
  const handlers = {
    setExpression(id) { state.expression = id; calls.push(['expression', id]); },
    setPosture(id) { state.posture = id; calls.push(['posture', id]); },
    triggerWink() { state.winkCount += 1; calls.push(['gesture', 'wink']); },
  };
  return { calls, state, handlers };
}

test('all held expressions, including the new faces, retain the existing event shape', () => {
  for (const expression of EXPRESSION_IDS) {
    for (const gesture of [undefined, null, 'none', 'wink']) {
      const input = gesture === undefined ? { expression } : { expression, gesture };
      const parsed = parsePerformanceEvent(JSON.stringify(input));
      assert.deepEqual(parsed, input);
      const { state, handlers } = recorder();
      dispatchPerformanceEvent(input, handlers);
      assert.equal(state.expression, expression);
      assert.equal(state.posture, 'pray', 'omitted posture must retain the current request');
      assert.equal(state.winkCount, gesture === 'wink' ? 1 : 0);
    }
  }
});

test('posture-only, gesture-only Wink, and combined events are accepted', () => {
  for (const posture of ['idle', 'pray']) {
    const { state, handlers, calls } = recorder();
    const input = { posture };
    assert.deepEqual(dispatchPerformanceEvent(JSON.stringify(input), handlers), input);
    assert.equal(state.posture, posture);
    assert.equal(state.expression, 'neutral');
    assert.deepEqual(calls, [['posture', posture]]);
  }
  const { state, handlers, calls } = recorder();
  dispatchPerformanceEvent({ expression: 'closed_smile', posture: 'idle', gesture: 'wink' }, handlers);
  assert.deepEqual(calls, [['expression', 'closed_smile'], ['posture', 'idle'], ['gesture', 'wink']]);
  assert.deepEqual(state, { expression: 'closed_smile', posture: 'idle', winkCount: 1 });
  dispatchPerformanceEvent({ gesture: 'wink' }, handlers);
  assert.deepEqual(state, { expression: 'closed_smile', posture: 'idle', winkCount: 2 });
});

test('daily postures require a verified runtime binding before applying any part of an RP event', () => {
  for (const posture of ['wave', 'shy_hands', 'reach_out', 'cheek_rest', 'shush', 'heart_chest', 'hug_self', 'skirt_lift']) {
    const { calls, handlers } = recorder();
    const caps = { posture: 'idle', supportedPostures: ['idle'], supportedExpressions: ['happy', 'brow_worried'] };
    handlers.validateEvent = event => validatePerformanceRequest(event, caps);
    const event = { expression: 'happy,brow_worried', posture, gesture: 'wink' };
    assert.deepEqual(parsePerformanceEvent(JSON.stringify(event)), event);
    assert.throws(() => dispatchPerformanceEvent({ ...event, gesture: posture }, handlers), /gesture/);
    assert.throws(() => dispatchPerformanceEvent(event, handlers), { code: 'UNSUPPORTED_POSTURE' });
    assert.deepEqual(calls, []);
    caps.supportedPostures.push(posture);
    assert.deepEqual(dispatchPerformanceEvent(event, handlers), event);
    assert.deepEqual(calls, [['expression', event.expression], ['posture', posture], ['gesture', 'wink']]);
  }
});

test('local please, disappointed, and relieved combinations are supported without new gesture IDs', () => {
  const combinations = [
    { expression: 'gentle', posture: 'pray', gesture: null },
    { expression: 'sad', posture: 'idle', gesture: null },
    { expression: 'closed_smile', posture: 'idle', gesture: null },
  ];
  const { state, handlers } = recorder();
  for (const event of combinations) {
    dispatchPerformanceEvent(event, handlers);
    assert.equal(state.expression, event.expression);
    assert.equal(state.posture, event.posture);
    assert.equal(state.winkCount, 0);
  }
});

test('any invalid field rejects the complete event before any mutation', () => {
  const invalid = [
    { expression: 'shy', posture: 'kneel' },
    { expression: 'sad', gesture: 'pray' },
    { expression: 'closed_smile', posture: 'pray', gesture: 'blink' },
    { expression: 'shy', posture: 'idle', extra: 'ignored?' },
    { expression: 'shy', form: 'technique' },
    { posture: 'idle', cyreneForm: 'normal' },
    { expression: 'unknown', posture: 'idle', gesture: 'wink' },
    { expression: 'toString', posture: 'idle' },
    { expression: '__proto__', posture: 'pray' },
    { expression: 'shy', posture: null },
    { expression: 'shy', posture: true },
    { expression: 'shy', posture: {} },
    { posture: 'idle', expression: null },
    { posture: 'idle', expression: [] },
    { posture: 'idle', gesture: false },
    { posture: 'idle', gesture: 0 },
    { posture: 'idle', script: 'alert(1)' },
    { posture: 'idle', path: '/arbitrary.glb' },
    JSON.parse('{"expression":"sad","posture":"pray","__proto__":{"polluted":true}}'),
    { posture: 'idle', [Symbol('hidden')]: 'not JSON' },
  ];
  for (const event of invalid) {
    const { calls, state, handlers } = recorder({ expression: 'happy' });
    const before = { ...state };
    assert.throws(() => dispatchPerformanceEvent(event, handlers));
    assert.deepEqual(calls, []);
    assert.deepEqual(state, before);
  }
});

test('unknown fields reject regardless of insertion order', () => {
  for (const input of [
    '{"expression":"sad","posture":"pray","gesture":"wink","code":"x"}',
    '{"posture":"pray","gesture":"wink","expression":"sad","code":"x"}',
    '{"gesture":"wink","code":"x","expression":"sad","posture":"pray"}',
  ]) {
    const { calls, handlers } = recorder();
    assert.throws(() => dispatchPerformanceEvent(input, handlers));
    assert.deepEqual(calls, []);
  }
});

test('invalid JSON, primitive values, arrays, and empty no-op events have no effects', () => {
  const { calls, handlers } = recorder();
  for (const input of ['{', 'null', '[]', '42', '"sad"', null, undefined, true, [], 5, {},
    { gesture: null }, { gesture: 'none' }, { posture: undefined }, { expression: undefined }]) {
    assert.throws(() => dispatchPerformanceEvent(input, handlers));
    assert.deepEqual(calls, []);
  }
});

test('plain object validation rejects inherited event values and accessors without evaluating them', () => {
  const { calls, handlers } = recorder();
  let getterCalls = 0;
  const accessor = { posture: 'idle', get expression() { getterCalls += 1; return 'sad'; } };
  for (const event of [accessor, Object.create({ expression: 'sad' }), new Date(), new String('sad')]) {
    assert.throws(() => dispatchPerformanceEvent(event, handlers));
    assert.deepEqual(calls, []);
  }
  assert.equal(getterCalls, 0);
  assert.deepEqual(parsePerformanceEvent(Object.assign(Object.create(null), { posture: 'pray' })), { posture: 'pray' });
});

test('the parser returns a data copy and never inserts a default posture into a legacy event', () => {
  const source = { expression: 'gentle', gesture: null };
  const event = parsePerformanceEvent(source);
  assert.notEqual(event, source);
  assert.deepEqual(event, source);
  assert.equal(Object.hasOwn(event, 'posture'), false);
  event.expression = 'sad';
  assert.equal(source.expression, 'gentle');
});

test('intensity preflight uses the final pair, including omitted fields and the role of wink', () => {
  const old = { expression: 'closed_smile', expressionIntensity: 'normal' };
  const conflict = error => error.code === 'INCOMPATIBLE_OPTIONS';
  assert.throws(() => parsePerformanceEvent({ intensity: 'subtle' }, undefined, old), conflict);
  assert.throws(() => parsePerformanceEvent({ expression: 'calm_closed' }, undefined, { expressionIntensity: 'subtle' }), conflict);
  for (const intensity of [0, 1, '0.55', 'soft', null, undefined, {}])
    assert.throws(() => parsePerformanceEvent({ posture: 'idle', intensity }), error => error.code === 'INVALID_ARGS');
  const event = { intensity: 'subtle', expression: 'happy,wink,ear_asymmetric' };
  assert.deepEqual(parsePerformanceEvent(event, undefined, old), event);
  const { calls, handlers } = recorder();
  assert.throws(() => dispatchPerformanceEvent(event, handlers), /setExpressionIntensity/);
  assert.deepEqual(calls, []);
  handlers.setExpressionIntensity = mode => calls.push(['intensity', mode]);
  dispatchPerformanceEvent(event, handlers);
  dispatchPerformanceEvent({ expression: 'calm_closed', intensity: 'normal' }, handlers);
  assert.deepEqual(calls, [['expression', event.expression], ['intensity', 'subtle'], ['intensity', 'normal'], ['expression', 'calm_closed']]);
  const companion = [{ id: 'neutral' }, { id: 'wink' }, { id: 'flustered', blocksEyeOverlay: true }, { id: 'wink_left', layer: 'eye' }];
  for (const expression of ['wink', 'flustered']) assert.throws(() => parsePerformanceEvent({ expression, intensity: 'subtle' }, companion), conflict);
  assert.deepEqual(parsePerformanceEvent({ expression: 'wink_left', intensity: 'subtle' }, companion), { expression: 'wink_left', intensity: 'subtle' });
});

test('missing required handlers are checked before any requested handler runs', () => {
  const { calls, handlers } = recorder();
  assert.throws(() => dispatchPerformanceEvent({ expression: 'sad', posture: 'pray' }, { setExpression: handlers.setExpression }), TypeError);
  assert.throws(() => dispatchPerformanceEvent({ posture: 'idle', gesture: 'wink' }, { setPosture: handlers.setPosture }), TypeError);
  assert.deepEqual(calls, []);
});

test('tearTrail validates the static sample and capabilities before any legacy handler runs', () => {
  const caps = { supportedExpressions: ['neutral'], supportedPostures: ['idle'], posture: 'idle' };
  const calls = [];
  const handlers = { setExpression: v => calls.push(v), setTearTrail: v => calls.push(v),
    validateEvent: event => validatePerformanceRequest(event, caps) };
  for (const tearTrail of [null, 'stelle', 0, undefined])
    assert.throws(() => dispatchPerformanceEvent({ expression: 'neutral', tearTrail }, handlers), { code: 'INVALID_ARGS' });
  assert.throws(() => dispatchPerformanceEvent({ expression: 'neutral', tearTrail: 'stream' }, handlers), { code: 'UNSUPPORTED_OPTION' });
  assert.deepEqual(calls, []);
  dispatchPerformanceEvent({ tearTrail: 'off' }, handlers);
  caps.tearTrailAvailable = true;
  dispatchPerformanceEvent({ tearTrail: 'drop' }, handlers);
  assert.deepEqual(calls, ['off', 'drop']);
});

test('RP iris conflicts include a replayable JSON repair and do not apply any part of an event', () => {
  const caps = { supportedExpressions: ['happy'], supportedPostures: ['idle'], posture: 'idle',
    eyeEffectIds: ['tears', 'darkEyes', 'brightEyes'] };
  for (const [current, patch] of [
    [{}, { darkEyes: .1, brightEyes: 1 }],
    [{ darkEyes: { requested: 1 } }, { brightEyes: 1 }],
    [{ brightEyes: { requested: 1 } }, { darkEyes: .6 }],
  ]) {
    const calls = [];
    const handlers = { setExpression: value => calls.push(value), setEyeEffects: value => calls.push(value),
      validateEvent: event => validatePerformanceRequest(event, { ...caps, eyeEffects: current }) };
    const event = JSON.stringify({ expression: 'happy', eyeEffects: { ...patch, tears: 1 } });
    assert.throws(() => dispatchPerformanceEvent(event, handlers), error => {
      assert.deepEqual(calls, []);
      assert.equal(error.code, 'INCOMPATIBLE_OPTIONS');
      assert.deepEqual(error.details.conflictingOptions, ['darkEyes', 'brightEyes']);
      dispatchPerformanceEvent(error.details.suggestion, handlers);
      assert.deepEqual(calls, [{ tears: 1, darkEyes: Number(!patch.brightEyes), brightEyes: Number(Boolean(patch.brightEyes)) }]);
      return true;
    });
  }
});

test('eye-effect events preflight the loaded actor and the final merged eye requests atomically', () => {
  const caps = { supportedExpressions: ['neutral', 'happy'], supportedPostures: ['idle'], posture: 'idle',
    eyeEffectIds: ['tears', 'darkEyes'], eyeEffects: {} };
  const calls = [];
  const handlers = { setExpression: value => calls.push(value), setEyeEffects: patch => calls.push(patch),
    validateEvent: event => validatePerformanceRequest(event, caps) };
  const apply = eyeEffects => dispatchPerformanceEvent({ expression: 'happy', eyeEffects }, handlers);
  for (const sweat of ['auto', 0, 1]) assert.throws(() => apply({ darkEyes: 1, sweat }), { code: 'UNSUPPORTED_OPTION' });
  assert.throws(() => apply({ darkEyes: NaN }));
  assert.deepEqual(calls, []);
  apply({ darkEyes: .6 });
  assert.deepEqual(calls.splice(0), ['happy', { darkEyes: 1 }]);

  caps.eyeEffectIds.push('sweat', 'stars', 'hearts');
  caps.eyeEffects.stars = { requested: 1 };
  assert.throws(() => apply({ sweat: 0, hearts: 1 }), { code: 'INCOMPATIBLE_OPTIONS' });
  assert.deepEqual(calls, []);
  apply({ darkEyes: 'auto', sweat: 0, stars: 0, hearts: 1 });
  assert.deepEqual(calls, ['happy', { darkEyes: 'auto', sweat: 0, stars: 0, hearts: 1 }]);
});
