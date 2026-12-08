import test from 'node:test';
import assert from 'node:assert/strict';
import { createLightingPanel } from '../../src/ui/lighting-panel.js';
import { createLightingControls, LIGHTING_PRESETS } from '../../src/rendering/lighting-controls.js';

class Element {
  listeners = new Map(); attributes = new Map(); value = ''; disabled = true; textContent = ''; dataset = {};
  addEventListener(type, callback) { this.listeners.set(type, callback); }
  removeEventListener(type) { this.listeners.delete(type); }
  setAttribute(key, value) { this.attributes.set(key, value); }
  querySelectorAll() { return this.children ?? []; }
  fire(type) { this.listeners.get(type)?.(); }
}
function fixture() {
  const fields = ['azimuth', 'elevation', 'intensity', 'color', 'shadowBrightness', 'softness'];
  const elements = Object.fromEntries(['lighting-presets', 'lighting-reset', 'lighting-fields', 'lighting-status', ...fields.flatMap(key => [`lighting-${key}`, `lighting-${key}-value`])].map(id => [id, new Element()]));
  const presets = Object.keys(LIGHTING_PRESETS).map(key => { const el = new Element(); el.dataset.lightingPreset = key; el.textContent = key; return el; });
  elements['lighting-presets'].children = presets;
  const controls = { cyrene: createLightingControls({ direction: [-.32, .68, .66] }), mem: createLightingControls({ direction: [-.35, .52, .78] }) };
  let id = 'cyrene', active = true, paints = 0;
  const calls = [], events = [], viewer = { ready: true,
    getDebugState: () => ({ characterId: id, lighting: controls[id].getState({ active, reason: active ? null : '请开启柔和明暗' }) }),
    setLighting(patch) { calls.push([id, patch]); return controls[id].set(patch); }, resetLighting() { calls.push([id, 'reset']); return controls[id].reset(); } };
  const panel = createLightingPanel({ getViewer: () => viewer, documentObject: { getElementById: id => elements[id] },
    onEvent: text => events.push(text), onChange: () => { paints++; panel.paint(viewer.getDebugState(), viewer.ready); } });
  const paint = () => panel.paint(viewer.getDebugState(), viewer.ready);
  paint();
  return { elements, panel, presets, calls, events, viewer, controls, paint,
    select(next) { id = next; paint(); }, setActive(value) { active = value; paint(); }, get paints() { return paints; } };
}

test('all sliders and color picker dispatch typed partial patches without rebuilding controls or logging every frame', () => {
  const f = fixture();
  for (const [key, value] of Object.entries({ azimuth: 45, elevation: -15, intensity: .7, shadowBrightness: 1.3, softness: 2, color: '#80a0ff' })) {
    const el = f.elements[`lighting-${key}`]; el.value = String(value); el.fire('input');
    assert.deepEqual(f.calls.at(-1), ['cyrene', { [key]: value }]); assert.equal(el.disabled, false);
    assert.equal(f.elements[`lighting-${key}`], el);
  }
  assert.equal(f.elements['lighting-intensity-value'].value, '70%');
  assert.equal(f.elements['lighting-color-value'].value, '#80A0FF');
  assert.equal(f.elements['lighting-elevation'].attributes.get('aria-valuetext'), '-15°');
  assert.equal(f.events.length, 0); assert.equal(f.paints, 6); f.panel.dispose();
});

test('presets and reset act only on the selected actor; switching preserves both memories', () => {
  const f = fixture();
  assert.equal(f.elements['lighting-reset'].disabled, true);
  f.presets[1].fire('click'); assert.deepEqual(f.calls.at(-1), ['cyrene', LIGHTING_PRESETS.left]);
  assert.equal(f.presets[1].attributes.get('aria-pressed'), 'true');
  f.select('mem'); assert.equal(f.elements['lighting-reset'].disabled, true);
  f.presets[3].fire('click'); assert.deepEqual(f.calls.at(-1), ['mem', LIGHTING_PRESETS.back]);
  f.select('cyrene'); assert.equal(f.elements['lighting-azimuth'].value, '-90');
  f.elements['lighting-reset'].fire('click'); assert.equal(f.controls.cyrene.getState().customized, false);
  assert.equal(f.controls.mem.getState().settings.azimuth, 180);
  assert.equal(f.events.length, 3); f.panel.dispose();
});

test('loading, original-color/fallback and disposal disable events without mutating requests', () => {
  const f = fixture();
  f.setActive(false);
  assert.equal(f.elements['lighting-fields'].disabled, true); assert.equal(f.elements['lighting-intensity'].disabled, true);
  assert.match(f.elements['lighting-status'].textContent, /柔和明暗/);
  f.elements['lighting-intensity'].fire('input'); f.presets[0].fire('click'); f.elements['lighting-reset'].fire('click'); assert.equal(f.calls.length, 0);
  f.setActive(true); f.viewer.ready = false; f.paint();
  assert.match(f.elements['lighting-status'].textContent, /等待/);
  f.presets[0].fire('click'); assert.equal(f.calls.length, 0);
  f.panel.paint({}, false); assert.equal(f.elements['lighting-intensity-value'].value, '—');
  f.viewer.ready = true; f.panel.dispose(); f.presets[0].fire('click'); assert.equal(f.calls.length, 0);
});
