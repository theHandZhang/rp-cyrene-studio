import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameClock } from '../../src/viewer/frame-clock.js';

for (const hz of [60, 75, 90, 120, 144, 165, 240]) for (const budget of [15, 30, 60]) {
  test(`frame clock: ${hz}Hz RAF / ${budget}fps retains phase without double-advancing animation`, () => {
    const clock = createFrameClock(); clock.sample(0, budget);
    const steps = [];
    for (let i = 1; i <= hz * 10; i++) { const dt = clock.sample(i * 1000 / hz, budget); if (dt !== null) steps.push(dt); }
    assert.ok(Math.abs(steps.length - budget * 10) <= 1);
    const elapsed = steps.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(elapsed - 10) < 1 / budget + 1e-8, `${elapsed}`);
    assert.ok(steps.every(n => n > 0 && n <= .1));
  });
}
test('reset, backwards time, dropped frames and changing budgets never catch up hidden time', () => {
  const c = createFrameClock(); assert.equal(c.sample(0, 60), null);
  assert.equal(c.sample(10000, 60), .1);
  c.reset(); assert.equal(c.sample(99999, 60), null);
  assert.equal(c.sample(2, 60), null);
  assert.equal(c.sample(NaN, 60), null); assert.equal(c.sample(3, 0), null);
  assert.equal(c.sample(12, 60), null); assert.equal(c.sample(22, 30), null);
  assert.ok(c.sample(52, 30) <= .1);
});
