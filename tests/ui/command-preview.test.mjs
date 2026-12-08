import test from 'node:test';
import assert from 'node:assert/strict';
import { previewCommand } from '../../src/ui/command-preview.js';
import { parseRenderCli } from '../../scripts/lib/render-cli.mjs';
import { RENDER_DEFAULTS, normalizeRenderOptions, validateLoadedRender } from '../../src/app/render-contract.js';

const defaults = RENDER_DEFAULTS;
const camera = { ...defaults };
const state = {
  ready: true, characterId: defaults.character, characterStyle: { available: true, id: defaults.style },
  capabilities: { blush: true, earBlush: true, cyreneForm: true, attention: true, intensity: true,
    eyeEffects: ['tears', 'darkEyes', 'brightEyes'], tearTrail: ['off', 'drop', 'stream'] },
  expressionOptions: [{ id: 'neutral' }, { id: 'closed_smile' }, { id: 'shy' }, { id: 'wink_left', layer: 'eye' }],
  actionOptions: [{ id: 'idle', loop: true }, { id: 'pray', loop: true }, { id: 'hug_self', loop: true },
    { id: 'talk', sampleTime: 2.05 }, { id: 'unverified' }],
  view: defaults.view, camera, posture: defaults.posture, cyreneForm: defaults.form,
  expression: defaults.expression, baseExpression: defaults.expression, expressionIntensity: defaults.intensity,
  attention: { gaze: defaults.gaze, headAttitude: defaults.head }, tearTrail: defaults.tearTrail,
  blush: { face: { value: 0 }, ears: { value: 0 } },
  eyeEffects: { tears: { requested: 'auto' }, darkEyes: { requested: 'auto' }, brightEyes: { requested: 'auto' } },
};

function roundTrip(view, outputScale) {
  const command = previewCommand(view, outputScale);
  const parsed = parseRenderCli(command.split(' ').slice(2));
  assert.equal(parsed.command, 'render');
  validateLoadedRender(normalizeRenderOptions(parsed.options), view);
  return parsed.options;
}

test('the default preview runs without flags and does not serialize transient status', () => {
  assert.equal(previewCommand({ ...state, fps: 40, paused: true, bodyTime: 1.32 }),
    'node scripts/render-character.mjs render');
  assert.deepEqual(roundTrip(state), {});
});

test('PNG output scales preserve the framing and ignore the live canvas dimensions', () => {
  const view = { ...state, view: 'portrait', viewport: { width: 390, height: 520 } };
  assert.deepEqual(roundTrip(view, 1), { view: 'portrait' });
  assert.deepEqual(roundTrip(view, 2), { view: 'portrait', width: 1536, height: 2048 });
  assert.deepEqual(roundTrip(view, 4), { view: 'portrait', width: 3072, height: 4096 });
  assert.throws(() => previewCommand(view, 5), { code: 'INVALID_ARGS' });
});

test('active, requested and default values stay distinct through CLI parsing', () => {
  const view = {
    ...state, expression: 'shy,wink_left', baseExpression: 'shy', expressionIntensity: 'subtle',
    posture: 'hug_self', cyreneForm: 'technique', gaze: 'off', attention: { gaze: 'up', headAttitude: 'chin_down,tilt_left' },
    blush: { face: { value: .52, effective: .23 }, ears: { value: .4 } },
    eyeEffects: { ...state.eyeEffects, tears: { requested: 0, weight: 1 }, brightEyes: { requested: 1 } },
    tearTrail: 'drop', view: 'portrait', camera: { ...camera, zoom: .75, panX: -.35, panY: .35,
      projection: 'perspective', azimuth: -Math.PI / 2, elevation: Math.PI / 6 },
  };
  assert.deepEqual(roundTrip(view), { expression: view.expression, intensity: 'subtle', posture: view.posture,
    form: 'technique', gaze: 'up', head: 'tilt_left,chin_down', faceBlush: .52, earBlush: .4, tears: 0, brightEyes: 1,
    tearTrail: 'drop', view: 'portrait', zoom: .75, panX: -.35, panY: .35, projection: 'perspective', azimuth: -90, elevation: 30 });
});

test('a suppressed gaze or head is omitted without forgetting the prior selection', () => {
  const attention = { gaze: 'camera', headAttitude: 'turn_right' };
  assert.deepEqual(roundTrip({ ...state, attention, posture: 'pray', expression: 'closed_smile', baseExpression: 'closed_smile' }),
    { posture: 'pray', expression: 'closed_smile' });
  assert.deepEqual(roundTrip({ ...state, attention, posture: 'talk' }), { posture: 'talk', head: 'turn_right', gaze: 'camera' });
  assert.throws(() => previewCommand({ ...state, posture: 'unverified' }), { code: 'UNSUPPORTED_POSTURE' });
  assert.throws(() => previewCommand({ ...state, expression: 'shy && exit' }), { code: 'INVALID_ARGS' });
});

test('companion effects keep fractions and explicit zero without adult-only defaults', () => {
  for (const characterId of ['mini-cyrene', 'mem']) {
    const eyeEffects = { stars: { requested: .42 }, hearts: { requested: 0 }, sweat: { requested: 1 } };
    assert.deepEqual(roundTrip({ ...state, characterId, capabilities: { ...state.capabilities,
      cyreneForm: false, earBlush: false, eyeEffects: Object.keys(eyeEffects) }, eyeEffects }),
    { character: characterId, stars: .42, hearts: 0, sweat: 1 });
  }
});
