import test from 'node:test';
import assert from 'node:assert/strict';
import { drawStageBackdrop } from '../../src/ui/stage-backdrop.js';

function recordBackdrop(width, height) {
  const fills = [], rings = [], stack = [];
  let state = { dash: [] };
  const ctx = {
    save() { stack.push({ ...state }); },
    restore() { state = stack.pop(); },
    translate(x, y) { state.origin = [x, y]; },
    scale(x, y) { state.scale = [x, y]; },
    createRadialGradient(...args) {
      const stops = [];
      return { args, stops, addColorStop: (offset, color) => stops.push([offset, color]) };
    },
    fillRect(...rect) { fills.push({ ...state, rect, ...this.fillStyle }); },
    beginPath() {},
    arc(...args) { this.path = args; },
    setLineDash(dash) { state.dash = dash; },
    stroke() { rings.push({ ...state, path: this.path, color: this.strokeStyle, width: this.lineWidth }); },
  };
  drawStageBackdrop(ctx, width, height);
  assert.deepEqual(state, { dash: [] }, 'the foreground must be drawn without scale, translation or dashes');
  assert.equal(stack.length, 0);
  return { fills, rings };
}

test('the opaque CLI background uses a farthest-corner ellipse with the halo at the same center', () => {
  const { fills: [stage, halo] } = recordBackdrop(750, 1000);
  assert.deepEqual(stage.origin, [375, 420]);
  assert.deepEqual(stage.scale, [375, 580]);
  assert.deepEqual(stage.args, [0, 0, 0, 0, 0, Math.SQRT2]);
  assert.deepEqual(stage.rect, [-1, -1, 2, 2]);
  assert.deepEqual(stage.stops.map(([offset]) => offset), [0, 0.46, 0.86]);
  const rgb = (color) => color.slice(4, -1).split(',').map(Math.round);
  assert.deepEqual(rgb(stage.stops[0][1]), [46, 36, 58]);
  assert.deepEqual(rgb(stage.stops[1][1]), [32, 29, 46]);
  assert.equal(stage.stops.at(-1)[1], '#151722');
  assert.deepEqual(halo.args.slice(0, 2), stage.origin);
  assert.equal(halo.scale, undefined);
});

test('the solid and dashed rings scale with vmin and obey the CSS one-pixel border minimum', () => {
  for (const [width, border] of [[768, 1], [1536, 1], [3072, 3]]) {
    const height = width * 4 / 3;
    const { rings: [solid, dashed] } = recordBackdrop(width, height);
    assert.equal(solid.width, border);
    assert.deepEqual(solid.dash, []);
    assert.deepEqual(dashed.dash, [3 * border, 3 * border]);
    assert.deepEqual(solid.path.slice(0, 2), [width / 2, height * 0.42]);
    assert.deepEqual(dashed.path.slice(0, 2), solid.path.slice(0, 2));
    assert.ok(Math.abs(solid.path[2] - border / 2 - width * 0.31) < 1e-8);
    assert.ok(Math.abs(dashed.path[2] + border / 2 - width * 0.349) < 1e-8);
  }
});
