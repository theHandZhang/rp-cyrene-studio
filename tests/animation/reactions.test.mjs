import test from 'node:test';
import assert from 'node:assert/strict';
import { ExpressionController, EXPRESSION_IDS, POSE_IDS, SLEEPY_BLINK_SLOWDOWN, WINK_TIMING } from '../../src/animation/expression-controller.js';
import { ActionFaceController, ACTION_FACE_TRANSITION_DURATION } from '../../src/animation/action-face-controller.js';
import { BlushController } from '../../src/animation/blush-controller.js';
import { PostureController, POSTURE_IDS } from '../../src/animation/posture-controller.js';
import { parsePerformanceEvent, dispatchPerformanceEvent, validatePerformanceRequest } from '../../src/animation/performance-event.js';

// Additive QA: no runtime, legacy test, source asset or package changes.
const reactions = ['expectant', 'resigned', 'disdain'];
const pairs = [
  ['looking_forward', 'expectant', 'idle'], ['oh_well', 'resigned', 'spread'],
  ['not_impressed', 'disdain', 'hold_arm'],
];
const oldExpressions = ['neutral', 'happy', 'proud', 'shy', 'angry', 'gentle', 'surprise', 'trouble', 'sad', 'closed_smile', 'doubt', 'pout', 'calm_closed', 'aggrieved', 'awkward', 'serious', 'playful', 'sleepy'];
const oldDefaults = { idle: 'neutral', think: 'doubt', akimbo: 'pout', talk: 'gentle', hold_arm: 'serious', spread: 'awkward', chest: 'gentle', worry: 'aggrieved', cover_mouth: 'playful', pray: 'pray_closed', cup_ear: 'neutral', wave: 'neutral', shy_hands: 'neutral', reach_out: 'neutral', cheek_rest: 'neutral', shush: 'neutral', heart_chest: 'neutral', hug_self: 'neutral', skirt_lift: 'neutral' };
const body = (id = 'idle', destination = id, stage = id === 'idle' ? 'idle' : 'hold') => ({ posture: destination, activePosture: id, bodyStage: stage });
const near = (a, b, epsilon = 1e-10) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < epsilon, `${a} != ${b}`);
const normalized = weights => { near(Object.values(weights).reduce((sum, n) => sum + n, 0), 1); assert.ok(Object.values(weights).every(n => Number.isFinite(n) && n >= 0 && n <= 1)); };
const expression = () => { const c = new ExpressionController(); c.setAutoBlink(false); return c; };
const action = () => new ActionFaceController({ prayer: { pose: 'pray_closed' } });

function handlers(calls, validateEvent) {
  return { setExpression: x => calls.push(['face', x]), setPosture: x => calls.push(['body', x]),
    triggerWink: () => calls.push(['wink']), setBlush: x => calls.push(['blush', x]), validateEvent };
}

test('reactions whitelist is exactly additive, with corresponding pose IDs and no aliases', () => {
  assert.deepEqual(EXPRESSION_IDS, [...oldExpressions, ...reactions, 'sulky', 'hold_tears', 'stunned', 'tender', 'bite_lip']);
  assert.deepEqual(POSE_IDS, [...EXPRESSION_IDS, 'wink']);
  const c = expression(); c.setExpression('doubt'); c.update(.3); const before = c.getState();
  for (const id of ['constructor', '__proto__', '期待', 'Expectation', 'face_expectant', 'expectant ', '/assets/face_nervous.glb', null, {}]) {
    assert.equal(c.setExpression(id), false); assert.deepEqual(c.getState(), before);
    assert.throws(() => parsePerformanceEvent({ expression: id, posture: 'idle' }));
  }
  assert.equal(c.setExpression(undefined), false); assert.deepEqual(c.getState(), before);
});

for (const id of reactions) {
  test(`reactions ${id}: exact 0/40/100%, normalized transitions, old Shy blush clears`, () => {
    const c = expression(); c.setExpression('shy'); c.update(.3); assert.equal(c.getState().blushWeight, 1);
    assert.equal(c.setExpression(id), true);
    c.update(.07); let s = c.getState(); assert.equal(s.transitioning, true); assert.ok(s.poseWeights[id] > 0 && s.poseWeights[id] < 1); normalized(s.poseWeights);
    c.update(.3); assert.equal(c.getState().blushWeight, 0);
    for (const intensity of [0, .4, 1]) {
      c.setIntensity(intensity); c.update(.3); s = c.getState();
      assert.equal(s.expression, id); near(s.poseWeights[id], intensity); near(s.poseWeights.neutral, 1 - intensity);
      assert.equal(s.blushWeight, 0); assert.equal(s.blinkTimeScale, 1); normalized(s.poseWeights);
    }
  });

  test(`reactions ${id}: Wink peak is complete; latest new face/intensity recovers with unchanged timing`, () => {
    const c = expression(); c.setExpression('sleepy'); c.update(.3);
    assert.equal(c.triggerWink(), true); c.update(WINK_TIMING.attack);
    assert.equal(c.getState().poseWeights.wink, 1); assert.equal(c.getState().blinkWeight, 0);
    assert.equal(c.triggerWink(), false); assert.equal(c.getState().winkCount, 1);
    for (const target of reactions) c.setExpression(target);
    c.setExpression(id); c.setIntensity(.4); c.update(WINK_TIMING.hold);
    assert.equal(c.getState().poseWeights.wink, 1);
    c.update(WINK_TIMING.release + 1e-10); const s = c.getState();
    assert.equal(s.gesture, null); near(s.poseWeights[id], .4); near(s.poseWeights.neutral, .6);
    assert.equal(s.blinkTimeScale, 1); assert.equal(s.blushWeight, 0); normalized(s.poseWeights);
  });

  test(`reactions ${id}: ordinary Blink retains base emotion and obeys pause/suspension`, () => {
    const c = new ExpressionController({ blinkInterval: [.1, .1], blinkDuration: .2 });
    c.setAutoBlink(false); c.setExpression(id); c.setIntensity(.4); c.update(.3); c.setAutoBlink(true); c.update(.15);
    const blinking = c.getState(); assert.ok(blinking.blinkWeight > 0); assert.ok(blinking.blinkPhase > 0); near(blinking.blinkTimeScale, 1);
    near(blinking.poseWeights[id], .4); near(blinking.poseWeights.neutral, .6);
    c.setPaused(true); const paused = c.getState(); c.update(100); assert.deepEqual(c.getState(), paused);
    c.setPaused(false); c.setSuspended(true); const hidden = c.getState(); c.update(100); assert.deepEqual(c.getState(), hidden);
    c.setSuspended(false); c.update(.2); assert.equal(c.getState().blinkPhase, null); assert.equal(c.getState().blinkWeight, 0);
    near(c.getState().poseWeights[id], .4); c.setAutoBlink(false); assert.equal(c.getState().blinkWeight, 0);
  });

  test(`reactions ${id}: valid event pairs and every invalid field reject before all handlers`, () => {
    for (const posture of new Set(['idle', 'pray', ...pairs.map(p => p[2])])) {
      const calls = [], h = handlers(calls);
      const good = { expression: id, posture, gesture: 'wink', blush: { face: { mode: 'manual', value: .4 }, ears: { mode: 'manual', value: 0 } } };
      assert.deepEqual(parsePerformanceEvent(JSON.stringify(good)), good);
      dispatchPerformanceEvent(good, h); assert.deepEqual(calls.map(c => c[0]), ['face', 'body', 'blush', 'wink']);
      for (const bad of [
        { ...good, gesture: 'execute' }, { ...good, posture: 'constructor' }, { ...good, duration: 2 },
        { ...good, expression: 'face_' + id }, { ...good, blush: { face: { mode: 'manual', value: .4 }, ears: { mode: 'manual', value: 2 } } },
        { ...good, blush: { face: { mode: 'manual', value: .4 }, ears: { mode: 'auto' } } },
        { ...good, blush: { ears: { mode: 'manual', value: .8 }, face: { mode: 'auto' } } },
        JSON.parse(`{"expression":"${id}","posture":"idle","__proto__":{}}`),
      ]) { calls.length = 0; assert.throws(() => dispatchPerformanceEvent(bad, h)); assert.deepEqual(calls, []); }
      calls.length = 0;
      assert.throws(() => dispatchPerformanceEvent(good, { ...h, setBlush: undefined })); assert.deepEqual(calls, []);
    }
  });

  test(`reactions ${id}: action default/recommended/allowed accepts it, fallback preserves latest request`, () => {
    const c = expression(), a = action(); c.setExpression('shy'); c.setIntensity(.4); c.update(.3);
    const policy = { defaultExpression: id, allowedExpressions: [id], recommendedExpressions: [id] };
    assert.equal(a.setPolicy('think', policy), true); assert.deepEqual(a.getPolicy('think'), policy);
    a.update(.3, c.getState(), body('think')); let s = a.compose(c.getState(), body('think'));
    assert.equal(s.expression, 'shy'); assert.equal(s.effectiveExpression, id); near(s.poseWeights[id], .4); near(s.baseWeights.shy, .4);
    assert.equal(s.actionFaceConstrained, true); assert.equal(s.blushWeight, 0);
    assert.equal(a.canSelectExpression(id, 'think'), true); assert.equal(a.canSelectExpression('shy', 'think'), false);
    const latest = reactions[(reactions.indexOf(id) + 1) % reactions.length];
    c.setExpression(latest); c.update(.3); a.update(.3, c.getState(), body('think', 'idle', 'exit'));
    s = a.compose(c.getState(), body('think', 'idle', 'exit')); assert.equal(s.effectiveExpression, id); assert.equal(s.expression, latest);
    const beforeRelease = s.poseWeights;
    a.update(0, c.getState(), body()); assert.deepEqual(a.compose(c.getState(), body()).poseWeights, beforeRelease);
    a.update(ACTION_FACE_TRANSITION_DURATION / 2, c.getState(), body()); s = a.compose(c.getState(), body());
    assert.equal(s.actionFaceTransitioning, true); assert.ok(s.poseWeights[id] > 0 && s.poseWeights[latest] > 0); normalized(s.poseWeights);
    c.setPaused(true); const frozen = a.compose(c.getState(), body()); a.update(100, c.getState(), body()); assert.deepEqual(a.compose(c.getState(), body()), frozen);
    c.setPaused(false); a.update(.3, c.getState(), body()); s = a.compose(c.getState(), body()); near(s.poseWeights[latest], .4); assert.equal(s.actionFaceOverrideActive, false);
    assert.equal(a.setPolicy('think', { allowedExpressions: [latest] }), false); assert.deepEqual(a.getPolicy('think'), policy);
    assert.equal(a.resetPolicy('think'), true); assert.equal(a.getPolicy('think').defaultExpression, 'doubt');
  });

  test(`reactions ${id}: manual-only face/ear redness, explicit zeros and prayer gate preserve memory`, () => {
    const c = expression(), a = action(), b = new BlushController();
    c.setExpression('shy'); c.update(.3); let s = b.compose(a.compose(c.getState(), body()));
    assert.equal(s.faceBlushWeight, 0); assert.equal(s.earBlushWeight, 0);
    assert.equal(s.blush.face.mode, 'manual'); assert.equal(s.blush.ears.mode, 'manual');
    c.setExpression(id); c.update(.3);
    b.set({ face: { mode: 'manual', value: .4 }, ears: { mode: 'manual', value: .8 } }); b.update(.3);
    for (const intensity of [0, .4, 1]) {
      c.setIntensity(intensity); c.update(.3); a.update(.3, c.getState(), body()); s = b.compose(a.compose(c.getState(), body()));
      near(s.faceBlushWeight, .4); near(s.earBlushWeight, .8);
    }
    c.triggerWink(); c.update(.2); s = b.compose(a.compose(c.getState(), body())); near(s.faceBlushWeight, .4); near(s.earBlushWeight, .8);
    c.update(.5); a.update(.3, c.getState(), body('pray')); s = b.compose(a.compose(c.getState(), body('pray')));
    assert.equal(s.faceBlushWeight, 0); assert.equal(s.earBlushWeight, 0); near(s.blush.face.value, .4); near(s.blush.ears.value, .8);
    b.set({ face: { mode: 'manual', value: 0 } }); b.update(.3); a.update(.3, c.getState(), body()); s = b.compose(a.compose(c.getState(), body()));
    assert.equal(s.faceBlushWeight, 0); near(s.earBlushWeight, .8);
    assert.equal(b.set({ face: { mode: 'auto' }, ears: { mode: 'auto' } }), false);
    assert.deepEqual(b.compose(a.compose(c.getState(), body())), s);
    assert.equal(b.set({ ears: { mode: 'manual', value: 0 } }), true); b.update(.3);
    c.setExpression('shy'); c.update(.3); a.update(.3, c.getState(), body()); s = b.compose(a.compose(c.getState(), body()));
    assert.equal(s.faceBlushWeight, 0); assert.equal(s.earBlushWeight, 0);
  });
}

test('reactions rapid retargets snapshot the current mixture, and paused requests do not move the face', () => {
  const c = expression(); c.setExpression('expectant'); c.update(.09); const inFlight = c.getState().poseWeights;
  c.setExpression('resigned'); c.setExpression('disdain'); c.setExpression('trouble'); c.update(0);
  assert.deepEqual(c.getState().poseWeights, inFlight); c.update(.08); normalized(c.getState().poseWeights);
  c.setPaused(true); const frozen = c.getState(); c.update(999); assert.deepEqual(c.getState(), frozen);
  c.setExpression('expectant'); c.setIntensity(.4); assert.deepEqual(c.getState().poseWeights, frozen.poseWeights);
  c.setPaused(false); c.update(.3); near(c.getState().poseWeights.expectant, .4); near(c.getState().poseWeights.neutral, .6);
  assert.equal(c.getState().transitioning, false);
});

test('reactions expand every ordinary allowlist and append suggestions without changing old defaults', () => {
  const a = action(); assert.deepEqual([...a.supportedPostures], [...POSTURE_IDS]);
  for (const posture of POSTURE_IDS) {
    const p = a.getPolicy(posture); assert.equal(p.defaultExpression, oldDefaults[posture]);
    if (posture === 'pray') { assert.deepEqual(p.allowedExpressions, ['pray_closed']); continue; }
    assert.deepEqual(p.allowedExpressions, EXPRESSION_IDS);
    for (const id of reactions) assert.equal(a.canSelectExpression(id, posture), true);
  }
  for (const [, id, posture] of pairs) assert.ok(a.getPolicy(posture).recommendedExpressions.includes(id), `${posture} does not recommend ${id}`);
  const legacy = new ActionFaceController({ supportedExpressions: oldExpressions, supportedPostures: POSTURE_IDS });
  for (const id of reactions) {
    assert.equal(legacy.canSelectExpression(id, 'idle'), false);
    assert.equal(legacy.setPolicy('idle', { defaultExpression: id, recommendedExpressions: [id], allowedExpressions: [id] }), false);
  }
});

test('reactions runtime preflight is atomic for unavailable faces and checks the final action pair', () => {
  const a = action(), calls = []; a.setPolicy('think', { defaultExpression: 'serious', allowedExpressions: ['serious'], recommendedExpressions: ['serious'] });
  const context = { supportedExpressions: EXPRESSION_IDS, supportedPostures: POSTURE_IDS, posture: 'think', canSelectExpression: (id, posture) => a.canSelectExpression(id, posture) };
  const h = handlers(calls, e => validatePerformanceRequest(e, context));
  for (const id of reactions) {
    calls.length = 0;
    assert.throws(() => dispatchPerformanceEvent({ expression: id, blush: { ears: { mode: 'manual', value: .7 } } }, h)); assert.deepEqual(calls, []);
    for (const posture of ['idle', 'pray']) assert.doesNotThrow(() => validatePerformanceRequest({ expression: id, posture }, context));
    calls.length = 0;
    const unavailable = handlers(calls, e => validatePerformanceRequest(e, { ...context, supportedExpressions: oldExpressions }));
    assert.throws(() => dispatchPerformanceEvent({ expression: id, posture: 'idle', gesture: 'wink' }, unavailable)); assert.deepEqual(calls, []);
    dispatchPerformanceEvent({ expression: id, posture: 'idle' }, h); assert.deepEqual(calls, [['face', id], ['body', 'idle']]);
  }
  let getterRan = false; const accessor = { posture: 'idle', get expression() { getterRan = true; return 'expectant'; } };
  assert.throws(() => parsePerformanceEvent(accessor)); assert.equal(getterRan, false);
});

test('prayer owns the full natural closed face at zero amplitude, stores all new faces and restores only the latest after real exit', () => {
  const c = expression(), a = action(), b = new BlushController();
  const def = { enterDuration: .6, holdDuration: 1.5, exitDuration: .4 };
  const p = new PostureController({ postures: { pray: def, worry: def } });
  p.request('pray'); p.update(.7); a.update(.3, c.getState(), p.getState());
  for (const id of reactions) {
    assert.equal(a.canSelectExpression(id, 'pray'), true); c.setExpression(id); c.setIntensity(0); c.update(.3);
    b.set({ face: { mode: 'manual', value: .4 }, ears: { mode: 'manual', value: .8 } }); b.update(.3);
    a.update(.3, c.getState(), p.getState()); const s = b.compose(a.compose(c.getState(), p.getState()));
    assert.equal(s.expression, id); assert.equal(s.effectiveExpression, 'pray_closed'); assert.equal(s.poseWeights.pray_closed, 1);
    assert.equal(s.poseWeights.neutral, 0); assert.equal(s.canWink, false); assert.equal(s.blinkWeight, 0);
    assert.equal(s.faceBlushWeight, 0); assert.equal(s.earBlushWeight, 0); normalized(s.poseWeights);
  }
  assert.equal(a.setPolicy('pray', { defaultExpression: 'expectant' }), false); assert.equal(a.resetPolicy('pray'), false);
  c.setIntensity(.4); c.update(.3); p.request('worry'); a.update(.1, c.getState(), p.getState());
  assert.equal(p.getState().activePosture, 'pray'); assert.equal(a.compose(c.getState(), p.getState()).prayerFaceWeight, 1);
  p.update(.4); a.update(.1, c.getState(), p.getState()); let s = a.compose(c.getState(), p.getState()); near(s.prayerFaceWeight, .5); assert.equal(s.canWink, false);
  p.update(.7); a.update(.2, c.getState(), p.getState()); s = b.compose(a.compose(c.getState(), p.getState()));
  assert.equal(p.getState().activePosture, 'worry'); assert.equal(s.prayerFaceWeight, 0); assert.equal(s.canWink, true);
  near(s.poseWeights.disdain, .4); near(s.poseWeights.neutral, .6); near(s.faceBlushWeight, .4); near(s.earBlushWeight, .8);
});

function blinkDuration(id, intensity = 1) {
  const c = new ExpressionController({ blinkInterval: [.1, .1], blinkDuration: .2 });
  c.setAutoBlink(false); c.setExpression(id); c.setIntensity(intensity); c.update(.3); c.setAutoBlink(true);
  let start = null;
  for (let i = 0; i < 2000; i++) {
    c.update(.001); const s = c.getState();
    if (s.blinkPhase !== null && start === null) start = s.elapsed;
    else if (s.blinkPhase === null && start !== null) return s.elapsed - start;
  }
  assert.fail(`No complete Blink for ${id}`);
}

test('legacy sleepy and doubt keep their clocks, Wink timing and original defaults after adding reactions', () => {
  near(blinkDuration('doubt'), .2, .002);
  for (const intensity of [0, .4, 1]) near(blinkDuration('sleepy', intensity), .2 * (1 + (SLEEPY_BLINK_SLOWDOWN - 1) * intensity), .003);
  for (const id of reactions) near(blinkDuration(id), .2, .002);
  const c = expression(); c.setExpression('doubt'); c.update(.3); c.triggerWink(); c.update(.14); assert.equal(c.getState().winkWeight, 1);
  c.setExpression('sleepy'); c.setIntensity(.4); c.update(.19); assert.equal(c.getState().winkWeight, 1);
  c.update(.27 + 1e-10); near(c.getState().poseWeights.sleepy, .4); near(c.getState().blinkTimeScale, 1 / 1.56);
  assert.equal(action().getPolicy('think').defaultExpression, 'doubt');
});
