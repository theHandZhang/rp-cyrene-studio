import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterStylePanel } from '../../src/ui/character-style-panel.js';
import { applyCharacterStyle, characterStyleState, DEFAULT_CHARACTER_STYLE } from '../../src/rendering/character-style.js';
import { createLightingControls } from '../../src/rendering/lighting-controls.js';

class Element {
  children = []; listeners = new Map(); attributes = new Map(); dataset = {}; disabled = true; textContent = ''; style = { setProperty() {} };
  addEventListener(type, fn) { this.listeners.set(type, fn); } removeEventListener(type) { this.listeners.delete(type); }
  setAttribute(key, value) { this.attributes.set(key, value); } append(...children) { this.children.push(...children); }
  focus() { this.focused = true; } fire(type, event = {}) { this.listeners.get(type)?.(event); }
}
function setup() {
  const elements = Object.fromEntries(['style-presets', 'style-reset', 'style-current', 'style-status', 'stage-style'].map(id => [id, new Element()]));
  const controls = createLightingControls({ direction: [-.35, .52, .78], reference: true });
  const features = { referenceLighting: true, screenshotReference: true, frontlitReference: false }, events = [], calls = [];
  let contextLost = false, polish = 'warm';
  const actor = { id: 'cyrene', getState: () => ({ lighting: controls.getState(), ...(actor.id === 'cyrene'
    ? { renderFeatures: { ...features }, surfacePolish: { profile: polish } } : { characterRender: { status: 'enhanced', available: { screenshotReference: true, frontlitReference: true }, features: { ...features } } }) }),
    setRenderFeatures(patch) { Object.assign(features, patch); controls.setReference(features.referenceLighting); return true; },
    setSurfacePolish(value) { polish = value; return true; },
    resetLighting: () => controls.reset(), setLighting: patch => controls.set(patch) };
  assert.equal(applyCharacterStyle(actor, DEFAULT_CHARACTER_STYLE), true);
  const viewer = { ready: true, getDebugState() { return { ...actor.getState(), characterId: actor.id, ready: viewer.ready, contextLost }; },
    setStylePreset(id) { calls.push(id); return applyCharacterStyle(actor, id); } };
  const panel = createCharacterStylePanel({ getViewer: () => viewer, documentObject: { createElement: () => new Element(), getElementById: id => elements[id] },
    onEvent: text => events.push(text), onChange: () => panel.paint(viewer.getDebugState(), viewer.ready) });
  const paint = () => panel.paint(viewer.getDebugState(), viewer.ready); paint();
  return { panel, actor, elements, buttons: elements['style-presets'].children, viewer, controls, events, calls, paint, lost(value) { contextLost = value; paint(); } };
}

test('seven accessible adult cards are created once, selected from real state, with a separate default reset', () => {
  const f = setup(), buttons = [...f.buttons]; assert.equal(buttons.length, 7);
  const autumn = buttons.find(b => b.dataset.stylePreset === 'frontlit');
  assert.equal(autumn.attributes.get('aria-pressed'), 'true'); assert.equal(f.elements['style-reset'].disabled, true);
  assert.equal(autumn.children[1].children[1].textContent, '默认');
  assert.equal(buttons[0].children[1].children.length, 1, 'Warm must no longer have a default badge');
  buttons[2].fire('click'); assert.equal(f.calls.at(-1), 'sunset'); assert.equal(f.elements['style-current'].textContent, '落日暖光');
  for (let i = 0; i < 5; i++) f.paint(); assert.deepEqual(f.buttons, buttons); assert.deepEqual(f.events, ['配色与光照：落日暖光']);
  f.elements['style-reset'].fire('click'); assert.equal(characterStyleState(f.viewer.getDebugState()).id, 'frontlit');
  assert.equal(f.elements['stage-style'].textContent, '配色与光照 · 秋日向光'); f.panel.dispose();
});
test('external API edits show custom without clearing controls or misreporting the selected preset', () => {
  const f = setup(); f.controls.set({ intensity: .53 }); f.paint();
  assert.equal(f.elements['style-current'].textContent, '自定义');
  assert.ok(f.buttons.every(b => b.attributes.get('aria-pressed') === 'false')); assert.equal(f.elements['style-reset'].disabled, false);
  f.panel.dispose();
});
test('keyboard arrows move focus, Home/End work, and only activation applies a preset', () => {
  const f = setup(); let stopped = 0;
  f.buttons[0].fire('keydown', { key: 'ArrowRight', preventDefault() { stopped++; }, stopPropagation() { stopped++; } });
  assert.equal(f.buttons[1].focused, true); assert.equal(stopped, 2); assert.equal(f.calls.length, 0);
  f.buttons[1].fire('keydown', { key: 'End', preventDefault() {}, stopPropagation() {} }); assert.equal(f.buttons.at(-1).focused, true);
  f.buttons.at(-1).fire('keydown', { key: 'Home', preventDefault() {}, stopPropagation() {} }); assert.equal(f.buttons[0].focused, true);
  f.panel.dispose();
});
test('all three actors expose autumn and keyboard navigation includes it without rebuilding cards', () => {
  const f = setup(), original = [...f.buttons], frontlit = f.buttons.find(b => b.dataset.stylePreset === 'frontlit');
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    f.actor.id = id; f.paint(); assert.equal(frontlit.hidden, false); assert.equal(frontlit.disabled, false);
    frontlit.fire('click'); assert.equal(f.elements['style-current'].textContent, '秋日向光');
    assert.equal(frontlit.attributes.get('aria-pressed'), 'true');
    f.buttons.find(b => b.dataset.stylePreset === 'stage').fire('keydown', { key: 'ArrowRight', preventDefault() {}, stopPropagation() {} });
    assert.equal(frontlit.focused, true); assert.deepEqual(f.buttons, original);
  }
  f.actor.id = 'unknown'; f.paint(); const calls = f.calls.length;
  assert.equal(frontlit.hidden, true); assert.equal(frontlit.disabled, true); frontlit.fire('click'); assert.equal(f.calls.length, calls);
  f.panel.dispose();
});
test('loading/context loss/disposal disable activation, and recovery preserves the chosen style', () => {
  const f = setup(); f.buttons[3].fire('click'); f.lost(true);
  assert.ok(f.buttons.every(b => b.disabled)); f.buttons[0].fire('click'); assert.equal(f.calls.length, 1);
  assert.match(f.elements['style-status'].textContent, /图形上下文/);
  f.lost(false); assert.equal(f.buttons[3].attributes.get('aria-pressed'), 'true');
  f.viewer.ready = false; f.paint(); assert.match(f.elements['style-status'].textContent, /等待/);
  f.viewer.ready = true; f.paint(); f.panel.dispose(); f.buttons[0].fire('click'); assert.equal(f.calls.length, 1);
});
