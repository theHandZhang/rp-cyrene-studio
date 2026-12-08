import { blendTRS } from './face-pose-tuning.js';

/** Screenshot-guided Web pose, composed from existing clips; not a native game expression. */
export const SULKY_TUNING = Object.freeze({
  kind: 'web-runtime-only',
  reference: 'Screenshot_2026-11-01-02-26-12-872_tv.danmaku.bil.jpg',
  sources: Object.freeze(['neutral', 'angry', 'disdain', 'sleepy', 'pout']),
  eyes: Object.freeze({ from: 'disdain', to: 'sleepy', weight: .15 }),
  // The sample has a flatter upper lid, not the previous steep inner-corner
  // slant. Small parent-local Y offsets; native blink still owns full closure.
  upperLidY: Object.freeze({ eyeup_inn_L: .0012, eyeup_inn_R: .0012,
    eyeup_M_L: .0006, eyeup_M_R: .0006, eyeup_out_L: -.0007, eyeup_out_R: -.0007 }),
  brows: Object.freeze({ source: 'angry', L: 1.40, R: 1.35, M: 1.40 }),
  mouth: Object.freeze({ from: 'angry', to: 'pout', weight: .35 }),
  // Keep teeth behind the sealed, off-centre lips instead of exposing a white
  // sliver at the old mouth location. This is a pose offset, not hidden geometry.
  teethInset: .003,
  // Stretch only the short ink stroke (⊣), never the shared mouth-corner bone:
  // the same bone also skins the oral cavity, cheeks and side profile.
  cornerCrease: Object.freeze({ bone: 'lipConner_L', scope: 'lip-ink-only', inkScaleY: 14, surfaceClearance: .002 }),
  // Exact lip-bone offsets in the existing rig's parent-local metres (+X is
  // screen-right in the front view). Both lip edges move together: no open jaw.
  lipOffsets: Object.freeze({
    lipConner_L: Object.freeze([.0011, .0006, 0]),
    lipConner_R: Object.freeze([.0004, -.0007, 0]),
    lipUpper_00_L: Object.freeze([.0040, -.0004, 0]),
    lipLower_00_L: Object.freeze([.0040, -.0004, 0]),
    lipUpper_01_L: Object.freeze([.0011, .0005, 0]),
    lipLower_01_L: Object.freeze([.0011, .0005, 0]),
    lipUpper_00_R: Object.freeze([.0022, -.0006, 0]),
    lipLower_00_R: Object.freeze([.0022, -.0006, 0]),
    lipUpper_01_R: Object.freeze([.0014, -.0006, 0]),
    lipLower_01_R: Object.freeze([.0014, -.0006, 0]),
    lipUpper_M: Object.freeze([.0033, -.0002, 0]),
    lipLower_M: Object.freeze([.0033, -.0002, 0]),
  }),
});

export const SULKY_EYE_BONES = Object.freeze([
  'eyeEnd_01', 'eyeEnd', 'eye_All', 'eye', 'eyeconner_inn', 'eyeconner_out',
  'eyedn_M', 'eyedn_inn', 'eyedn_out', 'eyeup_M', 'eyeup_inn', 'eyeup_out', 'orbit', 'socketUpper',
].flatMap(stem => [`${stem}_L`, `${stem}_R`]));
export const SULKY_BROW_BONES = Object.freeze(['brow_M', ...[
  'brow_Inn', 'brow_Mid', 'brow_Out', 'eyebrow_Inn', 'eyebrow_Mid', 'eyebrow_Out',
].flatMap(stem => [`${stem}_L`, `${stem}_R`])]);
export const SULKY_MOUTH_BONES = Object.freeze([
  'DownTeeth', 'JawdnEnd_M', 'UpTeeth', 'lipConner_L', 'lipConner_R',
  'lipLower_00_L', 'lipLower_00_R', 'lipLower_01_L', 'lipLower_01_R', 'lipLower_M',
  'lipUpper_00_L', 'lipUpper_00_R', 'lipUpper_01_L', 'lipUpper_01_R', 'lipUpper_M',
  'mouthLower_M', 'mouthUpper_01_L', 'mouthUpper_01_R', 'mouthUpper_02_L', 'mouthUpper_02_R', 'mouthUpper_03_L', 'mouthUpper_03_R',
]);
// Keep the rig compatibility check; both cheeks retain the neutral pose copied below.
export const SULKY_CHEEK_BONES = Object.freeze(['chhek_L', 'chhek_R']);
const regions = [SULKY_EYE_BONES, SULKY_BROW_BONES, SULKY_MOUTH_BONES, SULKY_CHEEK_BONES];
const copy = trs => ({ position: trs.position.clone(), quaternion: trs.quaternion.clone(), scale: trs.scale.clone() });
const blend = (a, b, t) => ({ position: a.position.clone().lerp(b.position, t),
  quaternion: a.quaternion.clone().slerp(b.quaternion, t).normalize(), scale: a.scale.clone().lerp(b.scale, t) });
const side = name => name.endsWith('_L') ? 'L' : name.endsWith('_R') ? 'R' : 'M';

/** Prepare once, before the existing intensity / Wink / Blink / prayer layers.
 * Older bundles lacking any dependency simply do not offer this optional face.
 * Never mutate source clips, shared face roots, body bones or other expressions.
 */
export function createSulkyRuntimePose(poses, faceNames, eyeNames) {
  if (!SULKY_TUNING.sources.every(id => Object.hasOwn(poses, id) && poses[id] instanceof Map)) return null;
  if (!regions.flat().every(name => faceNames.has(name) && SULKY_TUNING.sources.every(id => poses[id].has(name)))
    || !SULKY_EYE_BONES.every(name => eyeNames.has(name))) return null;
  const result = new Map([...poses.neutral].map(([name, trs]) => [name, copy(trs)]));
  const { eyes, brows, mouth, lipOffsets } = SULKY_TUNING;
  for (const name of SULKY_EYE_BONES) result.set(name, blend(poses[eyes.from].get(name), poses[eyes.to].get(name), eyes.weight));
  for (const [name, offset] of Object.entries(SULKY_TUNING.upperLidY)) result.get(name).position.y += offset;
  // Exact spherical extrapolation for brows above 100%; keep the existing
  // interpolation of all other regions (and their tiny-angle rounding) intact.
  for (const name of SULKY_BROW_BONES) result.set(name, blendTRS(poses.neutral.get(name), poses[brows.source].get(name), brows[side(name)]));
  for (const name of SULKY_MOUTH_BONES) result.set(name, blend(poses[mouth.from].get(name), poses[mouth.to].get(name), mouth.weight));
  for (const [name, offset] of Object.entries(lipOffsets)) {
    const p = result.get(name).position;
    p.set(p.x + offset[0], p.y + offset[1], p.z + offset[2]);
  }
  for (const name of ['DownTeeth', 'UpTeeth']) result.get(name).position.z -= SULKY_TUNING.teethInset;
  return result;
}
