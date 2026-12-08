import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFraming } from '../../scripts/lib/rp-director-images.mjs';

test('full shots keep all four margins, while close-ups and portraits can end at the lower torso', () => {
  const bust = { width: 800, height: 1000, visiblePixels: 400000, margins: { left: 50, right: 30, top: 20, bottom: 0 } };
  for (const view of ['closeup', 'portrait']) assert.equal(checkFraming(bust, view).passed, true);
  assert.deepEqual(checkFraming(bust, 'full').croppedEdges, ['bottom']);
  for (const edge of ['top', 'left', 'right']) {
    const cropped = { ...bust, margins: { ...bust.margins, [edge]: 0 } };
    const result = checkFraming(cropped, 'closeup');
    assert.equal(result.passed, false);
    assert.deepEqual(result.croppedEdges, [edge]);
  }
});

test('an empty or tiny silhouette cannot pass on generous margins alone', () => {
  const isolatedMark = { width: 800, height: 1000, margins: { left: 100, right: 100, top: 100, bottom: 100 } };
  for (const visiblePixels of [0, 16]) assert.equal(checkFraming({ ...isolatedMark, visiblePixels }, 'full').passed, false);
});
