import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPTURE_STEP_SECONDS,
  CYRENE_FORM_SAMPLE_SECONDS,
  settleActorToCaptureFrame,
} from '../../src/viewer/capture-settle.js';

function createFakeActor({
  id = 'cyrene',
  posture = 'idle',
  actionSample = false,
  expression = 'happy',
  expressionIntensity = 'normal',
  cyreneForm = 'normal',
  faceBlush = 0,
  earBlush = 0,
  tearTrail = 'off',
  gaze = 'off',
  headAttitude = 'off',
  eyeEffects = { tears: { requested: 'auto', weight: 0 } },
  enterTicks = 0,
  actionBlendTicks = 0,
  morphSettleTicks = 0,
} = {}) {
  const log = [];
  let solveGarmentCalls = 0;
  let garmentRequestedDuringAdvance = 0;
  let state = {
    posture,
    activePosture: posture,
    actionSample,
    expression,
    effectiveExpression: expression,
    expressionIntensity,
    cyreneForm,
    cyreneFormSampleTime: cyreneForm === 'technique' ? CYRENE_FORM_SAMPLE_SECONDS : undefined,
    bodyStage: posture === 'idle' ? 'idle' : 'hold',
    bodyOneShot: false,
    bodyElapsed: 12.34,
    bodyTransitioning: false,
    actionTransitioning: false,
    transitioning: false,
    blushTransitioning: false,
    autoBlink: false,
    blinkWeight: 0,
    blush: { face: { value: faceBlush }, ...(id === 'cyrene' ? { ears: { value: earBlush } } : {}) },
    tearTrail,
    capabilities: {
      intensity: true,
      blush: true,
      earBlush: id === 'cyrene',
      eyeEffects: Object.keys(eyeEffects),
    },
    eyeEffects: Object.fromEntries(
      Object.entries(eyeEffects).map(([k, v]) => [k, { ...v }]),
    ),
    attention: {
      gaze,
      headAttitude,
      effectiveHeadAttitude: headAttitude,
      headAttitudeTransitioning: false,
      headAttitudeSuppressed: false,
    },
  };

  let ticks = 0;
  let headAppliedTick = null;
  let currentMorph = 0;

  const actor = {
    id,
    get ticks() { return ticks; },
    get log() { return log; },
    get solveGarmentCalls() { return solveGarmentCalls; },
    get garmentRequestedDuringAdvance() { return garmentRequestedDuringAdvance; },
    resetForCapture() {
      log.push(['resetForCapture']);
      ticks = 0;
      headAppliedTick = null;
      currentMorph = 0;
      state.posture = 'idle';
      state.activePosture = 'idle';
      state.actionSample = false;
      state.expression = 'neutral';
      state.effectiveExpression = 'neutral';
      state.expressionIntensity = 'normal';
      state.bodyStage = 'idle';
      state.bodyElapsed = 0;
      state.bodyTransitioning = false;
      state.actionTransitioning = false;
      state.transitioning = false;
      state.blushTransitioning = false;
      state.autoBlink = false;
      state.blinkWeight = 0;
      state.tearTrail = 'off';
      state.attention = {
        gaze: 'off',
        headAttitude: 'off',
        effectiveHeadAttitude: 'off',
        headAttitudeTransitioning: false,
        headAttitudeSuppressed: false,
      };
    },
    setCyreneFormStaticSample(seconds) {
      log.push(['setCyreneFormStaticSample', seconds]);
      state.cyreneFormSampleTime = seconds;
      return true;
    },
    setPosture(next) {
      log.push(['setPosture', next]);
      state.posture = next;
      state.activePosture = next;
      state.actionSample = false;
      if (next !== 'idle' && enterTicks > 0) {
        state.bodyStage = 'enter';
        state.bodyTransitioning = true;
      } else {
        state.bodyStage = next === 'idle' ? 'idle' : 'hold';
      }
      if (next !== 'idle' && actionBlendTicks > 0) state.actionTransitioning = true;
      return true;
    },
    setPostureSample(next) {
      log.push(['setPostureSample', next]);
      state.posture = next;
      state.activePosture = next;
      state.actionSample = true;
      state.bodyStage = 'hold';
      if (actionBlendTicks > 0) state.actionTransitioning = true;
      return true;
    },
    setExpression(next) {
      log.push(['setExpression', next]);
      state.expression = next;
      state.transitioning = morphSettleTicks > 0;
      state.effectiveExpression = morphSettleTicks > 0 ? null : next;
      return true;
    },
    setExpressionIntensity(next) {
      log.push(['setExpressionIntensity', next]);
      state.expressionIntensity = next;
      return true;
    },
    setBlush(patch) {
      log.push(['setBlush', patch]);
      state.blush.face.value = patch.face.value;
      if (patch.ears) state.blush.ears.value = patch.ears.value;
      return true;
    },
    setEyeEffects(patch) {
      log.push(['setEyeEffects', patch]);
      for (const [k, v] of Object.entries(patch)) {
        state.eyeEffects[k] = { requested: v, weight: typeof v === 'number' ? Number(v > 0) : 0 };
      }
      return true;
    },
    setTearTrail(next) {
      log.push(['setTearTrail', next]);
      state.tearTrail = next;
      return true;
    },
    setGaze(next) {
      log.push(['setGaze', next]);
      state.attention.gaze = next;
      return true;
    },
    setHeadAttitude(next) {
      log.push(['setHeadAttitude', next, ticks]);
      state.attention.headAttitude = next;
      state.attention.headAttitudeTransitioning = next !== 'off';
      headAppliedTick = ticks;
      return true;
    },
    advance(dt, _camera, { solveGarment = true } = {}) {
      if (solveGarment && dt > 0) garmentRequestedDuringAdvance += 1;
      if (dt <= 0) return;
      ticks += 1;
      state.bodyElapsed += dt;
      if (enterTicks > 0 && state.bodyStage === 'enter' && ticks >= enterTicks) {
        state.bodyStage = 'hold';
        state.bodyTransitioning = false;
      }
      if (actionBlendTicks > 0 && state.actionTransitioning && ticks >= actionBlendTicks) {
        state.actionTransitioning = false;
      }
      if (morphSettleTicks > 0) {
        if (ticks >= morphSettleTicks) {
          currentMorph = 1;
          state.transitioning = false;
          state.effectiveExpression = state.expression;
        } else {
          currentMorph = ticks / morphSettleTicks;
        }
      }
      if (headAppliedTick !== null && ticks - headAppliedTick >= 15) {
        state.attention.headAttitudeTransitioning = false;
      }
    },
    solveGarment() {
      solveGarmentCalls += 1;
    },
    getViewState() {
      return structuredClone(state);
    },
    getState({ diagnostics = true } = {}) {
      return {
        ...structuredClone(state),
        ...(diagnostics ? {
          morphValues: {
            smile: currentMorph,
            ...(state.capabilities.eyeEffects.includes('sweat')
              ? { 汗颜: state.eyeEffects.sweat.weight }
              : {}),
          },
        } : {}),
      };
    },
  };
  return actor;
}

test('Cyrene normal idle resets clock and settles on the exact render.js tick (51 ticks = 0.85s)', () => {
  const actor = createFakeActor({
    id: 'cyrene',
    expression: 'gentle',
    expressionIntensity: 'subtle',
    faceBlush: 0.4,
    earBlush: 0.25,
    tearTrail: 'drop',
    gaze: 'camera',
    headAttitude: 'tilt_left',
  });
  const result = settleActorToCaptureFrame({ actor, camera: {} });
  assert.equal(actor.ticks, 51);
  assert.ok(Math.abs(result.bodyElapsed - 51 * CAPTURE_STEP_SECONDS) < 1e-12);
  assert.equal(result.expression, 'gentle');
  assert.equal(result.expressionIntensity, 'subtle');
  assert.equal(result.tearTrail, 'drop');
  assert.equal(result.attention.gaze, 'camera');
  assert.equal(result.attention.headAttitude, 'tilt_left');
});

test('Cyrene technique form locks sample at 1.45s and settles at tick 54 (matching render.js)', () => {
  const actor = createFakeActor({ id: 'cyrene', cyreneForm: 'technique', expression: 'happy' });
  const result = settleActorToCaptureFrame({ actor, camera: {} });
  assert.equal(actor.ticks, 54);
  assert.equal(result.cyreneFormSampleTime, CYRENE_FORM_SAMPLE_SECONDS);
  assert.ok(actor.log.some(([name, arg]) => name === 'setCyreneFormStaticSample' && arg === 1.45));
});

test('Cyrene posture enter waits for hold stage plus three tail frames', () => {
  const actor = createFakeActor({ id: 'cyrene', posture: 'heart_chest', enterTicks: 75 });
  const result = settleActorToCaptureFrame({ actor, camera: {} });
  assert.equal(actor.ticks, 78);
  assert.equal(result.bodyStage, 'hold');
});

test('Head-locked posture preserves remembered head attitude before entering the locked posture', () => {
  const actor = createFakeActor({ id: 'cyrene', posture: 'pray', headAttitude: 'chin_down', enterTicks: 60 });
  const result = settleActorToCaptureFrame({ actor, camera: {} });
  const headIndex = actor.log.findIndex(([name]) => name === 'setHeadAttitude');
  const postureIndex = actor.log.findIndex(([name]) => name === 'setPosture');
  assert.ok(headIndex > 0 && headIndex < postureIndex);
  assert.equal(result.attention.headAttitude, 'chin_down');
});

test('Companion defers head until posture blend finishes, waits for 3 stable morph frames, and solves garment once', () => {
  const actor = createFakeActor({
    id: 'mini-cyrene',
    posture: 'back_hands',
    actionSample: true,
    expression: 'happy',
    headAttitude: 'tilt_left',
    eyeEffects: { tears: { requested: 'auto', weight: 0 }, sweat: { requested: 1, weight: 1 } },
    actionBlendTicks: 12,
    morphSettleTicks: 60,
  });
  const result = settleActorToCaptureFrame({ actor, camera: {} });
  const headCall = actor.log.find(([name]) => name === 'setHeadAttitude');
  assert.deepEqual(headCall, ['setHeadAttitude', 'tilt_left', 12]);
  // Morph settles at tick 60 -> tail enters at tick 60, then 4 tail ticks yield 3 consecutive deltas < 1e-5.
  assert.equal(actor.ticks, 64);
  assert.equal(result.actionSample, true);
  assert.equal(actor.garmentRequestedDuringAdvance, 0);
  assert.equal(actor.solveGarmentCalls, 1);
});
