import test from 'node:test';
import assert from 'node:assert/strict';
import { BLUSH_STYLE, blushStyleResponse } from '../../src/rendering/blush-style.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
// Contract model; the browser response suite independently checks the actual shader.
function faceOpacity(mask, weight) {
  const target = blushStyleResponse(weight, 'face');
  return Math.min(target.maxOpacity, mask * .27 * target.gain) * weight;
}

test('blush calibration is immutable, explicitly linear-opacity for face, and bounded', () => {
  assert.equal(Object.isFrozen(BLUSH_STYLE), true);
  assert.equal(Object.isFrozen(BLUSH_STYLE.strongColorLinear), true);
  assert.equal(BLUSH_STYLE.faceResponse, 'linear-opacity');
  assert.equal(BLUSH_STYLE.faceMaxGain, 5);
  assert.equal(BLUSH_STYLE.earMaxGain, 1.4);
  assert.deepEqual(BLUSH_STYLE.strongColorLinear, [1, .12, .22]);
  assert.equal(BLUSH_STYLE.maxOpacity, .88);
});

test('face target gain and tint stay constant over the entire slider, including zero', () => {
  const target = { gain: 5, tone: 1, maxOpacity: .88 };
  for (let i = 0; i <= 1000; i++) assert.deepEqual(blushStyleResponse(i / 1000, 'face'), target);
  // At zero the shader's separate weight is zero; target uniforms are not output opacity.
  near(faceOpacity(1, 0), 0);
});

test('every face tenth gets an equal local opacity increment for soft and capped mask texels', () => {
  for (const mask of [0, 1 / 255, .01, .08, .3, .8, 1]) {
    const full = faceOpacity(mask, 1);
    for (let i = 1; i <= 10; i++) {
      near(faceOpacity(mask, i / 10), full * i / 10);
      near(faceOpacity(mask, i / 10) - faceOpacity(mask, (i - 1) / 10), full / 10);
    }
  }
});

test('face clamp precedes the fade: low levels stay visible without early saturation', () => {
  near(faceOpacity(1, .1), .088);
  near(faceOpacity(1, .5), .44);
  near(faceOpacity(1, .9), .792);
  near(faceOpacity(1, 1), .88);
  assert.ok(faceOpacity(.05, .1) > 0);
  assert.ok(faceOpacity(1, .9) < faceOpacity(1, 1));
});

test('face blend preserves the color/cap endpoints for a supplied final mask', () => {
  for (const mask of [0, .01, .1, .5, 1]) {
    near(faceOpacity(mask, 0), 0);
    near(faceOpacity(mask, 1), Math.min(.88, mask * .27 * 5));
  }
  for (const weight of [0, .1, .5, 1]) near(faceOpacity(0, weight), 0);
});

test('face opacity is continuous at zero and around the former 20/50/70 percent landmarks', () => {
  const epsilon = 1e-7;
  for (const mask of [.1, .8, 1]) {
    near(faceOpacity(mask, epsilon), faceOpacity(mask, 1) * epsilon);
    for (const weight of [.2, .5, .7]) {
      near(faceOpacity(mask, weight + epsilon) - faceOpacity(mask, weight - epsilon), faceOpacity(mask, 1) * 2 * epsilon);
    }
  }
});

test('ear low-end and progressive calibration are unchanged', () => {
  for (const weight of [0, .001, .05, .1, .2]) {
    assert.deepEqual(blushStyleResponse(weight, 'ears'), { gain: 1, tone: 0, maxOpacity: .88 });
  }
  for (const [weight, tone, gain] of [[.5, .31640625, 1.1265625], [.75, .76806640625, 1.3072265625], [1, 1, 1.4]]) {
    const value = blushStyleResponse(weight, 'ears'); near(value.tone, tone); near(value.gain, gain);
  }
});

test('ear response remains smooth, monotonic and bounded', () => {
  let prior = { gain: 1, tone: 0, activation: 0 };
  for (let i = 0; i <= 1000; i++) {
    const w = i / 1000, s = blushStyleResponse(w, 'ears');
    assert.ok(Number.isFinite(s.gain) && s.gain >= prior.gain && s.tone >= prior.tone && s.tone <= 1);
    assert.ok(w * s.gain >= prior.activation); prior = { ...s, activation: w * s.gain };
  }
  assert.equal(prior.tone, 1); assert.equal(prior.gain, BLUSH_STYLE.earMaxGain);
});

test('debug legacy mode retains source tint/gain for both regions at every slider position', () => {
  for (const region of ['face', 'ears']) for (const weight of [0, .1, .25, .5, .65, .75, 1]) {
    assert.deepEqual(blushStyleResponse(weight, region, false), { gain: 1, tone: 0, maxOpacity: 1 });
  }
});

test('invalid internal weights cannot make target uniforms nonfinite or unbounded', () => {
  for (const region of ['face', 'ears']) {
    for (const value of [NaN, Infinity, -Infinity, undefined, '1', null, -1]) {
      assert.deepEqual(blushStyleResponse(value, region), blushStyleResponse(0, region));
    }
    assert.deepEqual(blushStyleResponse(2, region), blushStyleResponse(1, region));
  }
  assert.throws(() => blushStyleResponse(1, 'body'), RangeError);
});
