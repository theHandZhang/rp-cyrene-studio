import { blendTRS } from './face-pose-tuning.js';

const paired = (...stems) => stems.flatMap(stem => [`${stem}_L`, `${stem}_R`]);
const brows = ['brow_M', ...paired('brow_Inn', 'brow_Mid', 'brow_Out', 'eyebrow_Inn', 'eyebrow_Mid', 'eyebrow_Out')];
const upperLids = paired('eyeup_inn', 'eyeup_M', 'eyeup_out');
const lowerLids = paired('eyedn_inn', 'eyedn_M', 'eyedn_out');
const lipSeam = ['lipUpper_M', 'lipLower_M', ...paired('lipConner', 'lipUpper_00', 'lipLower_00', 'lipUpper_01', 'lipLower_01', 'mouthUpper_02')];
const overlayEyes = [...upperLids, ...lowerLids, ...paired('eyeEnd_01', 'eyeEnd', 'eye_All', 'eye', 'eyeconner_inn', 'eyeconner_out', 'orbit', 'socketUpper')];

/** Author-guided open-eyed composure, not an exported game pose. Metres in
 * joint_face / eye_All parent space. No gaze, teeth, jaw, cheek, or tear effect. */
export const HOLD_TEARS_TUNING = Object.freeze({
  kind: 'web-runtime-only', reference: 'reaction-v01/e01',
  modelSha256: '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c',
  referenceClips: Object.freeze({ neutral: 'face_neutral', aggrieved: 'face_aggrieved', surprise: 'face_surprise', trouble: 'face_trouble', wink: 'face_wink', blinkClosed: 'face_blink_closed' }),
  // Move the skin brow and visible brow strip together. Lift the inner ends,
  // not the entire brow; the outer ends stay soft instead of reading as alarm.
  brow: Object.freeze({ source: 'aggrieved', weight: .91, innerY: .00125, middleY: -.00325, outerY: -.0043, centerY: .0012 }),
  // Different lid targets: a little upper-lid clearance against an actively
  // raised lower rim. Never advance a Blink (or alter the eyeball direction).
  upperLid: Object.freeze({ source: 'surprise', weight: .62 }),
  lowerLid: Object.freeze({ source: 'trouble', weight: .94, innerY: .00025, middleY: .0008, outerY: .00045 }),
  // Keep the paired lip edges sealed: pull the corners in with the source TRS,
  // then form one short downturned arc rather than opening the jaw to cry.
  mouth: Object.freeze({ source: 'trouble', weight: .72, cornerY: -.0002, outerY: .0003, innerY: .00125, centerY: .00165,
    upperRollInZ: -.00028, lowerPressY: .00010 }),
});

export function boundFaceRig(root, faceNames, eyeNames) {
  const face = root.getObjectByName('joint_face');
  if (!face?.isBone || face.parent?.name !== 'joint_skin_GRP' || faceNames.size !== 72
    || eyeNames.size !== overlayEyes.length || !overlayEyes.every(n => eyeNames.has(n))) return null;
  // The verified adult skin has exactly 72 bone descendants including its
  // face root. An identically named prop, a partial eye mask, or an unskinned
  // lookalike is not a compatible face. No guessed nearest-name binding.
  const bound = new Set(), rig = new Map(), seen = new Set();
  let ambiguous = false;
  root.traverse(node => {
    if (node.isSkinnedMesh) for (const bone of node.skeleton?.bones ?? []) bound.add(bone);
    if (faceNames.has(node.name)) { if (seen.has(node.name)) ambiguous = true; seen.add(node.name); }
  });
  face.traverse(node => { if (node.isBone && bound.has(node)) rig.set(node.name, node); });
  return !ambiguous && rig.size === faceNames.size && [...faceNames].every(n => rig.has(n))
    && [...brows, ...lipSeam].every(n => rig.get(n)?.parent === face)
    && [...upperLids, ...lowerLids].every(n => rig.get(n)?.parent === rig.get(`eye_All_${n.at(-1)}`)) ? rig : null;
}

/** Called once per load. Track coverage comes from actually extracted local
 * tracks, NOT the filled-in Maps (missing components there inherit neutral).
 * An older/unverified asset keeps all its existing faces but not this one. */
export function createHoldTearsRuntimePose({ modelSha256, root, faceNames, eyeNames, poses, sourceTracks }) {
  const tuning = HOLD_TEARS_TUNING;
  if (modelSha256 !== tuning.modelSha256 || !boundFaceRig(root, faceNames, eyeNames)) return null;
  const required = [['neutral', faceNames], [tuning.brow.source, brows], [tuning.upperLid.source, upperLids],
    [tuning.lowerLid.source, lowerLids], [tuning.mouth.source, lipSeam], ['wink', overlayEyes], ['blinkClosed', overlayEyes]];
  for (const [id, names] of required) {
    const tracks = sourceTracks[id];
    if (!tracks || [...names].some(n => !['position', 'quaternion', 'scale'].every(p => tracks.has(`${n}.${p}`)))) return null;
  }
  const result = new Map([...poses.neutral].map(([n, t]) => [n, { position: t.position.clone(), quaternion: t.quaternion.clone(), scale: t.scale.clone() }]));
  function shape(names, { source, weight }) {
    for (const n of names) result.set(n, blendTRS(poses.neutral.get(n), poses[source].get(n), weight));
  }
  shape(brows, tuning.brow); shape(upperLids, tuning.upperLid); shape(lowerLids, tuning.lowerLid); shape(lipSeam, tuning.mouth);
  function shiftY(names, metres) { for (const n of names) result.get(n).position.y += metres; }
  shiftY(['brow_M'], tuning.brow.centerY);
  for (const [segment, delta] of [['Inn', tuning.brow.innerY], ['Mid', tuning.brow.middleY], ['Out', tuning.brow.outerY]]) {
    shiftY(paired(`brow_${segment}`, `eyebrow_${segment}`), delta);
  }
  shiftY(paired('eyedn_inn'), tuning.lowerLid.innerY);
  shiftY(paired('eyedn_M'), tuning.lowerLid.middleY);
  shiftY(paired('eyedn_out'), tuning.lowerLid.outerY);
  shiftY(paired('lipConner'), tuning.mouth.cornerY);
  shiftY(paired('lipUpper_01', 'lipLower_01'), tuning.mouth.outerY);
  shiftY(paired('lipUpper_00', 'lipLower_00'), tuning.mouth.innerY);
  shiftY(['lipUpper_M', 'lipLower_M'], tuning.mouth.centerY);
  // The central seal is pressure, not an open-mouth frown. Roll in the upper
  // vermilion a fraction of a millimetre and bring the lower edge up to meet it.
  for (const n of ['lipUpper_M', ...paired('lipUpper_00')]) result.get(n).position.z += tuning.mouth.upperRollInZ;
  shiftY(['lipLower_M', ...paired('lipLower_00')], tuning.mouth.lowerPressY);
  return result;
}
