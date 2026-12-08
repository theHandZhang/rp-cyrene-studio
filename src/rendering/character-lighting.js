// Pinned town_toon_recipe_v03_fixed_row.json. Shared Web art direction, not a
// reconstruction of the game's shader, SDF, specular or scene-light globals.
// Keep the adult values intact; companions reuse only the lighting calibration,
// never the adult's asset-specific LightMap, ramps, masks or geometry indices.
export const TOWN_RECIPE = Object.freeze({
  lightDirectionWorld: [-0.35, -0.78, 0.52],
  lightMapDiffuseThresholdInfluence: 0.35,
  rampCoordinateScale: 1.25, rampCoordinateOffset: -0.32, hairRampCoordinateBias: -0.18,
  coolRampMix: 0.2, lightGain: 0.86, shadowGain: 0.76,
  lightBandCenter: 0.46, lightBandSoftness: 0.08,
  faceLightRgb: [1, 0.97, 0.96], faceLightGain: 1, bodyRampRowFixed: 0,
  outlineFallbackBodySrgb: [0.24, 0.12, 0.32], outlineFallbackHairSrgb: [0.42, 0.06, 0.25],
});

// The pinned direction is Blender Z-up. glTF is Y-up/front +Z; convert once,
// then normalize in each material installer exactly as the adult already does.
export const TOWN_LIGHT_DIRECTION_GLTF = Object.freeze([
  TOWN_RECIPE.lightDirectionWorld[0], TOWN_RECIPE.lightDirectionWorld[2], -TOWN_RECIPE.lightDirectionWorld[1],
]);
