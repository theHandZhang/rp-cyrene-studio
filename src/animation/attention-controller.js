import { Euler, Quaternion, Vector3 } from 'three';
import { createHeldPoseBlend } from './held-pose-blend.js';

// Exact identities and parent links, not guessed bone names on arbitrary imports.
export const ATTENTION_RIGS = Object.freeze({
  cyrene: Object.freeze({
    sha256: '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c',
    cameraLimitsDeg: Object.freeze({ yaw: 14, up: 12, down: 18 }),
    head: 'Head_M',
    parent: 'Neck_M',
    eyes: ['eye_L', 'eye_R'],
    eyeParents: ['eye_All_L', 'eye_All_R'],
  }),
  'mini-cyrene': Object.freeze({
    sha256: '68af9fcb059bb26f06080de15765eb1a2a6812b6c62d74daab03f50819547fb1',
    cameraLimitsDeg: Object.freeze({ yaw: 13, up: 10, down: 16 }),
    head: '頭',
    parent: '首',
    eyes: ['左目', '右目'],
    eyeParents: ['頭', '頭'],
  }),
  mem: Object.freeze({
    sha256: '65506b23f2463456084f0fc1ef802f90cd3b9fe09f499345ab7377984916f012',
    cameraLimitsDeg: Object.freeze({ yaw: 12, up: 9, down: 14 }),
    head: '頭',
    parent: '首',
    eyes: ['左目', '右目'],
    eyeParents: ['頭', '頭'],
  }),
});
export const GAZE_MODES = Object.freeze(['off', 'camera', 'left', 'right', 'up', 'down']);
export const HEAD_ATTITUDE_AXES = Object.freeze(['roll', 'pitch', 'yaw']);
export const HEAD_ATTITUDE_OPTIONS = Object.freeze(
  [
    { id: 'off', label: '自然正位', axis: null, degrees: [0, 0, 0] },
    { id: 'tilt_left', label: '向左歪头', axis: 'roll', degrees: [0, 0, 7] },
    { id: 'tilt_right', label: '向右歪头', axis: 'roll', degrees: [0, 0, -7] },
    { id: 'chin_down', label: '微微低头', axis: 'pitch', degrees: [8, 0, 0] },
    { id: 'chin_up', label: '微抬下巴', axis: 'pitch', degrees: [-6, 0, 0] },
    { id: 'turn_left', label: '向左偏头', axis: 'yaw', degrees: [0, -10, 0] },
    { id: 'turn_right', label: '向右偏头', axis: 'yaw', degrees: [0, 10, 0] },
  ].map((row) => Object.freeze({ ...row, degrees: Object.freeze(row.degrees) })),
);
export const HEAD_ATTITUDE_MODES = Object.freeze(HEAD_ATTITUDE_OPTIONS.map((row) => row.id));
export const HEAD_ATTITUDE_BLEND_SECONDS = 0.25;
const HEAD_ATTITUDE_MAP = Object.freeze(
  Object.fromEntries(HEAD_ATTITUDE_OPTIONS.map((row) => [row.id, row])),
);
const CONTACT_POSTURES = new Set(['pray', 'think', 'worry', 'cover_mouth', 'cup_ear', 'cheek_rest', 'shush']);
const COMPANION_HEAD_POSTURES = new Map([
  ['mini-cyrene', new Set(['idle', 'back_hands', 'talk_low'])],
  ['mem', new Set(['idle', 'akimbo', 'lean_in', 'happy_lean', 'recoil'])],
]);
for (const rig of Object.values(ATTENTION_RIGS)) {
  Object.freeze(rig.eyes);
  Object.freeze(rig.eyeParents);
}
const RAD = Math.PI / 180;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
function headError(code, message, repair = 'off') {
  return Object.assign(new Error(message), {
    code,
    details: { option: '--head', allowedValues: [...HEAD_ATTITUDE_MODES], suggestion: `--head ${repair}` },
  });
}

export function resolveHeadAttitude(value) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_-]*(?:,[a-z][a-z0-9_-]*)*$/u.test(value))
    throw headError('INVALID_ARGS', 'head must be off or comma-separated head attitude IDs without spaces.');
  const tokens = value.split(',');
  const axes = { roll: null, pitch: null, yaw: null };
  let hasOff = false;
  for (const id of tokens) {
    if (!Object.hasOwn(HEAD_ATTITUDE_MAP, id))
      throw headError('INVALID_ARGS', `head must use values from: ${HEAD_ATTITUDE_MODES.join(', ')}`);
    if (id === 'off') {
      if (hasOff || tokens.length > 1)
        throw headError('INCOMPATIBLE_OPTIONS', 'head attitude off cannot be combined with other values.');
      hasOff = true;
      continue;
    }
    const option = HEAD_ATTITUDE_MAP[id];
    if (axes[option.axis])
      throw headError(
        'INCOMPATIBLE_OPTIONS',
        `Cannot combine same-axis head attitudes ${axes[option.axis]} and ${id}.`,
        Object.values(axes).filter(Boolean).join(','),
      );
    axes[option.axis] = id;
  }
  const ids = HEAD_ATTITUDE_AXES.map((axis) => axes[axis]).filter(Boolean);
  const target = [0, 0, 0];
  for (const id of ids) {
    const [x, y, z] = HEAD_ATTITUDE_MAP[id].degrees;
    target[0] += x * RAD;
    target[1] += y * RAD;
    target[2] += z * RAD;
  }
  return Object.freeze({
    value: ids.length ? ids.join(',') : 'off',
    ids: Object.freeze(ids),
    axes: Object.freeze(axes),
    target: Object.freeze(target),
  });
}

export function toggleHeadAttitude(current, id) {
  if (typeof id !== 'string' || !Object.hasOwn(HEAD_ATTITUDE_MAP, id))
    throw headError('INVALID_ARGS', `Unknown head attitude: ${String(id)}`);
  if (id === 'off') return 'off';
  const resolved = resolveHeadAttitude(current ?? 'off');
  const option = HEAD_ATTITUDE_MAP[id];
  const nextAxes = { ...resolved.axes };
  nextAxes[option.axis] = nextAxes[option.axis] === id ? null : id;
  const ids = HEAD_ATTITUDE_AXES.map((axis) => nextAxes[axis]).filter(Boolean);
  return ids.length ? ids.join(',') : 'off';
}

const OFF_ATTITUDE = resolveHeadAttitude('off');
const REST_ATTITUDE = Object.freeze({ x: 0, y: 0, z: 0 });

function headBlockReason(id, state) {
  if (id !== 'cyrene') {
    if (state.actionTransitioning === true) return '身体姿态过渡中，请稍后再调整头部。';
    // The live animator reports action, while the capture catalog provides posture.
    const posture = state.action ?? state.posture ?? 'idle';
    return COMPANION_HEAD_POSTURES.get(id)?.has(posture) ? null : '当前姿态不支持头部姿态，切回待机后可用。';
  }
  const poses = [
    state.posture,
    state.activePosture,
    ...(state.bodyTransitioning ? [state.previousPosture] : []),
  ];
  return state.postureFaceLocked || poses.some((p) => CONTACT_POSTURES.has(p))
    ? '当前动作涉及手脸接触、祈愿或身体动作过渡，头部姿态暂不可用。'
    : null;
}

export function attentionPolicy(id, state = {}) {
  const reason = headBlockReason(id, state);
  const closed =
    id === 'cyrene'
      ? Math.max(
          state.blinkWeight ?? 0,
          state.winkWeight ?? 0,
          state.poseWeights?.pray_closed ?? 0,
          (state.poseWeights?.closed_smile ?? 0) + (state.poseWeights?.calm_closed ?? 0),
        )
      : Math.max(
          state.blinkWeight ?? 0,
          ['closed', 'closed_smile', 'wink'].includes(state.expression) ? 1 : 0,
        );
  const eyeWeights = id !== 'cyrene' ? state.eyeOpenness : undefined;
  return {
    headAllowed: reason === null,
    reason,
    eyeWeight: eyeWeights
      ? Math.max(eyeWeights.left, eyeWeights.right)
      : state.postureFaceLocked
        ? 0
        : 1 - clamp(closed, 0, 1),
    ...(eyeWeights ? { eyeWeights } : {}),
  };
}

/** Static head attitude and gaze overlay. restore() MUST run before native body/face
 * sampling (including its transition snapshot). Only three local quaternions
 * change. Bind-space calibration handles the adult's mirrored eye axes; never
 * aim the whole eyelid group or use the currently animated pose as a bind pose.
 */
export function createAttentionController({ root, id, modelSha256 } = {}) {
  const rig = typeof id === 'string' && Object.hasOwn(ATTENTION_RIGS, id) ? ATTENTION_RIGS[id] : null;
  const names = rig ? [rig.head, ...rig.eyes] : [];
  const matches = names.map(() => []),
    inverses = new Map();
  root?.traverse((node) => {
    const i = names.indexOf(node.name);
    if (i >= 0) matches[i].push(node);
    if (node.isSkinnedMesh)
      node.skeleton.bones.forEach((bone, index) => {
        if (names.includes(bone.name) && !inverses.has(bone))
          inverses.set(bone, node.skeleton.boneInverses[index]);
      });
  });
  let reason =
    !rig || rig.sha256 !== modelSha256
      ? '模型身份未验证，视线和头部叠加停用。'
      : matches.some(
            (rows, i) =>
              rows.length !== 1 ||
              !rows[0].isBone ||
              !inverses.has(rows[0]) ||
              rows[0].parent?.name !== (i === 0 ? rig.parent : rig.eyeParents[i - 1]),
          )
        ? '头部或眼球骨骼/逆绑定矩阵不匹配。'
        : null;
  const rows = reason ? [] : matches.map(([bone]) => ({ bone, baseline: bone.quaternion.clone() }));
  const bindHead = new Quaternion(),
    nativeFrame = new Quaternion(),
    frame = new Quaternion(),
    parent = new Quaternion(),
    rotation = new Quaternion();
  const scratch = new Vector3(),
    eyeDirection = new Vector3(),
    position = new Vector3();
  const inverseFrame = new Quaternion(),
    inverseParent = new Quaternion(),
    euler = new Euler(0, 0, 0, 'YXZ');
  if (!reason) {
    const matrix = inverses.get(rows[0].bone);
    if (!matrix.elements.every(Number.isFinite) || Math.abs(matrix.determinant()) < 1e-12)
      reason = '无效头部逆绑定矩阵。';
    else matrix.clone().invert().decompose(position, bindHead, scratch);
  }
  const bindInverse = bindHead.clone().invert();
  let disposed = false,
    applied = false,
    mode = 'off',
    yaw = 0,
    pitch = 0;
  let headGate = 1;
  let attitude = OFF_ATTITUDE;
  const attitudeBlend = createHeldPoseBlend(REST_ATTITUDE, HEAD_ATTITUDE_BLEND_SECONDS);
  let policy = attentionPolicy(id),
    offsets = [0, 0, 0];
  function restore() {
    if (!applied) return;
    for (const row of rows) row.bone.quaternion.copy(row.baseline);
    applied = false;
  }
  function apply(row, x, y, z) {
    if (x === 0 && y === 0 && z === 0) return;
    row.bone.parent.getWorldQuaternion(parent);
    rotation.setFromEuler(euler.set(x, y, z, 'YXZ'));
    rotation.premultiply(frame).multiply(inverseFrame.copy(frame).invert());
    rotation.premultiply(inverseParent.copy(parent).invert()).multiply(parent);
    row.bone.quaternion.premultiply(rotation).normalize();
    row.bone.updateWorldMatrix(false, true);
  }
  return {
    get available() {
      return !reason && !disposed;
    },
    restore,
    // Copy only the applied overlay. Gaze uses the post-rotation frame below.
    readHeadDelta(angles, basis) {
      if (!applied || (offsets[0] === 0 && offsets[1] === 0 && offsets[2] === 0)) return false;
      angles.fromArray(offsets);
      basis.copy(nativeFrame);
      return true;
    },
    setPolicy(value) {
      policy = { ...value };
    },
    setGaze(value) {
      if (disposed || reason || !GAZE_MODES.includes(value)) return false;
      mode = value;
      return true;
    },
    setHeadAttitude(value) {
      if (disposed || reason) return false;
      let next;
      try {
        next = resolveHeadAttitude(value);
      } catch {
        return false;
      }
      if (next.value !== 'off' && !policy.headAllowed) return false;
      attitude = next;
      if (next.value === 'off' && headGate === 0) {
        attitudeBlend.reset();
        return true;
      }
      const [x, y, z] = next.target;
      attitudeBlend.set({ x, y, z });
      return true;
    },
    reset() {
      if (disposed || reason) return false;
      restore();
      mode = 'off';
      yaw = pitch = 0;
      attitude = OFF_ATTITUDE;
      attitudeBlend.reset();
      offsets = [0, 0, 0];
      headGate = policy.headAllowed ? 1 : 0;
      return true;
    },
    update(dt, camera, nextPolicy = policy) {
      if (disposed || reason) return;
      restore();
      policy = { ...nextPolicy };
      const step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
      if (step > 0) {
        attitudeBlend.update(step);
        const target = policy.headAllowed ? 1 : 0;
        headGate += clamp(target - headGate, -step / 0.2, step / 0.2);
      }
      const { x, y, z } = attitudeBlend.value;
      offsets = [x * headGate, y * headGate, z * headGate];
      if (
        mode === 'off' &&
        yaw === 0 &&
        pitch === 0 &&
        attitude.value === 'off' &&
        !attitudeBlend.transitioning &&
        offsets.every((v) => v === 0)
      )
        return;
      // Snapshot ALL three native quaternions before modifying their hierarchy.
      for (const row of rows) row.baseline.copy(row.bone.quaternion);
      const head = rows[0].bone;
      head.updateWorldMatrix(true, false);
      head.getWorldQuaternion(frame).multiply(bindInverse).normalize();
      nativeFrame.copy(frame);
      apply(rows[0], ...offsets);
      head.getWorldQuaternion(frame).multiply(bindInverse).normalize();
      if (step > 0) {
        let targetYaw = mode === 'left' ? -8 * RAD : mode === 'right' ? 8 * RAD : 0;
        let targetPitch = mode === 'down' ? 5 * RAD : mode === 'up' ? -5 * RAD : 0;
        if (mode === 'camera' && camera) {
          if (camera.isOrthographicCamera) camera.getWorldDirection(eyeDirection).negate();
          else {
            camera.getWorldPosition(eyeDirection);
            head.getWorldPosition(position);
            eyeDirection.sub(position);
          }
          eyeDirection.normalize().applyQuaternion(inverseFrame.copy(frame).invert());
          // Never turn the eyes backwards when the camera orbits behind the head.
          if (eyeDirection.z > 0.15) {
            // Low cameras need more downward travel. The upper lid hides the iris sooner when looking up.
            const limits = rig.cameraLimitsDeg;
            targetYaw = clamp(
              Math.atan2(eyeDirection.x, eyeDirection.z),
              -limits.yaw * RAD,
              limits.yaw * RAD,
            );
            targetPitch = clamp(
              -Math.atan2(eyeDirection.y, Math.hypot(eyeDirection.x, eyeDirection.z)),
              -limits.up * RAD,
              limits.down * RAD,
            );
          }
        }
        const blend = 1 - Math.exp(-step / 0.12);
        yaw += (targetYaw - yaw) * blend;
        pitch += (targetPitch - pitch) * blend;
        if (Math.abs(yaw) < 1e-7 && targetYaw === 0) yaw = 0;
        if (Math.abs(pitch) < 1e-7 && targetPitch === 0) pitch = 0;
      }
      const { left, right } = policy.eyeWeights ?? { left: policy.eyeWeight, right: policy.eyeWeight };
      apply(rows[1], pitch * left, yaw * left, 0);
      apply(rows[2], pitch * right, yaw * right, 0);
      applied = offsets.some((v) => v !== 0) || ((left > 0 || right > 0) && (yaw !== 0 || pitch !== 0));
    },
    getBoneSample() {
      return Object.fromEntries(
        rows.map(({ bone }) => [
          bone.name,
          {
            position: bone.position.toArray(),
            quaternion: bone.quaternion.toArray(),
            scale: bone.scale.toArray(),
          },
        ]),
      );
    },
    getState() {
      const gateTarget = policy.headAllowed ? 1 : 0;
      const gateTransitioning =
        (attitude.value !== 'off' || attitudeBlend.transitioning) && Math.abs(headGate - gateTarget) > 1e-5;
      const headAttitudeTransitioning =
        (attitudeBlend.transitioning && (policy.headAllowed || headGate > 1e-5)) || gateTransitioning;
      const headAttitudeSuppressed = attitude.value !== 'off' && !policy.headAllowed;
      const effectiveHeadAttitude = headAttitudeTransitioning
        ? null
        : attitude.value === 'off' || !policy.headAllowed
          ? 'off'
          : attitude.value;
      return {
        available: !reason && !disposed,
        reason: disposed ? '已释放' : reason,
        gaze: mode,
        gazeYaw: yaw,
        gazePitch: pitch,
        eyeWeight: policy.eyeWeight,
        ...(policy.eyeWeights ? { eyeWeights: { ...policy.eyeWeights } } : {}),
        headAllowed: policy.headAllowed,
        blockedReason: policy.reason,
        headAttitude: attitude.value,
        headAttitudeAxes: { ...attitude.axes },
        effectiveHeadAttitude,
        headAttitudeTransitioning,
        headAttitudeSuppressed,
        headOffsets: [...offsets],
        boneNames: [...names],
        kind: 'authored-web-attention-v1',
      };
    },
    dispose() {
      restore();
      disposed = true;
      attitude = OFF_ATTITUDE;
      attitudeBlend.reset();
      offsets = [0, 0, 0];
    },
  };
}
