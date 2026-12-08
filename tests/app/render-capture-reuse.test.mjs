import test from 'node:test';
import assert from 'node:assert/strict';
import { createCaptureClock } from '../../src/viewer/capture-clock.js';
import { RENDER_DEFAULTS, renderPoseSettled, renderStateSettled } from '../../src/app/render-contract.js';
import { FACE_SETTLE_SECONDS } from '../../src/animation/expression-selection.js';

function captureClock(settings = {}) {
  const frames = [];
  const advanceFrame = createCaptureClock({
    manualAdvance: true, staticPreview: false, ready: () => true, suspended: () => false,
    renderFrame: (dt, render) => frames.push({ dt, render }),
    ...settings,
  });
  return { advanceFrame, frames };
}

test('manual capture can step the pose without drawing and still draws by default', () => {
  const { advanceFrame, frames } = captureClock();
  assert.equal(advanceFrame(1 / 60, { render: false }), true);
  assert.equal(advanceFrame(.1), true);
  assert.equal(advanceFrame(1 / 60, { render: true }), true);
  assert.deepEqual(frames, [
    { dt: 1 / 60, render: false }, { dt: .1, render: true }, { dt: 1 / 60, render: true },
  ]);
});

test('both manual paths reject invalid deltas, automatic clocks, suspended and unready actors', () => {
  for (const render of [false, true]) {
    let ready = false, suspended = false;
    const { advanceFrame, frames } = captureClock({ ready: () => ready, suspended: () => suspended });
    assert.equal(advanceFrame(.1, { render }), false);
    ready = true;
    suspended = true;
    assert.equal(advanceFrame(.1, { render }), false);
    suspended = false;
    for (const dt of [undefined, null, '0.1', NaN, Infinity, -Infinity, -.01, 0, .1 + Number.EPSILON])
      assert.equal(advanceFrame(dt, { render }), false);
    assert.equal(advanceFrame(.1, { render: Number(render) }), false);
    assert.deepEqual(frames, []);
    assert.equal(advanceFrame(.1, { render }), true);
    assert.deepEqual(frames, [{ dt: .1, render }]);
    const automatic = captureClock({ manualAdvance: false });
    assert.equal(automatic.advanceFrame(.1, { render }), false);
    assert.deepEqual(automatic.frames, []);
  }
});

test('logical settling checks pose and time but capture still needs three new GPU frames', () => {
  const start = { bodyElapsed: 2, frameCount: 20 };
  const state = {
    ...RENDER_DEFAULTS, ...start, ready: true, characterId: 'cyrene', cyreneForm: 'normal',
    characterStyle: { available: true, id: 'frontlit' }, camera: RENDER_DEFAULTS,
    capabilities: {}, actionOptions: [{ id: 'idle', loop: true }], bodyStage: 'idle', activePosture: 'idle',
    effectiveExpression: 'neutral', expressionIntensity: 'normal', poseWeights: { neutral: 1 }, autoBlink: false,
  };
  assert.equal(renderPoseSettled(RENDER_DEFAULTS, state, start), false);
  state.bodyElapsed += FACE_SETTLE_SECONDS;
  assert.equal(renderPoseSettled(RENDER_DEFAULTS, { ...state, transitioning: true }, start), false);
  assert.equal(renderPoseSettled(RENDER_DEFAULTS, state, start), true);
  for (let draws = 0; draws <= 3; draws++) {
    state.frameCount = start.frameCount + draws;
    assert.equal(renderStateSettled(RENDER_DEFAULTS, state, start), draws === 3);
  }
  assert.throws(() => renderPoseSettled(RENDER_DEFAULTS, { ...state, shaderErrors: ['failed'] }, start),
    { code: 'RENDER_FALLBACK' });
});

test('static preview never accepts a logical-only tick and retains the original manual draw', () => {
  const { advanceFrame, frames } = captureClock({ staticPreview: true });
  assert.equal(advanceFrame(.1, { render: false }), false);
  assert.equal(advanceFrame(.1), true);
  assert.deepEqual(frames, [{ dt: .1, render: true }]);
});
