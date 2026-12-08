import { Quaternion, Vector3 } from 'three';
import { verifiedMotions } from './companion-postures.js';
import { EAR_ATTITUDES } from './expression-selection.js';
import { createHeldPoseBlend } from './held-pose-blend.js';

// The two chains extend outward and backward in bind space. Mirroring the
// roll axis lifts both tips; the smaller pitch also brings them forward.
// Keep the lift close to the native silhouette. A droop bends progressively
// along the chain; the distal joints inherit the arc without a sharp tip kink.
const radians = degrees => degrees * Math.PI / 180;
const upTurns = [15, 7, 4, 2].map(radians);
const downTurns = [18, 18, 16, 12].map(radians);
const rest = { leftUp: 0, rightUp: 0, leftDown: 0, rightDown: 0 };
const poses = {
  ear_up: { ...rest, leftUp: 1, rightUp: 1 },
  ear_down: { ...rest, leftDown: 1, rightDown: 1 },
  ear_asymmetric: { ...rest, leftUp: .9, rightDown: 1 },
};

function bindEars(root, manifest, postures) {
  if (manifest.id !== 'mem' || !verifiedMotions(manifest) || !postures.length) return [];
  const nodes = new Map(), bound = new Set();
  root.traverse(node => {
    const name = node.userData.name ?? node.name;
    if (name === '頭' || /^[左右]耳[1-7]$/u.test(name)) nodes.set(name, nodes.has(name) ? null : node);
    if (node.isSkinnedMesh) for (const bone of node.skeleton?.bones ?? []) bound.add(bone);
  });
  const head = nodes.get('頭');
  if (!head?.isBone || !bound.has(head)) return [];
  const tracks = postures.map(({ clip }) => new Set(clip.tracks.map(track => track.name)));
  const rows = [];
  for (const [side, prefix, sign] of [['left', '左', 1], ['right', '右', -1]]) {
    const axis = new Vector3(.38, 0, sign).normalize();
    let parent = head;
    for (let i = 0; i < 7; i++) {
      const bone = nodes.get(prefix + '耳' + (i + 1));
      if (!bone?.isBone || bone.parent !== parent || !bound.has(bone)
        || !tracks.every(set => set.has(bone.uuid + '.quaternion'))) return [];
      if (i < downTurns.length) rows.push({ bone, axis, upKey: side + 'Up', downKey: side + 'Down',
        up: upTurns[i], down: downTurns[i], native: bone.quaternion.clone() });
      parent = bone;
    }
  }
  return rows;
}

export function createMemEarAttitude(root, manifest, postures) {
  const rows = bindEars(root, manifest, postures);
  if (!rows.length) return null;
  const blend = createHeldPoseBlend(rest, .28), offset = new Quaternion();
  let applied = false;
  function restore() {
    if (!applied) return;
    for (const { bone, native } of rows) bone.quaternion.copy(native);
    applied = false;
  }
  return {
    options: EAR_ATTITUDES,
    select(id) { blend.set(id === null ? rest : poses[id]); },
    get transitioning() { return blend.transitioning; },
    restore,
    resetForCapture() { restore(); blend.reset(); },
    update(step) {
      blend.update(step);
      const weights = blend.value;
      if (!weights.leftUp && !weights.rightUp && !weights.leftDown && !weights.rightDown) return;
      for (const { bone, native, axis, upKey, downKey, up, down } of rows) {
        native.copy(bone.quaternion);
        const angle = weights[upKey] * up - weights[downKey] * down;
        bone.quaternion.multiply(offset.setFromAxisAngle(axis, angle)).normalize();
      }
      applied = true;
    },
  };
}
