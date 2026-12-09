import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADULT_OVERLAYS,
  CYRENE_FACE_REGION_OPTIONS,
  FACE_REGION_OPTIONS,
  resolveExpression,
  toggleExpression,
  EAR_SAMPLES,
  WINK_SAMPLE_SECONDS,
} from '../../src/animation/expression-selection.js';
import { EXPRESSION_IDS, winkWeightAt } from '../../src/animation/expression-controller.js';
import { sampleEarTwitch } from '../../src/animation/ear-twitch.js';
import { parsePerformanceEvent } from '../../src/animation/performance-event.js';
const options = [...EXPRESSION_IDS.map((id) => ({ id })), ...ADULT_OVERLAYS];

test('Cyrene appends two local controls without reordering the shared catalog', () => {
  assert.deepEqual(CYRENE_FACE_REGION_OPTIONS.map(row => row.id),
    [...FACE_REGION_OPTIONS.map(row => row.id), 'brow_knitted', 'mouth_clenched']);
});

test('loaded expression catalog composes anatomical layers independently of order', () => {
  for (const input of ['shy,ear_down,wink_right', 'wink_right,shy,ear_down', 'ear_down,wink_right,shy']) {
    const s = resolveExpression(input, options);
    assert.deepEqual([s.base, s.eye, s.ears], ['shy', 'wink_right', 'ear_down']);
    assert.deepEqual(s.sampleTimes, {});
    assert.deepEqual(parsePerformanceEvent({ expression: input, posture: 'pray' }, options), {
      expression: input,
      posture: 'pray',
    });
  }
  const s = resolveExpression('wink,ear_twitch', options);
  assert.equal(s.base, 'neutral');
  assert.deepEqual(s.sampleTimes, { wink: 0.235, ear_twitch: 0.15 });
  assert.equal(winkWeightAt(WINK_SAMPLE_SECONDS), 1);
  for (const side of ['left', 'right']) {
    assert.ok(sampleEarTwitch(EAR_SAMPLES.ear_up)[side] > 0.7);
  }
});
test('reject conflicts, retired IDs, malformed input and unavailable per-character layers', () => {
  for (const input of [
    'wink_left,wink_right',
    'wink,wink_right',
    'ear_down,ear_twitch',
    'shy,shy',
    'neutral,happy',
    'closed_smile,wink_left',
    'calm_closed,wink',
  ])
    assert.throws(() => resolveExpression(input, options), { code: 'INCOMPATIBLE_OPTIONS' });
  for (const id of ['open_smile', 'nervous', 'constructor', 'nonexistent'])
    assert.throws(() => resolveExpression(id, options), { code: 'UNSUPPORTED_EXPRESSION' });
  for (const input of [null, [], {}, '', 'shy,', 'shy, wink_left', '__proto__'])
    assert.throws(() => resolveExpression(input, options), { code: 'INVALID_ARGS' });
  const companion = [{ id: 'neutral' }, { id: 'wink' }];
  assert.equal(resolveExpression('wink', companion).base, 'wink');
  assert.throws(() => resolveExpression('wink_left', companion), { code: 'UNSUPPORTED_EXPRESSION' });
});
test('web toggles replace or clear only the selected layer', () => {
  let value = 'shy,wink_left,ear_up';
  value = toggleExpression(value, 'wink_right', options);
  assert.equal(resolveExpression(value, options).eye, 'wink_right');
  value = toggleExpression(value, 'happy', options);
  assert.deepEqual(new Set(value.split(',')), new Set(['happy', 'wink_right', 'ear_up']));
  value = toggleExpression(value, 'ear_up', options);
  assert.deepEqual(new Set(value.split(',')), new Set(['happy', 'wink_right']));
  assert.equal(toggleExpression('wink_right', 'wink_right', options), 'neutral');
});

test('the five slots are order independent and a local-only RP request uses neutral', () => {
  const ids = ['happy', 'brow_worried', 'wink_left', 'mouth_tight', 'ear_down'];
  for (const input of [ids, ids.toReversed(), ids.slice(2).concat(ids.slice(0, 2))]) {
    const s = resolveExpression(input.join(','), options);
    assert.deepEqual([s.base, s.brow, s.eye, s.mouth, s.ears], ids);
  }
  const local = 'mouth_tight,brow_worried';
  assert.equal(resolveExpression(local, options).base, 'neutral');
  assert.deepEqual(parsePerformanceEvent({ expression: local }), { expression: local });
  for (const a of CYRENE_FACE_REGION_OPTIONS) for (const b of CYRENE_FACE_REGION_OPTIONS.filter(row => row.layer === a.layer)) {
    assert.throws(() => parsePerformanceEvent({ expression: [a.id, b.id].join(','), posture: 'pray' }),
      { code: 'INCOMPATIBLE_OPTIONS' });
  }
  assert.equal(toggleExpression(local, 'mouth_o', options), 'brow_worried,mouth_o');
  assert.equal(toggleExpression(local, 'brow_worried', options), 'mouth_tight');
  assert.throws(() => resolveExpression('brow_left', options), { code: 'UNSUPPORTED_EXPRESSION' });
});

test('expression repairs retain compatible slots and offer loaded IDs for retired expressions', () => {
  for (const id of ['open_smile', 'nervous']) {
    assert.throws(() => resolveExpression(id, options), error => {
      assert.deepEqual(error.details.allowedValues, options.map(row => row.id));
      assert.equal(error.details.option, '--expression');
      assert.equal(resolveExpression(error.details.suggestion.split(' ')[1], options).base, 'neutral');
      return error.code === 'UNSUPPORTED_EXPRESSION';
    });
  }
  for (const [value, slot, repair] of [
    ['happy,shy,ear_up', 'base', 'happy,ear_up'],
    ['mouth_tight,ear_up,mouth_tight', 'mouth', 'mouth_tight,ear_up'],
    ['wink_left,mouth_smile,calm_closed', 'eye', 'mouth_smile,calm_closed'],
  ]) {
    assert.throws(() => resolveExpression(value, options), error => {
      assert.equal(error.details.slot, slot);
      assert.equal(error.details.suggestion, '--expression ' + repair);
      assert.doesNotThrow(() => resolveExpression(repair, options));
      return error.code === 'INCOMPATIBLE_OPTIONS';
    });
  }
  const companion = [{ id: 'neutral' }, { id: 'wink', blocksEyeOverlay: true }, { id: 'wink_left', layer: 'eye' }];
  assert.throws(() => resolveExpression('wink,wink_left', companion), { details: {
    option: '--expression', slot: 'eye', conflictingValues: ['wink', 'wink_left'], allowedValues: ['wink'], suggestion: '--expression wink',
  } });
  for (const [id, rows] of [['closed_smile', options], ['wink', companion]]) {
    assert.throws(() => resolveExpression(id, rows, 'subtle'), { code: 'INCOMPATIBLE_OPTIONS',
      details: { option: '--intensity', allowedValues: ['normal'], suggestion: '--intensity normal' } });
  }
});
