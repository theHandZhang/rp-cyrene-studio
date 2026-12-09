import { CYRENE_FACE_REGION_OPTIONS } from './expression-selection.js';
import { blendTowardPose, blendTRS } from './face-pose-tuning.js';
import { createHeldPoseBlend } from './held-pose-blend.js';
import { HOLD_TEARS_TUNING } from './hold-tears-expression.js';
import { SULKY_BROW_BONES, SULKY_CHEEK_BONES, SULKY_MOUTH_BONES } from './sulky-expression.js';

const MODEL = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
const LIBRARY = '32bfa5be682b02f01cb1c6f828e160e45080698709372670cf008644c2cc86b9';
const tongue = ['tongue_01', 'tongue_02', 'tongue_03', 'tongue_04'];
export const MOUTH_BONES = Object.freeze([...SULKY_MOUTH_BONES, ...tongue]);
const regions = { brow: SULKY_BROW_BONES, mouth: MOUTH_BONES };
const opensMouth = id => ['mouth_o', 'mouth_open', 'mouth_grin', 'mouth_clenched'].includes(id);
// Targets are authored once in parent-local space. The retired whole-face
// open_smile clip supplies only the lips, teeth, jaw and tongue for speech.
const recipes = {
  brow_soft: ['gentle', .85], brow_worried: ['aggrieved', HOLD_TEARS_TUNING.brow.weight], brow_furrowed: ['angry', .85],
  brow_raised: ['surprise', .85], brow_cocked: ['doubt', 1], brow_knitted: ['neutral', 1],
  mouth_smile: ['happy', 1], mouth_open: ['open_smile', .78], mouth_o: ['surprise', 1],
  mouth_tight: ['serious', 1], mouth_pout: ['pout', .86], mouth_frown: ['trouble', .95],
  mouth_grin: ['open_smile', .94], mouth_smirk: ['serious', .38], mouth_clenched: ['angry', 1],
};
const sources = new Set(['neutral', ...Object.values(recipes).map(([id]) => id)]);
export const verifiedFaceLibrary = (model, library) => model === MODEL && library === LIBRARY;
export const regionSourceClip = (id, name) => sources.has(id) && name === 'face_' + id;

// Move the skin and visible brow strip together in joint_face space. The
// centre follows the inner ends but stays on the symmetry plane.
function knitBrow(name, { position, quaternion }) {
  const middle = name.includes('_Mid_'), outer = name.includes('_Out_');
  position.y -= middle ? .0116 : outer ? .0103 : .0088;
  position.z -= middle ? .0018 : outer ? .00185 : .0016;
  if (name === 'brow_M') return;
  const degrees = middle ? 3 : outer ? -8 : -18;
  const halfAngle = (name.endsWith('_L') ? 1 : -1) * degrees * Math.PI / 360;
  quaternion.premultiply(quaternion.clone().set(0, 0, Math.sin(halfAngle), Math.cos(halfAngle)));
}

// Start from the angry lip seam. Keep the centre sealed, opening two
// narrow wedges towards the corners. Lower teeth stay behind the lower lip.
function clenchMouth(name, position) {
  const side = name.endsWith('_L') ? 1 : -1;
  const edge = name.startsWith('lipUpper') ? 1 : -1;
  if (name === 'UpTeeth') {
    position.y -= .0011;
    position.z -= .00015;
  } else if (name === 'DownTeeth') {
    position.y -= .00325;
    position.z -= .00075;
  } else if (name.startsWith('lipConner')) {
    position.x += side * .0024;
    position.y -= .00115;
    position.z -= .0004;
  } else if (name.startsWith('lip')) {
    if (name.includes('_01_')) {
      position.x += side * .002016;
      position.y += .00045 + edge * .001175;
      position.z -= .00025;
    } else if (name.includes('_00_')) {
      position.x += side * .001056;
      position.y += .0005 + edge * .0002;
    } else position.y -= .00014;
  }
}

function regionRig(root, faceNames, eyeNames) {
  const nodes = new Map(), bound = new Set();
  root.traverse(node => {
    if (node.isSkinnedMesh) for (const bone of node.skeleton?.bones ?? []) bound.add(bone);
    if (faceNames.has(node.name)) nodes.set(node.name, nodes.has(node.name) ? null : node);
  });
  const face = nodes.get('joint_face');
  if (!face?.isBone || face.parent?.name !== 'joint_skin_GRP' || !bound.has(face)) return new Map();
  const rig = new Map();
  for (const name of [...regions.brow, ...regions.mouth, ...SULKY_CHEEK_BONES]) {
    const bone = nodes.get(name), segment = tongue.indexOf(name);
    const parent = segment > 0 ? rig.get(tongue[segment - 1]) : face;
    if (bone?.isBone && bound.has(bone) && parent && bone.parent === parent && !eyeNames.has(name)) rig.set(name, bone);
  }
  return rig;
}

export function createFaceRegions({ root, modelSha256, librarySha256, faceNames, eyeNames, poses, sourceTracks }) {
  const rig = verifiedFaceLibrary(modelSha256, librarySha256) ? regionRig(root, faceNames, eyeNames) : new Map();
  const complete = (id, names) => names.every(name => rig.has(name) && poses[id]?.has(name)
    && ['position', 'quaternion', 'scale'].every(p => sourceTracks[id]?.has(name + '.' + p)));
  const options = [], targets = new Map();
  for (const option of CYRENE_FACE_REGION_OPTIONS) {
    const { id, layer } = option, [source, strength] = recipes[id], names = regions[layer];
    if (!complete('neutral', names) || !complete(source, names)) continue;
    if (id === 'mouth_grin' && !complete('happy', names)) continue;
    if (opensMouth(id) && poses.pout &&
      (!complete('pout', SULKY_CHEEK_BONES) || !complete('neutral', SULKY_CHEEK_BONES))) continue;
    options.push(option);
    targets.set(id, names.map(name => {
      const from = id === 'mouth_grin' ? poses.happy : poses.neutral;
      const target = blendTRS(from.get(name), poses[source].get(name), strength);
      if (id === 'brow_knitted') knitBrow(name, target);
      if (id === 'mouth_clenched') clenchMouth(name, target.position);
      if (id === 'mouth_grin') {
        // Open the smile laterally as well as vertically. Move both edges at
        // the corners; the lower dental arch and tongue follow the extra drop.
        const corner = name.startsWith('lipConner') ? 1 : name.startsWith('lip') && name.includes('_01_') ? .77
          : name.startsWith('lip') && name.includes('_00_') ? .34 : 0;
        target.position.x += (name.endsWith('_L') ? 1 : -1) * corner * .0021;
        target.position.y += corner * .00155;
        if (name.startsWith('lipLower')) target.position.y -= (1 - corner) * .0016;
        if (['DownTeeth', 'mouthLower_M', 'tongue_01'].includes(name)) target.position.y -= .0012;
        // Keep the far lower canine behind the bottom lip in a three-quarter view.
        if (name === 'DownTeeth') { target.position.y -= .0025; target.position.z -= .001; }
      }
      if (id === 'mouth_smirk') {
        // Same displacement on the upper and lower edge keeps the seam sealed.
        const lift = name === 'lipConner_L' ? 1 : ['lipUpper_01_L', 'lipLower_01_L'].includes(name) ? .84
          : ['lipUpper_00_L', 'lipLower_00_L'].includes(name) ? .37 : 0;
        target.position.x += lift * .0017;
        target.position.y += lift * .003;
        if (name === 'UpTeeth' || name === 'DownTeeth') target.position.z -= .0015;
      }
      if (id === 'brow_worried') {
        const brow = HOLD_TEARS_TUNING.brow;
        target.position.y += name.includes('_Inn_') ? brow.innerY : name.includes('_Mid_') ? brow.middleY
          : name.includes('_Out_') ? brow.outerY : brow.centerY;
      }
      if (id === 'mouth_o') {
        // Narrow the corners and round the central aperture without moving the
        // face root. Lower teeth and tongue follow the lower lip into the cavity.
        if (name.startsWith('lip') || name.startsWith('mouthUpper')) target.position.x *= .54;
        const curve = name.endsWith('_M') ? 1 : name.includes('_00_') ? .75 : .22;
        if (name.startsWith('lipUpper')) target.position.y += .0015 * curve;
        if (name.startsWith('lipLower')) target.position.y -= .0035 * curve;
        if (['DownTeeth', 'mouthLower_M', 'tongue_01'].includes(name)) target.position.y -= .0014;
        if (name === 'DownTeeth') target.position.z -= .005;
        if (name === 'UpTeeth') target.position.z -= .004;
      }
      return [rig.get(name), target];
    }));
  }
  function layerBlend(layer) {
    const ids = options.filter(row => row.layer === layer).map(row => row.id);
    const neutral = (targets.get(ids[0]) ?? []).map(([bone]) => [bone, poses.neutral.get(bone.name)]);
    const blend = createHeldPoseBlend({ base: 1, neutral: 0, open: 0, ...Object.fromEntries(ids.map(id => [id, 0])) }, .20);
    return {
      blend,
      select(id, strength) {
        // A subtle override still owns the region. Its remaining share comes
        // from neutral, including when the underlying base has a stronger mouth.
        blend.set({ base: Number(!id), neutral: id ? 1 - strength : 0, open: Number(opensMouth(id)),
          ...Object.fromEntries(ids.map(key => [key, key === id ? strength : 0])) });
      },
      apply() {
        const weights = blend.value;
        if (weights.base === 1) return;
        // Accumulate normalized shares so a direct retarget blends through
        // the displayed mixture, including a simultaneous change of base.
        let sum = weights.base;
        if (weights.neutral) {
          sum += weights.neutral;
          for (const [bone, target] of neutral) blendTowardPose(bone, target, weights.neutral / sum);
        }
        for (const id of ids) {
          if (!weights[id]) continue;
          sum += weights[id];
          const fraction = weights[id] / sum;
          for (const [bone, target] of targets.get(id)) blendTowardPose(bone, target, fraction);
        }
      },
    };
  }
  const mouth = layerBlend('mouth'), brow = layerBlend('brow');
  return {
    options,
    resetForCapture() { mouth.blend.reset(); brow.blend.reset(); },
    select(next, strength = 1) { mouth.select(next.mouth, strength); brow.select(next.brow, strength); },
    update(dt) { mouth.blend.update(dt); brow.blend.update(dt); },
    apply() { mouth.apply(); brow.apply(); },
    get transitioning() { return mouth.blend.transitioning || brow.blend.transitioning; },
    get baseMouthWeight() { return mouth.blend.value.base; },
    get openMouthWeight() { return mouth.blend.value.open; },
  };
}
