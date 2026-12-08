import { blendTRS } from './face-pose-tuning.js';
import { MOUTH_BONES, verifiedFaceLibrary } from './face-regions.js';
import { boundFaceRig } from './hold-tears-expression.js';
import { SULKY_BROW_BONES, SULKY_CHEEK_BONES, SULKY_EYE_BONES } from './sulky-expression.js';

const upper = SULKY_EYE_BONES.filter(n => n.startsWith('eyeup_'));
const lower = SULKY_EYE_BONES.filter(n => n.startsWith('eyedn_'));
const regions = { brows: SULKY_BROW_BONES, upper, lower, mouth: MOUTH_BONES };
// Only lids move around the eyeballs. Eye rotation, blinking and held winks
// remain under the normal gaze / gesture controllers.
const recipes = {
  stunned: { brows: ['surprise', .55], upper: ['surprise', .48], lower: ['surprise', .32], mouth: ['surprise', .55] },
  tender: { brows: ['gentle', .64], upper: ['closed_smile', .44, 'gentle'], lower: ['happy', .93], mouth: ['happy', .92] },
  bite_lip: { brows: ['aggrieved', .80], upper: ['trouble', .56], lower: ['trouble', .55], mouth: ['trouble', .52] },
};
export const MICRO_EXPRESSION_IDS = Object.freeze(Object.keys(recipes));

// The base binder checks skin membership, uniqueness, bounds and the eye mask.
// Also verify every parent, including the ends of the eye and tongue chains.
function matchesHierarchy(rig) {
  if (!rig) return false;
  const face = rig.get('joint_face');
  for (const name of [...SULKY_BROW_BONES, ...SULKY_CHEEK_BONES, ...SULKY_EYE_BONES,
    ...MOUTH_BONES, 'nosemid_M', 'nosetip_M']) {
    const side = name.at(-1);
    const parent = /^(eye_[LR]$|eyeconner_|eyeup_|eyedn_)/u.test(name) ? rig.get('eye_All_' + side)
      : name.startsWith('eyeEnd_01_') ? rig.get('eyeEnd_' + side)
        : name.startsWith('eyeEnd_') ? rig.get('eye_' + side)
          : /^tongue_0[234]$/u.test(name) ? rig.get('tongue_0' + (Number(side) - 1)) : face;
    if (!parent || rig.get(name)?.parent !== parent) return false;
  }
  return true;
}

export function createMicroExpressions({ root, modelSha256, librarySha256, faceNames, eyeNames, poses, sourceTracks }) {
  const complete = (id, names = faceNames) => sourceTracks[id] && [...names].every(name =>
    ['position', 'quaternion', 'scale'].every(key => sourceTracks[id].has(name + '.' + key)));
  if (!verifiedFaceLibrary(modelSha256, librarySha256) || !matchesHierarchy(boundFaceRig(root, faceNames, eyeNames))
    || !complete('neutral') || !complete('wink', eyeNames) || !complete('blinkClosed', eyeNames)) return {};
  const result = {};
  for (const [id, recipe] of Object.entries(recipes)) {
    // Refuse aliases and partial clips. The filled-in pose Maps alone cannot
    // distinguish a missing TRS channel from a legitimate neutral value.
    if (!Object.values(recipe).every(([to, , from = 'neutral']) => complete(to) && complete(from))) continue;
    const pose = new Map(poses.neutral);
    for (const [region, [to, weight, from = 'neutral']] of Object.entries(recipe)) {
      for (const name of regions[region]) pose.set(name, blendTRS(poses[from].get(name), poses[to].get(name), weight));
    }
    const point = name => pose.get(name).position;
    for (const side of ['L', 'R']) {
      for (const stem of ['brow_Inn_', 'eyebrow_Inn_']) {
        const inner = point(stem + side);
        if (id === 'stunned') inner.y += .00065;
        if (id === 'tender') inner.y += .0008;
        if (id === 'bite_lip') {
          inner.x += side === 'L' ? -.001 : .001;
          inner.y -= .0008;
        }
      }
      if (id === 'tender') {
        point('lipConner_' + side).y += .00095;
        for (const edge of ['lipUpper_', 'lipLower_']) point(edge + '01_' + side).y += .00065;
      }
      if (id === 'bite_lip') {
        // A slight off-centre pinch gives the pressed line a break in its arc.
        point('lipLower_00_' + side).z -= side === 'L' ? .00165 : .0009;
        point('lipLower_00_' + side).y += side === 'L' ? .0018 : -.0004;
        point('lipUpper_00_' + side).y += side === 'L' ? .00185 : .0005;
      }
    }
    if (id === 'stunned') {
      for (const name of MOUTH_BONES) if (name.startsWith('lip')) point(name).x *= .84;
    }
    if (id === 'bite_lip') {
      // Roll the centre of the lower lip behind the upper edge, leaving the
      // lower teeth set back. All offsets are in joint_face local metres.
      point('lipLower_M').z -= .00225;
      point('lipLower_M').y += .0014;
      point('lipUpper_M').y += .00155;
      point('DownTeeth').z -= .002;
      point('UpTeeth').z -= .0004;
    }
    result[id] = pose;
  }
  return result;
}
