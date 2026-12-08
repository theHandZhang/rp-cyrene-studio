import { Euler, Quaternion, Vector3 } from 'three';
import { ATTENTION_RIGS } from './attention-controller.js';
import { CYRENE_TECHNIQUE_HEADPIECES_SHA256 } from '../resources/runtime-assets.js';

// Cumulative fractions along each path. Zero-weight links still participate in
// hierarchy validation. A branch starts at its parent's existing fraction.
const profiles = {
  back: { roll: .96, high: .92, down: .94, up: .94, yaw: .84 },
  side: { roll: .48, high: .33, down: .54, up: .35, yaw: 0 },
  ribbon: { roll: .50, high: 1, down: .40, up: .52, yaw: .35 },
  longSide: { roll: .62, high: .38, down: .65, up: .40, yaw: 0 },
  shortBack: { roll: .40, high: .55, down: .30, up: .48, yaw: .22 },
  veil: { roll: .55, high: .94, down: .48, up: .55, yaw: .55 },
};

function layout(id) {
  const rows = [];
  function chain(parent, prefix, steps, profile, side, format = i => '_0' + i + '_JNT') {
    for (const [i, fraction] of steps.entries()) {
      const name = prefix + format(i);
      rows.push({ name, parent, fraction, profile: profiles[profile], side });
      parent = name;
    }
    return parent;
  }
  const number = i => String(i + 1);
  if (id === 'cyrene') {
    for (const [suffix, side] of [['L', 1], ['R', -1]]) {
      // 01 is already at the shoulder. Bend here so the long spans below
      // it move, instead of spending most of the rotation on the curled tips.
      chain('Head_M', 'HairB' + suffix, [.16, .68, .90, .97, 1], 'back', side);
      chain('Head_M', 'Hair' + suffix, side > 0 ? [.08, .28, .59, 1] : [.12, .46, 1], 'side', side);
    }
    chain('Head_M', 'HairBM', [.20, .78, null, .92, .98, 1], 'back', 0);
    for (const branch of ['a', 'b']) {
      chain('HairBM_02_JNT', 'HairBM_02_' + branch, [.92], 'back', 0, () => '_JNT');
    }
    chain('Head_M', 'HeadRibbon', [.12, .46, 1], 'ribbon', 0);
  } else if (id === 'mini-cyrene') {
    for (const [prefix, side] of [['左', 1], ['右', -1]]) {
      chain('頭', prefix + '側髪', side > 0 ? [.08, .28, .59, 1] : [.12, .46, 1], 'side', side, number);
      chain('頭', prefix + '後髪1-', [.24, 1], 'shortBack', side, number);
      chain('頭', prefix + '後髪2-', [.24, 1], 'shortBack', side, number);
    }
    chain('頭', '中後髪1-', [.24, 1], 'shortBack', 0, number);
    chain('頭', '左側長髮', [.10, null, .31, null, .62, null, 1], 'longSide', 1, number);
    chain('頭', '右側長髪', [.14, null, .47, null, 1], 'longSide', -1, number);
  } else if (id === 'veil') {
    for (const [prefix, side] of [['EffectRibbonBL', 1], ['EffectRibbonBR', -1]]) {
      const fork = chain('HeadpiecesRoot', prefix, [.04, .11, .21], 'veil', side);
      for (const branch of ['_a', '_b']) chain(fork, prefix + branch, [.33, .47, .63, .81, 1], 'veil', side);
    }
  }
  return rows;
}

function bind(root, id, modelSha256) {
  const veil = id === 'veil';
  const rig = ATTENTION_RIGS[id];
  const sha = veil ? CYRENE_TECHNIQUE_HEADPIECES_SHA256 : rig?.sha256;
  const specs = layout(id);
  if (!specs.length || !root?.traverse || !sha || modelSha256 !== sha) throw new Error('发骨源模型身份不匹配');
  const start = veil ? 'HeadpiecesRoot' : rig.head;
  const names = new Set([start, ...specs.map(row => row.name)]);
  if (id === 'mini-cyrene') names.add('上半身2');
  const bones = new Map();
  root.traverse(node => {
    if (!names.has(node.name)) return;
    if (!node.isBone || bones.has(node.name)) throw new Error('发骨重名或类型错误 ' + node.name);
    bones.set(node.name, node);
  });
  const anchor = bones.get(start);
  if (!anchor || (veil ? root.name !== 'HeadpiecesAnchor' || anchor.parent !== root : anchor.parent?.name !== rig.parent))
    throw new Error('发骨挂点错误 ' + start);
  const chest = bones.get('上半身2');
  if (id === 'mini-cyrene' && (!chest || anchor.parent.parent !== chest)) throw new Error('发骨颈肩参考链错误');
  const links = new Map();
  const rows = [];
  for (const spec of specs) {
    const bone = bones.get(spec.name);
    if (!bone || bone.parent !== bones.get(spec.parent)) throw new Error('发骨父链错误 ' + spec.name);
    const previous = links.get(spec.parent);
    if (spec.fraction === null) {
      links.set(spec.name, previous);
      continue;
    }
    const row = {
      ...spec, bone, previous, depth: previous ? previous.depth + 1 : 0,
      residual: new Quaternion(), baseline: new Quaternion(), written: false,
    };
    links.set(spec.name, row);
    rows.push(row);
  }
  return { rows, anchor, chest };
}

// Directional clearance measured on the skinned meshes, in the same frame as
// the head delta. Front locks pass in front of the collar (+Z), back locks
// behind the shoulder (-Z). A corrective bend can unwind below contact height.
const rearBend = [1, .68, .24, 0, 0];
const frontBend = [0, 1.92, 1.3, .5];
const outwardBend = [.3, 1, .5, .5];
const longSideBend = [.87, 1.3, .5, .5];
const outerLocks = new Set(['左後髪1-1', '左後髪1-2', '右後髪1-1', '右後髪1-2']);
function residualAngles(out, id, row, { x, y, z }, collar) {
  const { fraction, profile, side, depth } = row;
  // Both rigs place anatomical left on +X. Positive roll raises that side.
  const high = Math.max(0, side * z), low = Math.max(0, -side * z);
  const front = Math.max(0, -side * y), rear = Math.max(0, side * y);
  const up = Math.max(0, -x), down = Math.max(0, x);
  let roll = z - z * profile.roll * (high > 0 ? profile.high : 1) * fraction;
  let pitch = x - x * (x > 0 ? profile.down : profile.up) * fraction;
  const yaw = y - y * profile.yaw * fraction;
  if (profile === profiles.back) {
    // At shoulder height BL/BR have only ~35 mm between joint and clothing.
    // BM is another ~45 mm behind them. Keep its broad fan together.
    const clearance = side === 0 ? .20 * (Math.abs(y) + up) : .22 * low + .40 * high + .72 * up + .85 * front;
    pitch += clearance * rearBend[depth];
  } else if (id === 'cyrene' && profile === profiles.side) {
    // Keep the root by the ear. The longer left lock must also clear the
    // flower at the neck, so turn it outward just below the cheek.
    const clearance = Math.min(.205, .72 * low + .59 * down + .41 * rear);
    pitch -= depth === 0 ? Math.min(.012, clearance * .27) : clearance * frontBend[depth];
    roll += side * ((side > 0 ? 1.06 : .32) * low + .54 * front) * outwardBend[depth];
  } else if (profile === profiles.longSide) {
    pitch -= (.58 * low + .50 * down + .45 * rear) * longSideBend[depth];
  } else if (profile === profiles.shortBack) {
    // The outer tips end beside the shoulders. The inner three must pass
    // behind the raised back collar, particularly with hands behind the back.
    if (outerLocks.has(row.name)) {
      pitch -= collar * (1.38 * low + 1.1 * up + .85 * rear) * (depth ? 1 : .32);
      if (depth) roll -= side * collar * (.50 * low + .22 * rear);
    } else {
      const clearance = .23 * Math.abs(z) + .35 * up + .25 * (side ? front : Math.abs(y) * .6);
      const extra = collar * (.26 + .40 * up + .50 * front + .18 * low - .42 * down);
      pitch += depth ? Math.min(.48, clearance * 1.35 + extra * 1.12) : clearance * .66 + extra * .95;
      roll -= side * .74 * front * collar * (depth ? 1 : .5);
    }
  }
  return out.set(pitch, yaw, roll);
}

/** A steady-state overlay. All angles come from attention, never from the
 * animated head's absolute inclination. Restore before native sampling.
 */
export function createHairAttitudeFollow({ root, id, modelSha256 } = {}) {
  let rows = [], anchor, chest, reason = null;
  try {
    ({ rows, anchor, chest } = bind(root, id, modelSha256));
  } catch (error) {
    reason = error.message;
  }
  const angles = new Vector3(), basis = new Quaternion(), parent = new Quaternion();
  const euler = new Euler(0, 0, 0, 'YXZ'), head = new Quaternion(), before = new Quaternion();
  const local = new Quaternion(), inverse = new Quaternion();
  const origin = new Vector3(), torso = new Vector3();
  function collarWeight() {
    if (!chest) return 0;
    // Normalized torso depth in the native head frame is +.10 to +.15
    // in talk_low/idle and -.144 in back_hands. Scale only the incremental
    // bend, fading it with attention even if the native collar is very close.
    anchor.getWorldPosition(origin);
    chest.getWorldPosition(torso).sub(origin).normalize().applyQuaternion(inverse.copy(basis).invert());
    const proximity = Math.max(0, Math.min(1, (.04 - torso.z) / .18));
    const { x, y, z } = angles;
    const strength = Math.max(Math.abs(z) / 7, Math.abs(y) / 10, x / 8, -x / 6) * 180 / Math.PI;
    return proximity * Math.min(1, strength);
  }
  let applied = false, disposed = false;
  function restore() {
    if (!applied) return;
    for (const row of rows) {
      if (row.written) row.bone.quaternion.copy(row.baseline);
      row.written = false;
    }
    applied = false;
  }
  function update(attention) {
    restore();
    if (disposed || reason || !attention.readHeadDelta(angles, basis)) return;
    head.setFromEuler(euler.set(angles.x, angles.y, angles.z));
    const collar = collarWeight();
    for (const row of rows) {
      const { bone, residual, previous } = row;
      before.copy(previous?.residual ?? head);
      residual.setFromEuler(residualAngles(euler, id, row, angles, collar));
      if (residual.equals(before)) continue;
      // Residual YXZ rotations telescope along a chain, even on mixed axes.
      // Conjugate their difference into the *already corrected* parent frame.
      bone.parent.getWorldQuaternion(parent);
      local.copy(parent).invert().multiply(basis);
      inverse.copy(local).invert();
      local.multiply(residual).multiply(before.invert()).multiply(inverse);
      row.baseline.copy(bone.quaternion);
      bone.quaternion.premultiply(local).normalize();
      row.written = applied = true;
    }
  }
  return {
    get available() { return !disposed && !reason; },
    restore, update,
    getState() {
      return {
        available: !disposed && !reason, reason: disposed ? '已释放' : reason,
        boneNames: rows.map(row => row.name),
        boneSample: Object.fromEntries(rows.map(({ name, bone }) => [name, {
          position: bone.position.toArray(), quaternion: bone.quaternion.toArray(), scale: bone.scale.toArray(),
        }])),
      };
    },
    dispose() { restore(); disposed = true; },
  };
}
