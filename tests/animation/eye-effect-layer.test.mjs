import test from 'node:test';
import assert from 'node:assert/strict';
import { createEyeEffectLayer, cyreneEyeOpenness, darkEyesAdapter, EYE_EFFECT_DEFAULTS, sweatAdapter } from '../../src/animation/eye-effect-layer.js';

test('capture reset clears requests and actual adapter outputs before changing iris effects', () => {
  const applied = {};
  const ids = Object.keys(EYE_EFFECT_DEFAULTS);
  const layer = createEyeEffectLayer(Object.fromEntries(ids.map(id =>
    [id, { autoWeight: () => 0, update: channel => { applied[id] = { ...channel }; } }])));
  const initial = layer.getState();
  for (const patch of [{ tears: 1, brightEyes: 1, stars: .8 }, { darkEyes: 1, hearts: .5, sweat: 1 }]) {
    assert.ok(layer.set(patch));
    layer.update({}, { left: 1, right: .5, closedRight: .5, closedBead: .25 });
    assert.notDeepEqual(applied, initial);
    layer.resetForCapture();
    assert.deepEqual(layer.getState(), initial);
    assert.deepEqual(applied, initial);
  }
});

test('only tears expose a closed-lid bead at rest and after an update', () => {
  const adapter = { autoWeight: () => 1, update() {} };
  const layer = createEyeEffectLayer(Object.fromEntries(Object.keys(EYE_EFFECT_DEFAULTS).map(id => [id, adapter])));
  for (const expected of [0, .7]) {
    if (expected) layer.update({}, { left: 0, right: 0, closedBead: expected });
    const { tears, ...others } = layer.getState();
    assert.equal(tears.closedBead, expected);
    for (const channel of Object.values(others)) assert.equal(Object.hasOwn(channel, 'closedBead'), false);
  }
});

test('material availability controls iris requests, diagnostics and writes through shader fallback', () => {
  let ready = false, calls = 0, weights;
  const layer = createEyeEffectLayer({
    darkEyes: darkEyesAdapter((left, right) => { calls++; weights = [left, right]; }, () => ready),
  });
  const redraw = (pose = {}) => layer.update(pose, cyreneEyeOpenness(pose));
  assert.equal(EYE_EFFECT_DEFAULTS.darkEyes, 'auto');
  assert.equal(EYE_EFFECT_DEFAULTS.sweat, 'auto');
  assert.deepEqual(layer.ids, []);
  assert.equal(layer.set({ darkEyes: 'auto' }), false);
  redraw();
  assert.equal(calls, 0);
  ready = true;
  redraw();
  assert.deepEqual(layer.ids, ['darkEyes']);
  assert.deepEqual(weights, [0, 0]);
  assert.equal(layer.set({ sweat: 1, darkEyes: 1 }), false);
  assert.equal(layer.getState().darkEyes.requested, 'auto');
  assert.ok(layer.set({ darkEyes: .6 }));
  for (const [pose, expected] of [
    [{}, [1, 1]],
    [{ heldEyeWeights: { left: 1 } }, [0, 1]],
    [{ blinkWeight: .5 }, [1, 1]],
    [{ blinkWeight: .99 }, [1, 1]],
    [{ blinkWeight: 1 }, [0, 0]],
    [{ blinkWeight: .5, heldEyeWeights: { left: .5 } }, [.5, 1]],
    [{ baseWeights: { calm_closed: 1 } }, [0, 0]],
  ]) {
    redraw(pose);
    assert.deepEqual(weights, expected);
    assert.equal(layer.getState().darkEyes.requested, 1);
    assert.equal(layer.getState().darkEyes.weight, 1);
  }
  ready = false;
  const before = calls;
  redraw();
  assert.equal(calls, before);
  assert.deepEqual(layer.getState(), {});
  assert.equal(layer.set({ darkEyes: 0 }), false);
});

test('bright and dark irises switch atomically, share lid visibility and disappear together on fallback', () => {
  let available = true;
  const written = {};
  const iris = key => darkEyesAdapter((l, r) => { written[key] = [l, r]; }, () => available);
  const layer = createEyeEffectLayer({
    tears: { autoWeight: () => 0, update() {} }, darkEyes: iris('dark'), brightEyes: iris('bright'),
  });
  const sample = (pose = {}) => layer.update(pose, cyreneEyeOpenness(pose));
  sample();
  assert.deepEqual(written, { dark: [0, 0], bright: [0, 0] });
  assert.equal(layer.getState().brightEyes.requested, 'auto');
  assert.equal(layer.set({ darkEyes: 1, brightEyes: .01 }), false);
  assert.ok(layer.set({ brightEyes: .3 }));
  assert.equal(layer.set({ darkEyes: 1, tears: 1 }), false);
  assert.equal(layer.getState().tears.requested, 'auto');
  for (const [pose, pair] of [
    [{}, [1, 1]], [{ heldEyeWeights: { left: 1 } }, [0, 1]], [{ blinkWeight: .75 }, [1, 1]],
    [{ blinkWeight: 1 }, [0, 0]], [{ heldEyeWeights: { right: .25 } }, [1, .75]],
    [{ baseWeights: { closed_smile: 1 } }, [0, 0]],
  ]) {
    sample(pose);
    assert.deepEqual(written.bright, pair);
    assert.deepEqual(written.dark, [0, 0]);
  }
  assert.ok(layer.set({ brightEyes: 0, darkEyes: 1 }));
  assert.equal(layer.set({ brightEyes: 1 }), false);
  sample();
  assert.deepEqual(written, { dark: [1, 1], bright: [0, 0] });
  assert.ok(layer.set({ brightEyes: 'auto', darkEyes: 'auto' }));
  sample();
  assert.deepEqual(written, { dark: [0, 0], bright: [0, 0] });
  available = false;
  assert.deepEqual(layer.ids, ['tears']);
  assert.deepEqual(Object.keys(layer.getState()), ['tears']);
  assert.equal(layer.set({ brightEyes: 'auto' }), false);
});

test('native sweat accepts fractional requests but writes only exact endpoints independent of lids', () => {
  for (const id of ['mem', 'mini-cyrene']) {
    let morph;
    const layer = createEyeEffectLayer({ sweat: sweatAdapter(id, value => { morph = value; }) });
    for (const [baseExpression, requested, expected] of [
      ['neutral', 'auto', 0], ['shy', 'auto', Number(id === 'mem')], ['shy', 0, 0], ['closed', .01, 1], ['closed', 1, 1],
    ]) {
      assert.ok(layer.set({ sweat: requested }));
      layer.update({ baseExpression }, { left: 0, right: 0 });
      assert.equal(morph, expected);
      assert.deepEqual(layer.getState(), { sweat: { requested, weight: expected } });
    }
    layer.dispose();
    assert.deepEqual(layer.ids, []);
    assert.equal(layer.set({ sweat: 0 }), false);
  }
});
