import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeldPoseBlend } from '../../src/animation/held-pose-blend.js';

const open = { left: 0, right: 0 },
  left = { ...open, left: 1 },
  right = { ...open, right: 1 };
test('eye holds ease in and crossfade sides; repeated requests do not restart the fade', () => {
  const blend = createHeldPoseBlend(open, 0.2);
  blend.set(left);
  blend.update(0.05);
  assert.equal(blend.value.left, 0.15625);
  blend.set(left);
  blend.update(0.16);
  assert.deepEqual(blend.value, left);
  blend.set(right);
  blend.update(0.1);
  assert.deepEqual(blend.value, { left: 0.5, right: 0.5 });
  blend.update(0.1);
  assert.deepEqual(blend.value, right);
  assert.equal(blend.transitioning, false);
  blend.set(open);
  blend.update(0.1);
  assert.deepEqual(blend.value, { left: 0, right: 0.5 });
  blend.update(1);
  assert.deepEqual(blend.value, open);
});
test('retargeting and redraws cannot advance or mutate a paused or published mixture', () => {
  const blend = createHeldPoseBlend(open, 0.2);
  blend.set(left);
  blend.update(0.1);
  const half = blend.value;
  blend.set(right);
  for (const dt of [0, -1, NaN, Infinity]) blend.update(dt);
  assert.deepEqual(blend.value, half);
  assert.ok(Object.isFrozen(half));
  blend.set(open);
  blend.update(0.1);
  assert.deepEqual(blend.value, { left: 0.25, right: 0 });
  assert.deepEqual(half, { left: 0.5, right: 0 });
  blend.update(0.1);
  blend.set(left);
  blend.set(open);
  assert.deepEqual(blend.value, open);
  assert.equal(blend.transitioning, false);
  blend.set(right);
  blend.update(0.1);
  assert.equal(blend.transitioning, true);
  blend.reset();
  assert.deepEqual(blend.value, open);
  assert.equal(blend.transitioning, false);
});
