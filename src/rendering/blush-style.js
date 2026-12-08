/** Web-authored blush visibility calibration, not recovered game parameters. */
export const BLUSH_STYLE = Object.freeze({
  faceResponse: 'linear-opacity',
  onset: .20, // Ear enhancement only; the face has no low-end dead zone.
  faceMaxGain: 5,
  earMaxGain: 1.4,
  maxOpacity: .88,
  strongColorLinear: Object.freeze([1, .12, .22]),
});
const unit = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

/** CPU-owned target shared by material uniforms and numeric tests.
 * Face: keep the full-strength tint/gain fixed, then fade its clamped opacity
 * by the independent weight in the shader. Multiplying changing weight, gain
 * AND tint caused a flat low end and a steep high end. Zero still blends nothing.
 * Ears retain their existing 20–100% gain/tone calibration.
 */
export function blushStyleResponse(weight, region, enabled = true) {
  if (!['face', 'ears'].includes(region)) throw new RangeError('Unknown blush region.');
  if (enabled && region === 'face') {
    return { gain: BLUSH_STYLE.faceMaxGain, tone: 1, maxOpacity: BLUSH_STYLE.maxOpacity };
  }
  const t = enabled ? unit((unit(weight) - BLUSH_STYLE.onset) / (1 - BLUSH_STYLE.onset)) : 0;
  const tone = t * t * (3 - 2 * t);
  const maximum = region === 'face' ? BLUSH_STYLE.faceMaxGain : BLUSH_STYLE.earMaxGain;
  return { gain: 1 + (maximum - 1) * tone, tone, maxOpacity: enabled ? BLUSH_STYLE.maxOpacity : 1 };
}
