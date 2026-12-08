import test from 'node:test';
import assert from 'node:assert/strict';
import { TOWN_RECIPE, TOWN_LIGHT_DIRECTION_GLTF } from '../../src/rendering/character-lighting.js';
import { TOWN_RECIPE as ADULT_RECIPE } from '../../src/rendering/avatar-materials.js';
import { COMPANION_LIGHTING } from '../../src/rendering/companion-render-policy.js';
import { companionFragment } from '../../src/rendering/companion-shaders.js';

test('extracting shared lighting leaves every adult town coefficient unchanged', () => {
  assert.deepEqual(TOWN_RECIPE, {
    lightDirectionWorld: [-.35, -.78, .52], lightMapDiffuseThresholdInfluence: .35,
    rampCoordinateScale: 1.25, rampCoordinateOffset: -.32, hairRampCoordinateBias: -.18,
    coolRampMix: .2, lightGain: .86, shadowGain: .76, lightBandCenter: .46, lightBandSoftness: .08,
    faceLightRgb: [1, .97, .96], faceLightGain: 1, bodyRampRowFixed: 0,
    outlineFallbackBodySrgb: [.24, .12, .32], outlineFallbackHairSrgb: [.42, .06, .25],
  });
});

test('adult and companions share the pinned lighting calibration, not adult texture masks', () => {
  assert.equal(ADULT_RECIPE, TOWN_RECIPE);
  assert.deepEqual(TOWN_LIGHT_DIRECTION_GLTF, [-.35, .52, .78]);
  assert.deepEqual(COMPANION_LIGHTING.lightDirectionWorld, TOWN_LIGHT_DIRECTION_GLTF);
  assert.equal(COMPANION_LIGHTING.shadowGain, TOWN_RECIPE.shadowGain);
  assert.equal(COMPANION_LIGHTING.litGain, TOWN_RECIPE.lightGain);
  assert.equal(COMPANION_LIGHTING.rampCoordinateScale, TOWN_RECIPE.rampCoordinateScale);
  assert.equal(COMPANION_LIGHTING.rampCoordinateOffset, TOWN_RECIPE.rampCoordinateOffset);
  assert.equal(COMPANION_LIGHTING.hairRampCoordinateBias, TOWN_RECIPE.hairRampCoordinateBias);
  assert.deepEqual(COMPANION_LIGHTING.faceLightSrgb, TOWN_RECIPE.faceLightRgb);
  assert.match(COMPANION_LIGHTING.policy, /no borrowed.*maps/i);
});

test('default companion rim is narrow, source-colored and within the base-color light budget', () => {
  assert.deepEqual(COMPANION_LIGHTING.rimEdges, [.70, .97]);
  assert.equal(COMPANION_LIGHTING.rimStrength, .12);
  assert.ok(COMPANION_LIGHTING.litGain + COMPANION_LIGHTING.rimStrength <= 1);
  assert.match(companionFragment, /texel\.rgb \* uRimColor \* uRim/);
  assert.match(companionFragment, /vec3\(1\.0\) - clamp\(shaded, 0\.0, 1\.0\)/);
  assert.doesNotMatch(companionFragment, /shaded\s*\+=\s*uRimColor/);
});

test('even rim-only mode preserves black and bright headroom without bleaching the base hue', () => {
  for (const base of [0, .001, .02, .2, .5, .9, 1]) for (const toon of [false, true]) for (const band of [0, .5, 1]) {
    const gain = toon ? COMPANION_LIGHTING.shadowGain + (COMPANION_LIGHTING.litGain - COMPANION_LIGHTING.shadowGain) * band : 1;
    const shaded = base * gain;
    for (const rimTint of [0, .5, 1]) {
      const result = shaded + base * rimTint * COMPANION_LIGHTING.rimStrength * (1 - shaded);
      assert.ok(result >= shaded && result <= 1);
      if (base === 0) assert.equal(result, 0);
      if (toon) assert.ok(result <= base, 'Default toon + rim cannot brighten past the original channel');
      if (base === 1 && !toon) assert.equal(result, 1, 'White cannot accumulate excess light');
    }
  }
});
