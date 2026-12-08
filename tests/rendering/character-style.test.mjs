import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCharacterStyle, characterStyleState, CHARACTER_STYLE_PRESETS, DEFAULT_CHARACTER_STYLE, characterStylePreset, characterStylePresets, characterSurfacePolish } from '../../src/rendering/character-style.js';
import { createLightingControls, validLightingPatch } from '../../src/rendering/lighting-controls.js';

function actor(id = 'cyrene') {
  const features = { referenceLighting: true, screenshotReference: true, frontlitReference: false, toon: true, outlines: false, rim: true, emission: false };
  const controls = createLightingControls({ direction: [-.35, .52, .78], referenceDirection: [-.2, .8, .6], reference: true });
  let polish = 'warm';
  const calls = [], fixed = { expression: 'happy', posture: 'talk', bodyElapsed: 12.5, camera: { view: 'closeup', zoom: .85 }, blush: { face: .4 } };
  const result = { id, isFallback: false, controls, features, calls, fixed,
    getState() { return { ...fixed, lighting: controls.getState({ active: features.toon }), ...(id === 'cyrene' ? { renderFeatures: { ...features }, surfacePolish: { profile: polish } }
      : { characterRender: { status: 'enhanced', available: { screenshotReference: true, frontlitReference: true }, features: { ...features } } }) }; },
    setRenderFeatures(patch) { calls.push(['features', patch]); Object.assign(features, patch); controls.setReference(features.referenceLighting && (id !== 'mem' || features.screenshotReference)); return true; },
    setSurfacePolish(value) { calls.push(['polish', value]); polish = value; return true; },
    resetLighting() { calls.push(['reset']); return controls.reset(); }, setLighting(patch) { calls.push(['lighting', patch]); return controls.set(patch); },
    state() { return { ...result.getState(), ready: true, characterId: id }; },
  }; return result;
}

test('seven immutable presets retain the six original recipes and default all three actors to autumn', () => {
  assert.equal(DEFAULT_CHARACTER_STYLE, 'frontlit'); assert.equal(CHARACTER_STYLE_PRESETS.length, 7);
  assert.equal(new Set(CHARACTER_STYLE_PRESETS.map(p => p.id)).size, 7); assert.ok(Object.isFrozen(CHARACTER_STYLE_PRESETS));
  for (const p of CHARACTER_STYLE_PRESETS) {
    assert.ok(Object.isFrozen(p)); assert.ok(Object.isFrozen(p.features)); assert.ok(Object.isFrozen(p.swatches));
    assert.deepEqual(Object.keys(p.features), p.id === 'frontlit' ? ['referenceLighting', 'screenshotReference', 'frontlitReference'] : ['referenceLighting', 'screenshotReference']);
    assert.ok(Object.isFrozen(p.characters));
    if (p.lighting) { assert.ok(Object.isFrozen(p.lighting)); assert.equal(validLightingPatch(p.lighting), true); assert.equal(Object.keys(p.lighting).length, 6); }
  }
  assert.equal(characterStylePreset('warm').lighting, null);
  assert.deepEqual(characterStylePreset('classic').features, { referenceLighting: false, screenshotReference: false });
});
test('directional styles use broad transitions and do not amplify the shadow above their shared light', () => {
  for (const p of CHARACTER_STYLE_PRESETS.filter(p => p.lighting)) {
    assert.ok(p.lighting.shadowBrightness >= .8 && p.lighting.shadowBrightness <= 1, `${p.id}: excessive or inverted contrast`);
    assert.ok(p.lighting.softness >= 1.8, `${p.id}: narrow toon terminator`);
  }
  const moon = characterStylePreset('moonlight').lighting, stage = characterStylePreset('stage').lighting;
  assert.ok(moon.intensity < 1, 'Moonlight keeps its dim night atmosphere');
  assert.ok(moon.softness > stage.softness, 'Moonlight is softer than stage light');
  assert.ok(stage.shadowBrightness < characterStylePreset('sunset').lighting.shadowBrightness, 'Stage retains directional contrast');
  for (const id of ['warm', 'classic']) assert.equal(characterStylePreset(id).lighting, null, `${id}: native default recipe changed`);
});
test('applying/resetting the shared default configures autumn flags, complete light and adult optical profile on all actors', () => {
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    const a = actor(id), fixed = structuredClone(a.fixed);
    assert.ok(characterStylePresets(id).some(p => p.id === DEFAULT_CHARACTER_STYLE));
    assert.equal(applyCharacterStyle(a, DEFAULT_CHARACTER_STYLE), true);
    const initial = a.state();
    assert.equal(characterStyleState(initial).id, 'frontlit');
    assert.equal(characterStyleState(initial).defaultId, 'frontlit');
    assert.equal(a.features.frontlitReference, true);
    assert.deepEqual(initial.lighting.settings, characterStylePreset('frontlit').lighting);
    if (id === 'cyrene') assert.equal(initial.surfacePolish.profile, 'off');
    for (const preset of characterStylePresets(id)) {
      assert.equal(applyCharacterStyle(a, preset.id), true);
      assert.equal(applyCharacterStyle(a, DEFAULT_CHARACTER_STYLE), true);
      assert.deepEqual(a.state(), initial);
    }
    assert.deepEqual(a.fixed, fixed);
  }
});
test('native warm recognition is read-only and external edits cannot leave a stale selected card', () => {
  const a = actor(); assert.equal(characterStyleState(a.state()).id, 'warm'); assert.equal(a.calls.length, 0);
  a.controls.set({ intensity: .83 }); assert.equal(characterStyleState(a.state()).id, null);
  a.controls.reset(); a.features.screenshotReference = false; assert.equal(characterStyleState(a.state()).id, null);
  a.features.referenceLighting = false; assert.equal(characterStyleState(a.state()).id, null, 'Classic needs its own enhancement, not an inactive warm request');
  a.setSurfacePolish('classic'); assert.equal(characterStyleState(a.state()).id, 'classic');
  // Screenshot tint is inactive with the master recipe off: same rendered style.
  a.features.screenshotReference = true; assert.equal(characterStyleState(a.state()).id, 'classic');
});
test('all presets replace both recipe and complete light settings on each actor, preserving unrelated state', () => {
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    const a = actor(id), untouched = structuredClone(a.fixed);
    for (const p of characterStylePresets(id)) {
      a.controls.set({ azimuth: 137, elevation: -52, intensity: .2, color: '#123456', shadowBrightness: .3, softness: 2.9 });
      assert.equal(applyCharacterStyle(a, p.id), true);
      assert.equal(characterStyleState(a.state()).id, p.id);
      assert.deepEqual(a.fixed, untouched);
      assert.deepEqual({ outlines: a.features.outlines, rim: a.features.rim, emission: a.features.emission, toon: a.features.toon }, { outlines: false, rim: true, emission: false, toon: true });
      if (p.lighting) for (const [key, value] of Object.entries(p.lighting)) assert.equal(a.getState().lighting.settings[key], value);
      else assert.equal(a.getState().lighting.customized, false);
    }
  }
});
test('frontlit works on all verified actors, resets on every old preset and refuses legacy adapters', () => {
  assert.deepEqual(characterStylePresets('unknown'), []);
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    const a = actor(id);
    assert.equal(characterStylePresets(id).length, 7);
    assert.equal(applyCharacterStyle(a, 'frontlit'), true); assert.equal(characterStyleState(a.state()).id, 'frontlit');
    a.features.frontlitReference = false; assert.equal(characterStyleState(a.state()).id, null);
    for (const p of characterStylePresets(id).filter(p => p.id !== 'frontlit')) {
      applyCharacterStyle(a, 'frontlit'); assert.equal(applyCharacterStyle(a, p.id), true);
      assert.equal(a.features.frontlitReference, false); assert.equal(characterStyleState(a.state()).id, p.id);
    }
    delete a.features.frontlitReference; const before = a.state(), calls = a.calls.length;
    assert.equal(applyCharacterStyle(a, 'frontlit'), false, 'Legacy actors must not silently omit the palette');
    assert.deepEqual(a.state(), before); assert.equal(a.calls.length, calls);
  }
  for (const id of ['mini-cyrene', 'mem']) {
    const a = actor(id), getState = a.getState.bind(a);
    a.getState = () => { const s = getState(); s.characterRender.available.frontlitReference = false; return s; };
    assert.equal(applyCharacterStyle(a, 'frontlit'), false); assert.equal(a.calls.length, 0);
    a.features.frontlitReference = true; a.controls.set(characterStylePreset('frontlit').lighting);
    assert.equal(characterStyleState(a.state()).id, null, 'Unavailable palette cannot be recognized as active');
  }
});
test('a failure after leaving frontlit rolls back each actor palette flag and complete light', () => {
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    const a = actor(id); applyCharacterStyle(a, 'frontlit');
    const before = a.state(), set = a.setLighting.bind(a); let first = true;
    a.setLighting = patch => { if (first) { first = false; return false; } return set(patch); };
    assert.equal(applyCharacterStyle(a, 'moonlight'), false); assert.deepEqual(a.state(), before);
  }
});
test('selecting warm still returns exact native light vectors, not a rounded angle approximation', () => {
  const a = actor(), original = a.getState().lighting;
  for (const p of CHARACTER_STYLE_PRESETS) { applyCharacterStyle(a, p.id); applyCharacterStyle(a, 'warm'); assert.deepEqual(a.getState().lighting, original); }
});
test('independent actors retain style choices and default reset affects only its target', () => {
  const a = actor(), b = actor('mem'); applyCharacterStyle(a, 'sunset'); applyCharacterStyle(b, 'moonlight');
  const saved = b.state(); applyCharacterStyle(a, DEFAULT_CHARACTER_STYLE); assert.deepEqual(b.state(), saved);
});
test('unknown or non-string identifiers reject before touching state or executing getters', () => {
  const a = actor(), before = a.state(); let accessed = false;
  for (const bad of [null, undefined, {}, [], 1, 'toString', '__proto__', 'unknown', { get id() { accessed = true; return 'warm'; } }]) assert.equal(applyCharacterStyle(a, bad), false);
  assert.equal(accessed, false); assert.equal(a.calls.length, 0); assert.deepEqual(a.state(), before);
});
test('loading, lost context, disposed, unsupported sources and original-color modes report disabled', () => {
  const a = actor();
  for (const patch of [{ ready: false }, { contextLost: true }, { disposed: true }, { shaderFallback: true }, { characterId: 'unknown' }, { lighting: { available: false } }, { lighting: { available: true, active: false } }]) {
    const state = characterStyleState({ ...a.state(), ...patch }); assert.equal(state.available, false); assert.ok(state.reason);
  }
  const b = actor('mem'), unknown = b.state(); unknown.characterRender.available.screenshotReference = false;
  assert.equal(characterStyleState(unknown).available, false);
  a.features.toon = false; assert.equal(applyCharacterStyle(a, 'warm'), false); assert.equal(a.calls.length, 0);
  a.features.toon = true; a.isFallback = true; assert.equal(applyCharacterStyle(a, 'warm'), false);
});
test('rejected feature patches are no-ops; later failures restore exact palette and custom direction state', () => {
  for (const custom of [false, true]) {
    const a = actor('mem'); a.controls.set({ intensity: .9, color: '#b0c0ff' });
    if (custom) a.controls.set({ azimuth: 70, elevation: 30 });
    const before = a.state(), setter = a.setLighting.bind(a); let first = true;
    a.setLighting = patch => { if (first) { first = false; return false; } return setter(patch); };
    assert.equal(applyCharacterStyle(a, 'sunset'), false); assert.deepEqual(a.state(), before);
    a.setRenderFeatures = () => false; assert.equal(applyCharacterStyle(a, 'classic'), false); assert.deepEqual(a.state(), before);
  }
});
test('thrown partial-update errors roll back; unrecoverable failure is not silently reported as unchanged', () => {
  const a = actor(), before = a.state(), reset = a.resetLighting.bind(a); let first = true;
  a.resetLighting = () => { if (first) { first = false; throw Error('injected'); } return reset(); };
  assert.equal(applyCharacterStyle(a, 'classic'), false); assert.deepEqual(a.state(), before);
  a.resetLighting = () => false; assert.throws(() => applyCharacterStyle(a, 'sunset'), /无法完整恢复/);
});

test('all six adult non-frontlit styles select their own profile; companions never receive polishing', () => {
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    const a = actor(id);
    for (const p of characterStylePresets(id)) {
      assert.equal(applyCharacterStyle(a, p.id), true);
      assert.equal(characterStyleState(a.state()).id, p.id);
      const wanted = id === 'cyrene' && p.id !== 'frontlit' ? p.id : 'off';
      assert.equal(characterSurfacePolish(id, p.id), wanted);
      if (id === 'cyrene') assert.equal(a.state().surfacePolish.profile, wanted);
      else assert.equal(a.calls.filter(c => c[0] === 'polish').length, 0);
    }
  }
  const legacy = actor(); delete legacy.setSurfacePolish; const before = legacy.state();
  assert.equal(applyCharacterStyle(legacy, 'daylight'), false); assert.equal(applyCharacterStyle(legacy, 'sunset'), false);
  assert.equal(legacy.calls.length, 0); assert.deepEqual(legacy.state(), before);
  assert.equal(applyCharacterStyle(legacy, 'warm'), false); assert.equal(applyCharacterStyle(legacy, 'classic'), false);
  assert.equal(applyCharacterStyle(legacy, 'frontlit'), true);
});

test('disabling any non-frontlit quality profile, including native classic, honestly reports custom', () => {
  const a = actor();
  for (const p of characterStylePresets('cyrene').filter(p => p.id !== 'frontlit')) {
    applyCharacterStyle(a, p.id); a.setSurfacePolish('off'); assert.equal(characterStyleState(a.state()).id, null, p.id);
    a.setSurfacePolish(p.id === 'daylight' ? 'sunset' : 'daylight'); assert.equal(characterStyleState(a.state()).id, null, p.id);
    a.setSurfacePolish(p.id); assert.equal(characterStyleState(a.state()).id, p.id);
  }
  applyCharacterStyle(a, 'frontlit'); assert.equal(a.state().surfacePolish.profile, 'off');
  assert.equal(characterStyleState(a.state()).id, 'frontlit');
  applyCharacterStyle(a, 'warm'); assert.equal(a.state().surfacePolish.profile, 'warm');
});

test('rejected or thrown polish transactions restore the prior recipe, enhancement and custom light together', () => {
  for (const initial of ['warm', 'daylight', 'sunset', 'moonlight', 'stage', 'classic', 'frontlit']) for (const kind of ['polish-reject', 'polish-partial-throw', 'light-reject']) {
    const a = actor(); applyCharacterStyle(a, initial); a.controls.set({ azimuth: 83, color: '#e0c0ff' });
    const before = a.state(), polish = a.setSurfacePolish.bind(a), light = a.setLighting.bind(a); let first = true;
    if (kind.startsWith('polish')) a.setSurfacePolish = value => {
      if (first) { first = false; if (kind === 'polish-partial-throw') { polish(value); throw Error('partial'); } return false; }
      return polish(value);
    };
    else a.setLighting = patch => { if (first) { first = false; return false; } return light(patch); };
    assert.equal(applyCharacterStyle(a, 'sunset'), false); assert.deepEqual(a.state(), before, `${initial}/${kind}`);
  }
});
