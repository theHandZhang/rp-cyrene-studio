import * as THREE from 'three';

// Runtime art-direction controls, separate from immutable source/calibration recipes.
// Angles describe the direction TOWARD a world-space light: +Z = front, +Y = up.
export const LIGHTING_RANGES = Object.freeze({
  azimuth: Object.freeze([-180, 180]), elevation: Object.freeze([-90, 90]),
  intensity: Object.freeze([0, 2]), shadowBrightness: Object.freeze([0, 2]), softness: Object.freeze([0, 3]),
});
export const LIGHTING_DEFAULTS = Object.freeze({ intensity: 1, color: '#ffffff', shadowBrightness: 1, softness: 1 });
export const LIGHTING_PRESETS = Object.freeze({
  front: Object.freeze({ azimuth: 0, elevation: 25 }), left: Object.freeze({ azimuth: -90, elevation: 25 }),
  right: Object.freeze({ azimuth: 90, elevation: 25 }), back: Object.freeze({ azimuth: 180, elevation: 25 }),
});
export function validLightingPatch(patch) {
  if (!patch || typeof patch !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(patch))) return false;
  const descriptors = Object.getOwnPropertyDescriptors(patch), keys = Reflect.ownKeys(descriptors);
  return keys.length > 0 && keys.every(key => {
    const descriptor = descriptors[key];
    if (typeof key !== 'string' || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) return false;
    const value = descriptor.value;
    return key === 'color' ? typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
      : Object.hasOwn(LIGHTING_RANGES, key) && typeof value === 'number' && Number.isFinite(value)
        && value >= LIGHTING_RANGES[key][0] && value <= LIGHTING_RANGES[key][1];
  });
}
export function lightingAngles(direction) {
  const v = new THREE.Vector3(...direction).normalize();
  return { azimuth: THREE.MathUtils.radToDeg(Math.atan2(v.x, v.z)),
    elevation: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(v.y, -1, 1))) };
}
export function lightingDirection({ azimuth, elevation }) {
  const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).normalize();
}

export function createLightingControls({ direction, referenceDirection = direction, reference = false }) {
  const original = new THREE.Vector3(...direction).normalize(), originalReference = new THREE.Vector3(...referenceDirection).normalize();
  const lightWorld = original.clone(), referenceLightWorld = originalReference.clone();
  const values = { ...LIGHTING_DEFAULTS };
  let customDirection = null, useReference = reference;
  const uniforms = {
    uLightingIntensity: { value: 1 }, uLightingColor: { value: new THREE.Color(0xffffff) },
    uLightingShadow: { value: 1 }, uLightingSoftness: { value: 1 },
  };
  const defaultAngles = () => lightingAngles((useReference ? originalReference : original).toArray());
  function apply() {
    // No trigonometric roundtrip on defaults: keep BOTH original recipes exact.
    lightWorld.copy(customDirection ? lightingDirection(customDirection) : original);
    referenceLightWorld.copy(customDirection ? lightWorld : originalReference);
    uniforms.uLightingIntensity.value = values.intensity;
    uniforms.uLightingColor.value.setStyle(values.color, THREE.SRGBColorSpace);
    uniforms.uLightingShadow.value = values.shadowBrightness;
    uniforms.uLightingSoftness.value = values.softness;
  }
  return {
    uniforms, lightWorld, referenceLightWorld,
    setReference(value) { useReference = Boolean(value); },
    set(patch) {
      if (!validLightingPatch(patch)) return false;
      if (Object.hasOwn(patch, 'azimuth') || Object.hasOwn(patch, 'elevation')) {
        const previous = customDirection ?? defaultAngles();
        customDirection = { azimuth: patch.azimuth ?? previous.azimuth, elevation: patch.elevation ?? previous.elevation };
      }
      for (const key of Object.keys(LIGHTING_DEFAULTS)) if (Object.hasOwn(patch, key)) values[key] = key === 'color' ? patch[key].toLowerCase() : patch[key];
      apply(); return true;
    },
    reset() { customDirection = null; Object.assign(values, LIGHTING_DEFAULTS); apply(); return true; },
    getState({ available = true, active = available, reason = null } = {}) {
      return { available, active, reason, settings: { ...(customDirection ?? defaultAngles()), ...values },
        defaults: { ...defaultAngles(), ...LIGHTING_DEFAULTS },
        customized: customDirection !== null || Object.entries(LIGHTING_DEFAULTS).some(([key, value]) => values[key] !== value),
        directionOverridden: customDirection !== null,
        lightDirectionWorld: (useReference ? referenceLightWorld : lightWorld).toArray(),
        profile: useReference ? 'reference' : 'town', space: 'world',
        policy: 'Character-only diffuse controls; constant face fill, unchanged emission/alpha/geometry. No cast shadows or environment lighting.' };
    },
  };
}

export const lightingControlsGLSL = /* glsl */`
  uniform float uLightingIntensity;
  uniform vec3 uLightingColor;
  uniform float uLightingShadow;
  uniform float uLightingSoftness;
  float controlledLightBand(float coord, vec2 edges, float footprint) {
    // Keep the native toon edges at 1 (and the hard/AA path below 1), but
    // widening a very narrow .08 reference band by a multiplier alone barely
    // softens it. Add angular spread above 1, shared by adult and companions.
    float delta = (edges.y - edges.x) * .5 * (uLightingSoftness - 1.0)
      + .12 * max(uLightingSoftness - 1.0, 0.0);
    float aa = max(footprint, uLightingSoftness == 0.0 ? .00001 : 0.0);
    return smoothstep(edges.x - delta - aa, edges.y + delta + aa, coord);
  }
  vec3 controlledLightColor(vec3 color, float lit) {
    // One illumination tint/intensity for BOTH sides of the surface. Mixing
    // a dim blue key with an independent bright white fill inverted moonlit
    // skin into pink patches and separated the neck from the constant face.
    // Shadow brightness is relative to this shared light, not a second lamp.
    vec3 illumination = uLightingColor * uLightingIntensity;
    return color * illumination * mix(uLightingShadow, 1.0, lit);
  }
`;
