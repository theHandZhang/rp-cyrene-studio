import test from 'node:test';
import assert from 'node:assert/strict';
import { ActionFaceController, ACTION_FACE_TRANSITION_DURATION } from '../../src/animation/action-face-controller.js';
import { ExpressionController, EXPRESSION_IDS } from '../../src/animation/expression-controller.js';
import { PostureController, POSTURE_IDS } from '../../src/animation/posture-controller.js';
import { PostureFaceController } from '../../src/animation/posture-face-controller.js';

const near = (a, b, e = 1e-10) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const body = (activePosture = 'idle', posture = activePosture, bodyStage = activePosture === 'idle' ? 'idle' : 'hold') => ({ activePosture, posture, bodyStage });
const create = options => new ActionFaceController({ prayer: { pose: 'pray_closed' }, ...options });
function expression(id = 'neutral', intensity = 1) {
  const c = new ExpressionController({ blinkInterval: [.1, .1], blinkDuration: .2, blinkProfile: [0, 1, 0], random: () => 0 });
  c.setAutoBlink(false); c.setExpression(id); c.setIntensity(intensity); c.update(.3);
  return c;
}
const policy = (defaultExpression, allowedExpressions = [defaultExpression]) => ({ defaultExpression, recommendedExpressions: [defaultExpression], allowedExpressions });
const sample = c => ({ ...c.getState(), rawBlinkWeight: c.blinkWeight });
function valid(state) {
  near(Object.values(state.poseWeights).reduce((total, value) => total + value, 0), 1);
  for (const value of Object.values(state.poseWeights)) assert.ok(Number.isFinite(value) && value >= 0 && value <= 1);
  assert.equal(state.blushWeight, state.poseWeights.shy);
}

test('all ordinary action policies start free; prayer is fixed but accepts stored daily faces', () => {
  const a = create();
  const expected = { idle: 'neutral', think: 'doubt', akimbo: 'pout', talk: 'gentle', hold_arm: 'serious', spread: 'awkward', chest: 'gentle', worry: 'aggrieved', cover_mouth: 'playful', cup_ear: 'neutral', wave: 'neutral', shy_hands: 'neutral', reach_out: 'neutral', cheek_rest: 'neutral', shush: 'neutral', heart_chest: 'neutral', hug_self: 'neutral', skirt_lift: 'neutral' };
  assert.equal(ACTION_FACE_TRANSITION_DURATION, .2);
  assert.deepEqual(Object.keys(a.getPolicies()), POSTURE_IDS);
  assert.ok(a.getPolicy('skirt_lift').recommendedExpressions.includes('disdain'));
  for (const posture of POSTURE_IDS) {
    const p = a.getPolicy(posture);
    if (posture !== 'pray') {
      assert.equal(p.defaultExpression, expected[posture]);
      assert.deepEqual(p.allowedExpressions, EXPRESSION_IDS);
      assert.ok(p.recommendedExpressions.includes(p.defaultExpression));
    } else assert.deepEqual(p, policy('pray_closed'));
    for (const id of EXPRESSION_IDS) assert.equal(a.canSelectExpression(id, posture), true);
  }
  for (const id of ['pray_closed', 'wink', 'blinkClosed', '__proto__', 'toString', null, {}]) assert.equal(a.canSelectExpression(id, 'pray'), false);
  assert.equal(a.canSelectExpression('shy', 'unknown'), false);
});

test('loaded capabilities filter suggestions and are never invented for legacy resources', () => {
  const a = create({ supportedExpressions: ['neutral', 'gentle'], supportedPostures: ['idle', 'pray', 'think'] });
  assert.deepEqual(a.getPolicy('think'), policy('neutral', ['neutral', 'gentle']));
  assert.deepEqual(a.getPolicy('idle').recommendedExpressions, ['neutral', 'gentle']);
  assert.equal(a.getPolicy('worry'), false);
  assert.equal(a.setPolicy('worry', policy('gentle')), false);
  assert.equal(a.canSelectExpression('sleepy', 'pray'), false);
  assert.equal(a.setPolicy('think', policy('doubt')), false);
  assert.throws(() => create({ supportedExpressions: [] }), RangeError);
  assert.throws(() => create({ supportedExpressions: ['happy'] }), RangeError);
  assert.throws(() => create({ supportedExpressions: ['neutral', 'neutral'] }), RangeError);
  assert.throws(() => create({ supportedExpressions: ['neutral', 'wink'] }), RangeError);
  assert.throws(() => create({ supportedPostures: ['pray'] }), RangeError);
  assert.throws(() => create({ supportedPostures: ['idle'] }), RangeError);
  const legacy = new ActionFaceController({ supportedExpressions: ['neutral'], supportedPostures: ['idle', 'pray'], prayer: null });
  assert.equal(legacy.isLocked(body('pray')), false, 'Do not claim an unloaded prayer face is rendered');
});

test('policy patches, reset, and all returned snapshots have independent array ownership', () => {
  const a = create(), input = policy('pout', ['pout', 'shy']);
  assert.equal(a.setPolicy('akimbo', input), true);
  input.allowedExpressions.push('angry'); input.recommendedExpressions[0] = 'angry';
  assert.deepEqual(a.getPolicy('akimbo'), policy('pout', ['pout', 'shy']));
  const all = a.getPolicies(), one = a.getPolicy('akimbo');
  all.akimbo.allowedExpressions.length = 0; one.recommendedExpressions.push('angry'); one.defaultExpression = 'shy';
  assert.deepEqual(a.getPolicy('akimbo'), policy('pout', ['pout', 'shy']));
  assert.equal(a.setPolicy('akimbo', { defaultExpression: 'shy' }), true);
  assert.equal(a.getPolicy('akimbo').defaultExpression, 'shy');
  assert.equal(a.resetPolicy('akimbo'), true);
  assert.equal(a.getPolicy('akimbo').defaultExpression, 'pout');
  assert.deepEqual(a.getPolicy('akimbo').allowedExpressions, EXPRESSION_IDS);
  for (const id of ['pray', 'toString', '__proto__', undefined, {}, ['idle']]) {
    assert.equal(a.setPolicy(id, policy('shy')), false);
    assert.equal(a.resetPolicy(id), false);
  }
});

test('invalid policy input is rejected atomically without invoking getters', () => {
  const a = create(); let getters = 0;
  const accessor = { get defaultExpression() { getters++; return 'shy'; } };
  const arrayAccessor = ['shy']; Object.defineProperty(arrayAccessor, '0', { get() { getters++; return 'shy'; } });
  const sparse = new Array(1), decorated = ['shy']; decorated.extra = true;
  const invalid = [null, [], 0, 'shy', {}, new Date(), Object.create({ defaultExpression: 'shy' }), accessor,
    { extra: true }, { [Symbol('policy')]: true }, { allowedExpressions: [] }, { defaultExpression: null },
    { defaultExpression: 'pray_closed' }, { allowedExpressions: ['shy', 'shy'] }, { recommendedExpressions: ['shy', 'shy'] },
    { allowedExpressions: arrayAccessor }, { allowedExpressions: sparse }, { allowedExpressions: decorated },
    { allowedExpressions: ['missing'], defaultExpression: 'missing', recommendedExpressions: ['missing'] },
    { ...policy('shy'), defaultExpression: 'gentle' }, { ...policy('shy'), recommendedExpressions: ['gentle'] },
    { allowedExpressions: undefined }, { recommendedExpressions: null }, JSON.parse('{"__proto__":{"bad":true}}')];
  const before = a.getPolicies();
  for (const input of invalid) {
    assert.equal(a.setPolicy('think', input), false);
    assert.deepEqual(a.getPolicies(), before);
  }
  assert.equal(getters, 0);
  assert.equal(a.setPolicy('think', Object.assign(Object.create(null), policy('shy'))), true);
});

test('selection uses requested target while effective constraints follow active entry and exit', () => {
  const a = create(), e = expression('pout');
  a.setPolicy('think', policy('doubt')); a.setPolicy('akimbo', policy('pout'));
  assert.equal(a.canSelectExpression('pout', 'akimbo'), true);
  assert.equal(a.canSelectExpression('pout', 'think'), false);
  for (const stage of ['enter', 'hold', 'exit']) {
    const s = a.update(.3, sample(e), body('think', 'akimbo', stage));
    assert.equal(s.actionFacePolicyOwner, 'think'); assert.equal(s.effectiveExpression, 'doubt');
    assert.equal(s.expression, 'pout'); assert.equal(s.requestedExpression, 'pout');
    assert.equal(s.poseWeights.doubt, 1); assert.equal(s.postureFaceLocked, false); assert.equal(s.canWink, true);
    assert.equal(s.requestedActionPolicy.defaultExpression, 'pout'); assert.equal(s.activeActionPolicy.defaultExpression, 'doubt'); valid(s);
  }
  let s = a.update(0, sample(e), body('akimbo', 'akimbo', 'enter'));
  assert.equal(s.poseWeights.doubt, 1, 'No jump on actual action boundary');
  assert.equal(s.actionFaceTransitioning, true);
  s = a.update(.1, sample(e), body('akimbo')); near(s.poseWeights.doubt, .5); near(s.poseWeights.pout, .5);
  s = a.update(.1, sample(e), body('akimbo')); assert.equal(s.poseWeights.pout, 1); valid(s);
});

test('expression-first preserves the stored face; action-first offers only allowed choices', () => {
  const a = create(), e = expression('shy', .4), before = e.getState();
  a.setPolicy('cover_mouth', policy('playful', ['playful', 'gentle']));
  a.update(0, sample(e), body());
  let s = a.update(.2, sample(e), body('cover_mouth'));
  near(s.poseWeights.playful, .4); near(s.poseWeights.neutral, .6);
  assert.deepEqual(e.getState(), before); assert.deepEqual(s.baseWeights, before.baseWeights);
  assert.equal(s.expression, 'shy'); assert.equal(s.requestedExpression, 'shy'); assert.equal(s.actionFaceConstrained, true);
  assert.equal(a.canSelectExpression('shy', 'cover_mouth'), false);
  assert.equal(a.canSelectExpression('gentle', 'cover_mouth'), true);
  s = a.update(.2, sample(e), body());
  assert.equal(s.effectiveExpression, 'shy'); near(s.poseWeights.shy, .4);
  a.update(.2, sample(e), body('cover_mouth'));
  e.setExpression('gentle'); e.update(.3); s = a.update(.2, sample(e), body('cover_mouth'));
  assert.equal(s.effectiveExpression, 'gentle'); near(s.poseWeights.gentle, .4);
  s = a.update(.2, sample(e), body());
  assert.equal(s.effectiveExpression, 'gentle', 'Exit must not restore stale entry snapshot'); valid(s);
});

test('ordinary free defaults never silently replace a compatible current face', () => {
  const a = create();
  for (const id of EXPRESSION_IDS) for (const posture of POSTURE_IDS.filter(id => id !== 'pray')) {
    const e = expression(id, .4), b = sample(e), s = a.update(.3, b, body(posture));
    assert.deepEqual(s.baseWeights, b.baseWeights); assert.equal(s.expression, id);
    assert.equal(s.effectiveExpression, id); assert.equal(s.actionFaceConstrained, false);
    for (const [key, weight] of Object.entries(b.poseWeights)) assert.equal(s.poseWeights[key], weight);
  }
});

test('compose is pure, zero-time requests stay continuous, pause and suspension freeze fades', () => {
  const a = create(), e = expression('shy');
  a.update(.2, sample(e), body('think')); a.setPolicy('think', policy('doubt'));
  const before = a.compose(sample(e), body('think')).poseWeights;
  for (let i = 0; i < 20; i++) assert.deepEqual(a.compose(sample(e), body('think')).poseWeights, before);
  assert.deepEqual(a.update(0, sample(e), body('think')).poseWeights, before);
  a.update(.1, sample(e), body('think')); const half = a.compose(sample(e), body('think'));
  near(half.poseWeights.shy, .5); near(half.poseWeights.doubt, .5);
  for (const dt of [0, -1, NaN, Infinity, undefined, '1']) assert.deepEqual(a.update(dt, sample(e), body('think')), half);
  e.setPaused(true); const paused = a.update(100, sample(e), body('think'));
  assert.deepEqual(paused.poseWeights, half.poseWeights); assert.equal(paused.actionFaceTransitioning, true);
  e.setPaused(false); e.setSuspended(true);
  assert.deepEqual(a.update(100, sample(e), body('think')).poseWeights, half.poseWeights);
  e.setSuspended(false);
  assert.equal(a.update(.1, sample(e), body('think')).poseWeights.doubt, 1);
});

test('rapid policy and amplitude reversals start from displayed weights and reach exact latest endpoint', () => {
  const a = create(), e = expression('neutral'); a.update(0, sample(e), body('think'));
  for (let i = 0; i < 60; i++) {
    const id = i % 2 ? 'shy' : 'doubt';
    const before = a.compose(sample(e), body('think')).poseWeights;
    assert.equal(a.setPolicy('think', policy(id)), true);
    assert.deepEqual(a.update(0, sample(e), body('think')).poseWeights, before);
    valid(a.update(.017, sample(e), body('think')));
  }
  e.setIntensity(.4); a.setPolicy('think', policy('shy'));
  const s = a.update(Number.MAX_VALUE, sample(e), body('think'));
  near(s.poseWeights.shy, .4); near(s.poseWeights.neutral, .6); near(s.blushWeight, .4); assert.equal(s.actionFaceTransitioning, false);
  assert.equal(a.resetPolicy('think'), true);
  assert.equal(a.update(.2, sample(e), body('think')).poseWeights.neutral, 1);
});

test('repeated requests and recommendation-only edits do not restart action face fades', () => {
  const a = create(), e = expression('shy');
  a.setPolicy('think', policy('doubt')); a.update(.1, sample(e), body('think'));
  for (let i = 0; i < 20; i++) {
    a.setPolicy('think', policy('doubt'));
    near(a.update(0, sample(e), body('think')).poseWeights.doubt, .5);
  }
  assert.equal(a.setPolicy('think', { recommendedExpressions: [] }), true);
  const s = a.update(.1, sample(e), body('think'));
  assert.equal(s.poseWeights.doubt, 1); assert.equal(s.actionFaceTransitioning, false);
});

test('Wink owns its full peak on limited actions and restores latest effective Shy at exact amplitude', () => {
  const a = create(), e = expression('angry', .4); a.setPolicy('think', policy('shy'));
  near(a.update(.2, sample(e), body('think')).blushWeight, .4);
  e.triggerWink(); e.update(.2);
  let s = a.update(.2, sample(e), body('think'));
  assert.equal(s.poseWeights.wink, 1); assert.equal(s.blushWeight, 0); assert.equal(s.blinkWeight, 0); assert.equal(s.canWink, true); valid(s);
  a.setPolicy('think', policy('gentle')); e.update(.1); a.update(.1, sample(e), body('think'));
  a.setPolicy('think', policy('shy')); e.update(1); s = a.update(.2, sample(e), body('think'));
  near(s.poseWeights.shy, .4); near(s.blushWeight, .4); assert.equal(s.gesture, null); valid(s);
});

test('closed-eye fallback attenuates native Blink by the effective mixture exactly once', () => {
  for (const id of ['closed_smile', 'calm_closed']) for (const intensity of [0, .4, 1]) {
    const a = create(), e = expression('shy', intensity), base = { ...sample(e), rawBlinkWeight: 1, blinkWeight: 1 };
    a.setPolicy('think', policy(id));
    const s = a.update(.2, base, body('think'));
    near(s.poseWeights[id], intensity); near(s.blinkWeight, 1 - intensity); valid(s);
  }
  const a = create(), e = expression('neutral'), base = { ...sample(e), rawBlinkWeight: 1, blinkWeight: 1 };
  a.setPolicy('think', policy('closed_smile'));
  near(a.update(.1, base, body('think')).blinkWeight, .5);
  a.update(.1, base, body('think')); a.setPolicy('think', policy('calm_closed'));
  for (let i = 0; i < 20; i++) near(a.update(.01, base, body('think')).blinkWeight, 0);
  e.triggerWink(); e.update(.2);
  assert.equal(a.update(.2, sample(e), body('think')).poseWeights.wink, 1, 'Ordinary closed-eye fallback must not become prayer lock');
});

test('open fallback can recover raw Blink hidden by a fully closed underlying request', () => {
  const a = create(), e = expression('closed_smile'); a.setPolicy('think', policy('gentle'));
  const base = { ...sample(e), rawBlinkWeight: 1, blinkWeight: 0 };
  const s = a.update(.2, base, body('think'));
  assert.equal(s.poseWeights.gentle, 1); assert.equal(s.blinkWeight, 1); assert.equal(s.expression, 'closed_smile'); valid(s);
  const legacy = { ...base }; delete legacy.rawBlinkWeight;
  assert.equal(a.compose(legacy, body('think')).blinkWeight, 0, 'Without raw phase information the legacy fallback must remain conservative');
});

test('default action wrapper preserves the original prayer controller composition field-for-field', () => {
  const a = create(), old = new PostureFaceController(), e = expression('shy', .4);
  for (const [dt, b] of [[0, body()], [.1, body('think', 'pray', 'exit')], [.1, body('pray', 'pray', 'enter')],
    [.5, body('pray')], [.1, body('pray', 'think', 'exit')], [.1, body('think')], [.1, body('think')]]) {
    const base = sample(e); old.update(dt, b);
    const expected = old.compose(base, b), actual = a.update(dt, base, b);
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(actual[key], value, key);
    valid(actual);
  }
});

test('prayer requested behind another finite stage locks immediately and retains latest stored face', () => {
  const a = create(), e = expression('shy', .4);
  const pending = body('talk', 'pray', 'once');
  let s = a.update(0, sample(e), pending);
  assert.equal(s.postureFaceLocked, true); assert.equal(s.canWink, false); assert.equal(s.prayerFaceWeight, 0);
  a.update(.2, sample(e), pending);
  e.setExpression('sad'); e.setIntensity(0); e.update(.3);
  s = a.update(.2, sample(e), body('pray'));
  assert.equal(s.poseWeights.pray_closed, 1); assert.equal(s.blinkWeight, 0); assert.equal(s.blushWeight, 0);
  e.setExpression('shy'); e.setIntensity(.7); e.update(.3);
  s = a.update(.1, sample(e), body('pray', 'think', 'exit'));
  assert.equal(s.poseWeights.pray_closed, 1); assert.equal(s.expression, 'shy');
  s = a.update(.1, sample(e), body('think', 'think', 'enter'));
  near(s.poseWeights.pray_closed, .5); near(s.poseWeights.shy, .35); assert.equal(s.canWink, false);
  e.setExpression('happy'); e.update(.3);
  s = a.update(.1, sample(e), body('think'));
  assert.equal(s.canWink, true); near(s.poseWeights.happy, .7); assert.equal(s.blushWeight, 0); valid(s);
});

test('prayer release respects next active limited action, then restores current ordinary request on exit', () => {
  const a = create(), e = expression('shy', .4); a.setPolicy('think', policy('doubt'));
  a.update(.2, sample(e), body('pray'));
  a.update(.1, sample(e), body('pray', 'think', 'exit'));
  let s = a.update(.2, sample(e), body('think', 'think', 'enter'));
  near(s.poseWeights.doubt, .4); assert.equal(s.poseWeights.pray_closed, 0); assert.equal(s.expression, 'shy');
  assert.equal(s.actionFaceConstrained, true); assert.equal(s.postureFaceLocked, false); valid(s);
  s = a.update(.2, sample(e), body());
  near(s.poseWeights.shy, .4); assert.equal(s.expression, 'shy'); valid(s);
});

test('prayer fade-out reversal and cancelled queued prayer never snap the face or drop the lock early', () => {
  const a = create(), e = expression('gentle');
  a.update(.2, sample(e), body('think', 'pray', 'exit'));
  let s = a.update(.1, sample(e), body('think', 'think', 'exit'));
  near(s.prayerFaceWeight, .5); assert.equal(s.postureFaceLocked, true);
  const weights = s.poseWeights;
  s = a.update(0, sample(e), body('think', 'pray', 'exit'));
  assert.deepEqual(s.poseWeights, weights); assert.equal(s.canWink, false);
  s = a.update(.2, sample(e), body('pray', 'pray', 'enter'));
  assert.equal(s.poseWeights.pray_closed, 1); valid(s);
});

test('Talk automatic completion restores the latest face without resetting body clocks', () => {
  const a = create(), e = expression('shy', .4);
  const b = new PostureController({ postures: { pray: { enterDuration: .5, holdDuration: 1, exitDuration: .4 }, talk: { onceDuration: 1 } } });
  a.setPolicy('talk', policy('gentle')); b.update(5); b.request('talk');
  let s = a.update(.2, sample(e), b.update(.2)); near(s.poseWeights.gentle, .4);
  const before = b.getState(); a.update(.1, sample(e), before); assert.deepEqual(b.getState(), before);
  b.update(.8); assert.equal(b.getState().posture, 'idle');
  s = a.update(.2, sample(e), b.getState()); near(s.poseWeights.shy, .4); near(b.getState().idleTime, 6); valid(s);
});

test('composition and policy diagnostics cannot mutate future output through returned arrays or weights', () => {
  const a = create(), e = expression('neutral'); a.setPolicy('think', policy('shy'));
  const s = a.update(.2, sample(e), body('think'));
  s.poseWeights.shy = 0; s.actionFaceBaseWeights.shy = 0;
  s.activeActionPolicy.allowedExpressions.push('angry'); s.requestedActionPolicy.defaultExpression = 'angry';
  const next = a.compose(sample(e), body('think'));
  assert.equal(next.poseWeights.shy, 1); assert.equal(next.actionFaceBaseWeights.shy, 1);
  assert.equal(next.activeActionPolicy.defaultExpression, 'shy'); assert.equal(a.canSelectExpression('angry', 'think'), false);
});
