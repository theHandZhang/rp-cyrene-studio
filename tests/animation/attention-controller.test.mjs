import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Group, Skeleton, SkinnedMesh, BufferGeometry, MeshBasicMaterial, Quaternion, Vector3, OrthographicCamera, PerspectiveCamera } from 'three';
import {
  ATTENTION_RIGS,
  GAZE_MODES,
  HEAD_ATTITUDE_MODES,
  HEAD_ATTITUDE_OPTIONS,
  HEAD_ATTITUDE_BLEND_SECONDS,
  createAttentionController,
  attentionPolicy,
  resolveHeadAttitude,
  toggleHeadAttitude,
} from '../../src/animation/attention-controller.js';
import { PostureController } from '../../src/animation/posture-controller.js';

function fixture(id = 'cyrene', customize = () => {}) {
  const rig = ATTENTION_RIGS[id], root = new Group(), parent = new Bone(), head = new Bone();
  parent.name = rig.parent; head.name = rig.head; root.add(parent); parent.add(head);
  const eyes = rig.eyes.map((name, i) => {
    const p = rig.eyeParents[i] === rig.head ? head : new Bone();
    if (p !== head) { p.name = rig.eyeParents[i]; head.add(p); if (i === 1) p.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI); }
    const eye = new Bone(); eye.name = name; p.add(eye); return eye;
  });
  const sibling = new Bone(); sibling.name = 'unrelated'; parent.add(sibling);
  const bones = []; root.traverse(n => { if (n.isBone) bones.push(n); }); root.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones); skeleton.calculateInverses();
  const mesh = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial()); root.add(mesh); mesh.bind(skeleton);
  customize({ root, head, eyes, bones, skeleton });
  const controller = createAttentionController({ root, id, modelSha256: rig.sha256 });
  const camera = new OrthographicCamera(-1, 1, 1, -1); camera.position.set(0, 0, 2); camera.lookAt(0, 0, 0);
  return { controller, root, head, eyes, sibling, camera, bones,
    snapshot: () => bones.map(b => [...b.position.toArray(), ...b.quaternion.toArray(), ...b.scale.toArray()]),
    dispose() { controller.dispose(); skeleton.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); } };
}
test('gaze exposes both vertical directions and keeps off as the default', () => {
  assert.deepEqual(GAZE_MODES, ['off', 'camera', 'left', 'right', 'up', 'down']);
});
for (const id of Object.keys(ATTENTION_RIGS)) {
  test(`${id}: upward gaze respects the pitch limit, eyelids and the underlying head attitude`, () => {
    const f = fixture(id);
    assert.equal(f.controller.setHeadAttitude('chin_down'), true);
    for (let i = 0; i < 10; i++) f.controller.update(.05, f.camera);
    const head = f.head.quaternion.toArray();
    const eyes = f.eyes.map(eye => eye.quaternion.toArray());
    assert.equal(f.controller.setGaze('up'), true);
    for (let i = 0; i < 40; i++) f.controller.update(.05, f.camera);
    const s = f.controller.getState();
    assert.equal(s.effectiveHeadAttitude, 'chin_down');
    assert.equal(s.gazeYaw, 0);
    assert.ok(Math.abs(s.gazePitch + 5 * Math.PI / 180) < 1e-7);
    assert.deepEqual(f.head.quaternion.toArray(), head);
    for (const [i, eye] of f.eyes.entries()) assert.notDeepEqual(eye.quaternion.toArray(), eyes[i]);
    f.controller.update(0, f.camera, attentionPolicy(id, { blinkWeight: 1 }));
    assert.deepEqual(f.eyes.map(eye => eye.quaternion.toArray()), eyes);
    assert.equal(f.controller.getState().gaze, 'up');
    f.dispose();
  });
  test(`${id}: disabled by default, exact native no-op, reset/disposal are idempotent`, () => {
    const f = fixture(id); const original = f.snapshot();
    assert.equal(f.controller.available, true);
    for (let i = 0; i < 100; i++) { f.controller.restore(); f.controller.update(.016, f.camera); }
    assert.deepEqual(f.snapshot(), original);
    f.controller.reset(); f.dispose(); f.controller.dispose(); assert.deepEqual(f.snapshot(), original);
    assert.equal(f.controller.setGaze('camera'), false);
  });
  test(`${id}: gaze is bounded, zero-time redraws do not accumulate and restore returns exact native rotations`, () => {
    const f = fixture(id); const original = f.snapshot(); f.controller.setGaze('right');
    for (let i = 0; i < 100; i++) { f.controller.restore(); f.controller.update(.02, f.camera); }
    const posed = f.snapshot(); assert.notDeepEqual(posed, original);
    for (let i = 0; i < 100; i++) { f.controller.restore(); f.controller.update(0, f.camera); }
    assert.deepEqual(f.snapshot(), posed);
    const s = f.controller.getState(); assert.ok(s.gazeYaw > 7.9 * Math.PI / 180 && s.gazeYaw <= 10 * Math.PI / 180);
    f.controller.restore(); assert.deepEqual(f.snapshot(), original); f.dispose();
  });
}
test('binding fails closed for wrong model, ambiguous head, wrong parent and invalid inverse bind', () => {
  const f = fixture(); assert.equal(createAttentionController({ root: f.root, id: 'cyrene', modelSha256: 'wrong' }).available, false); f.dispose();
  for (const customize of [({ root }) => { const b = new Bone(); b.name = 'Head_M'; root.add(b); },
    ({ eyes }) => { eyes[0].parent.name = 'wrong'; }, ({ skeleton, head }) => { skeleton.boneInverses[skeleton.bones.indexOf(head)].elements.fill(0); }]) {
    const broken = fixture('cyrene', customize); assert.equal(broken.controller.available, false); broken.dispose();
  }
});
test('both eyes rotate in the same world direction despite mirrored local eye-parent axes', () => {
  const f = fixture(); const before = f.eyes.map(b => b.getWorldQuaternion(new Quaternion()));
  f.controller.setGaze('right'); f.controller.update(.1, f.camera);
  const deltas = f.eyes.map((b, i) => b.getWorldQuaternion(new Quaternion()).multiply(before[i].clone().invert()));
  assert.ok(deltas[0].angleTo(deltas[1]) < 1e-7); f.dispose();
});
for (const id of ['mini-cyrene', 'mem']) for (const gaze of ['right', 'up']) {
  test(`${id}: only the open eye bone follows ${gaze} during a held Wink`, () => {
    const f = fixture(id);
    assert.deepEqual(f.eyes.map(eye => eye.name), ['左目', '右目']);
    const native = f.eyes.map(eye => eye.quaternion.toArray());
    f.controller.setGaze(gaze);
    for (const [closed, eyeOpenness] of [{ left: 0, right: 1 }, { left: 1, right: 0 }].entries()) {
      const policy = attentionPolicy(id, { eyeOpenness });
      for (let i = 0; i < 10; i++) f.controller.update(.03, f.camera, policy);
      assert.deepEqual(f.controller.getState().eyeWeights, eyeOpenness);
      assert.deepEqual(f.eyes[closed].quaternion.toArray(), native[closed]);
      assert.notDeepEqual(f.eyes[1 - closed].quaternion.toArray(), native[1 - closed]);
    }
    f.dispose();
  });
}
test('attention exposes only persistent head and gaze controls', () => {
  const f = fixture();
  const state = f.controller.getState();
  for (const key of ['gesture', 'glanceActive', 'glanceTime']) assert.equal(Object.hasOwn(state, key), false);
  for (const key of ['triggerHeadGesture', 'glanceAway']) assert.equal(Object.hasOwn(f.controller, key), false);
  f.dispose();
});
test('followers read a copy of the pre-overlay frame and only the gated head delta', () => {
  const f = fixture(), angles = new Vector3(), basis = new Quaternion();
  const read = () => f.controller.readHeadDelta(angles, basis);
  assert.deepEqual(f.controller.getState().boneNames, ['Head_M', 'eye_L', 'eye_R']);
  f.head.rotation.set(.14, -.12, .22);
  const native = f.head.quaternion.clone();
  f.controller.setGaze('right');
  f.controller.update(.1);
  assert.equal(read(), false);
  f.controller.setHeadAttitude('tilt_left,chin_down');
  f.controller.update(.1);
  assert.equal(read(), true);
  assert.ok(basis.angleTo(native) < 1e-7);
  assert.deepEqual(angles.toArray(), f.controller.getState().headOffsets);
  assert.ok(angles.x > 0 && angles.x < 8 * Math.PI / 180);
  angles.setScalar(0); basis.identity();
  assert.equal(read(), true);
  assert.ok(basis.angleTo(native) < 1e-7 && angles.x > 0);
  const blocked = attentionPolicy('cyrene', { posture: 'think' });
  f.controller.update(.1, undefined, blocked);
  assert.equal(read(), true);
  assert.deepEqual(angles.toArray(), f.controller.getState().headOffsets);
  f.controller.update(.1, undefined, blocked);
  assert.equal(read(), false);
  f.controller.restore();
  assert.deepEqual(f.head.quaternion.toArray(), native.toArray());
  f.dispose();
});
test('both eyes meet a low camera after the head tilts, lifts and turns', () => {
  const f = fixture();
  const forward = f.eyes.map(eye => new Vector3(0, 0, 1).applyQuaternion(eye.getWorldQuaternion(new Quaternion()).invert()));
  f.controller.setHeadAttitude('tilt_right,chin_up,turn_right');
  f.controller.setGaze('camera');
  for (const camera of [f.camera, new PerspectiveCamera()]) {
    const target = new Vector3(0, -Math.tan(10 * Math.PI / 180), 1).normalize();
    if (camera.isOrthographicCamera) camera.lookAt(camera.position.clone().sub(target));
    else camera.position.copy(target).multiplyScalar(3);
    for (let i = 0; i < 40; i++) f.controller.update(.1, camera);
    for (const [i, eye] of f.eyes.entries()) {
      const direction = forward[i].clone().applyQuaternion(eye.getWorldQuaternion(new Quaternion()));
      assert.ok(direction.angleTo(target) < 1e-6);
    }
  }
  f.dispose();
});

for (const [id, horizontal, up, down] of [['cyrene', 14, 12, 18], ['mini-cyrene', 13, 10, 16], ['mem', 12, 9, 14]]) {
  test(`${id}: camera tracking limits both axes in head space and leaves the head alone`, () => {
    const f = fixture(id);
    f.controller.setGaze('camera');
    for (const sign of [-1, 1]) {
      f.camera.position.set(sign, sign, 1);
      f.camera.lookAt(0, 0, 0);
      for (let i = 0; i < 40; i++) f.controller.update(.1, f.camera);
      const { gazeYaw, gazePitch } = f.controller.getState();
      assert.ok(Math.abs(gazeYaw * 180 / Math.PI - sign * horizontal) < 1e-6);
      assert.ok(Math.abs(gazePitch * 180 / Math.PI - (sign > 0 ? -up : down)) < 1e-6);
      assert.deepEqual(f.head.quaternion.toArray(), [0, 0, 0, 1]);
    }
    f.dispose();
  });
}

test('camera tracking does not aim backward; closed eyes retain native pose', () => {
  const f = fixture(); f.controller.setGaze('camera'); f.camera.position.set(1, 1, 1); f.camera.lookAt(0, 0, 0);
  for (let i = 0; i < 30; i++) f.controller.update(.1, f.camera);
  f.controller.restore(); const native = f.eyes.map(b => b.quaternion.toArray());
  f.controller.update(0, f.camera, { headAllowed: true, reason: null, eyeWeight: 0 });
  assert.deepEqual(f.eyes.map(b => b.quaternion.toArray()), native);
  f.camera.position.set(0, 0, -2); f.camera.lookAt(0, 0, 0);
  for (let i = 0; i < 40; i++) f.controller.update(.1, f.camera);
  assert.equal(f.controller.getState().gazeYaw, 0);
  assert.equal(f.controller.getState().gazePitch, 0); f.dispose();
});
test('hand/face contact, requested prayer, release and outgoing action transitions constrain head without rewriting gaze', () => {
  for (const posture of ['pray', 'think', 'worry', 'cover_mouth', 'cup_ear']) assert.equal(attentionPolicy('cyrene', { posture }).headAllowed, false);
  for (const bodyStage of ['once', 'hold']) assert.equal(attentionPolicy('cyrene', { posture: 'talk', activePosture: 'talk', bodyStage }).headAllowed, true);
  assert.equal(attentionPolicy('cyrene', { posture: 'idle', activePosture: 'pray' }).headAllowed, false);
  assert.equal(attentionPolicy('cyrene', { postureFaceLocked: true }).eyeWeight, 0);
  assert.equal(attentionPolicy('cyrene', { previousPosture: 'think', bodyTransitioning: true }).headAllowed, false);
  assert.equal(attentionPolicy('mini-cyrene', { action: 'talk' }).headAllowed, false);
  assert.equal(attentionPolicy('mem', { actionTransitioning: true }).headAllowed, false);
  const f = fixture(); f.controller.setHeadAttitude('chin_down'); f.controller.update(.1, f.camera);
  const blocked = attentionPolicy('cyrene', { posture: 'pray', postureFaceLocked: true });
  for (let i = 0; i < 3; i++) f.controller.update(.1, f.camera, blocked);
  assert.deepEqual(f.controller.getState().headOffsets, [0, 0, 0]);
  assert.equal(f.controller.setHeadAttitude('chin_down'), false); assert.equal(f.controller.setGaze('camera'), true); f.dispose();
});

for (const [id, allowed, blocked] of [
  ['mini-cyrene', ['idle', 'back_hands', 'talk_low'], ['talk', 'akimbo', 'unknown']],
  ['mem', ['idle', 'akimbo', 'lean_in', 'happy_lean', 'recoil'], ['happy', 'observe', 'back_hands', 'unknown']],
]) {
  test(`${id}: live actions and capture postures share a closed head allowlist`, () => {
    for (const posture of [...allowed, ...blocked]) {
      const live = attentionPolicy(id, { action: posture });
      assert.deepEqual(live, attentionPolicy(id, { posture }));
      assert.equal(live.headAllowed, allowed.includes(posture), posture);
      if (!live.headAllowed) assert.match(live.reason, /待机/);
      const blend = attentionPolicy(id, { action: posture, actionTransitioning: true });
      assert.equal(blend.headAllowed, false);
      assert.match(blend.reason, /过渡/);
    }
    assert.equal(attentionPolicy(id, { action: blocked[0], posture: 'idle' }).headAllowed, false);
    assert.equal(attentionPolicy('unknown', { action: 'idle' }).headAllowed, false);
  });
  test(`${id}: a held three-axis pose fades during a blend and resumes only on a compatible action`, () => {
    const f = fixture(id), value = 'tilt_right,chin_down,turn_left';
    f.controller.setPolicy(attentionPolicy(id, { action: allowed[1] }));
    assert.equal(f.controller.setHeadAttitude(value), true);
    assert.equal(f.controller.setGaze('up'), true);
    const advance = state => {
      for (let i = 0; i < 4; i++) f.controller.update(.1, f.camera, attentionPolicy(id, state));
      return f.controller.getState();
    };
    const initial = advance({ action: allowed[1] });
    assert.equal(initial.effectiveHeadAttitude, value);
    assert.ok(initial.headOffsets.every(offset => offset !== 0));
    for (const state of [{ action: allowed[2], actionTransitioning: true }, { action: blocked[0] }]) {
      const suppressed = advance(state);
      assert.equal(suppressed.headAttitudeSuppressed, true);
      assert.equal(suppressed.effectiveHeadAttitude, 'off');
      assert.equal(suppressed.gaze, 'up');
      assert.equal(f.controller.setHeadAttitude('chin_up'), false);
    }
    const resumed = advance({ action: allowed[2] });
    assert.equal(resumed.effectiveHeadAttitude, value);
    assert.deepEqual(resumed.headOffsets, initial.headOffsets);
    assert.equal(f.controller.setHeadAttitude('off'), true);
    advance({ action: allowed[2], actionTransitioning: true });
    assert.equal(f.controller.setHeadAttitude('chin_down'), false);
    advance({ action: allowed[2] });
    assert.equal(f.controller.setHeadAttitude('chin_down'), true);
    f.dispose();
  });
}
test('daily hand gestures leave all three head axes and open-eye gaze available through enter, hold and exit', () => {
  const f = fixture('cyrene');
  for (const posture of ['wave', 'shy_hands', 'reach_out', 'heart_chest', 'hug_self', 'skirt_lift']) {
    for (const bodyStage of ['enter', 'hold', 'exit']) {
      const policy = attentionPolicy('cyrene', {
        posture: bodyStage === 'exit' ? 'idle' : posture, activePosture: posture,
        previousPosture: 'idle', bodyStage, bodyTransitioning: bodyStage !== 'hold',
      });
      assert.equal(policy.headAllowed, true);
      assert.equal(policy.eyeWeight, 1);
      f.controller.setPolicy(policy);
      assert.equal(f.controller.setHeadAttitude('tilt_left,chin_down,turn_right'), true);
      assert.equal(f.controller.setGaze('left'), true);
      for (let i = 0; i < 10; i++) f.controller.update(.05, f.camera, policy);
      const state = f.controller.getState();
      assert.equal(state.effectiveHeadAttitude, 'tilt_left,chin_down,turn_right');
      assert.equal(state.gaze, 'left');
    }
  }
  f.dispose();
});

for (const posture of ['cheek_rest', 'shush']) test(`${posture} locks head and preserves gaze through enter, hold, exit and outgoing blend`, () => {
  const f = fixture();
  f.camera.position.set(1, 0, 2); f.camera.lookAt(0, 0, 0);
  const body = new PostureController({ postures: { [posture]: { enterDuration: 1, holdDuration: 2, exitDuration: 1 } } });
  const reason = attentionPolicy('cyrene', { posture: 'cup_ear' }).reason;
  assert.equal(body.request(posture), true);
  for (const [stage, dt, gaze] of [['enter', .25, 'left'], ['hold', 1, 'camera'], ['exit', .25, 'left'], ['idle', .75, 'camera']]) {
    if (stage === 'exit') body.request('idle');
    const state = body.update(dt);
    assert.equal(state.bodyStage, stage);
    const policy = attentionPolicy('cyrene', state);
    assert.equal(policy.headAllowed, false);
    assert.equal(policy.reason, reason);
    assert.equal(policy.eyeWeight, 1);
    f.controller.setPolicy(policy);
    for (const id of HEAD_ATTITUDE_MODES.filter(id => id !== 'off')) assert.equal(f.controller.setHeadAttitude(id), false);
    assert.equal(f.controller.setGaze(gaze), true);
    for (let i = 0; i < 10; i++) f.controller.update(.05, f.camera, policy);
    const attention = f.controller.getState();
    assert.equal(attention.headAllowed, false);
    assert.deepEqual(attention.headOffsets, [0, 0, 0]);
    assert.equal(attention.gaze, gaze);
    assert.ok(gaze === 'left' ? attention.gazeYaw < 0 : attention.gazeYaw > 0);
    assert.ok(f.eyes.every(eye => eye.quaternion.angleTo(new Quaternion()) > .01));
  }
  f.controller.setPolicy(attentionPolicy('cyrene', body.update(.2)));
  assert.equal(f.controller.getState().headAllowed, true);
  assert.equal(f.controller.setHeadAttitude('chin_down'), true);
  f.dispose();
});
test('invalid ids and nonfinite time never mutate or produce NaN', () => {
  const f = fixture(); const before = f.controller.getState();
  for (const value of [null, {}, 'toString', 'constructor', NaN]) {
    assert.equal(f.controller.setGaze(value), false);
    assert.equal(f.controller.setHeadAttitude(value), false);
  }
  for (const t of [NaN, Infinity, -1]) f.controller.update(t, f.camera);
  assert.deepEqual(f.controller.getState(), before); f.dispose();
});

test('head attitude parser canonicalizes orthogonal combinations and rejects conflicts or unknown IDs', () => {
  assert.equal(HEAD_ATTITUDE_MODES.length, 7);
  assert.equal(HEAD_ATTITUDE_OPTIONS.length, 7);
  assert.equal(resolveHeadAttitude('off').value, 'off');
  assert.deepEqual(resolveHeadAttitude('off').target, [0, 0, 0]);
  const combo = resolveHeadAttitude('turn_right,chin_down,tilt_left');
  assert.equal(combo.value, 'tilt_left,chin_down,turn_right');
  assert.deepEqual(combo.axes, { roll: 'tilt_left', pitch: 'chin_down', yaw: 'turn_right' });
  assert.ok(combo.target[0] > 0 && combo.target[1] > 0 && combo.target[2] > 0);
  assert.equal(toggleHeadAttitude('off', 'tilt_left'), 'tilt_left');
  assert.equal(toggleHeadAttitude('tilt_left', 'chin_down'), 'tilt_left,chin_down');
  assert.equal(toggleHeadAttitude('tilt_left,chin_down', 'tilt_right'), 'tilt_right,chin_down');
  assert.equal(toggleHeadAttitude('tilt_right,chin_down', 'tilt_right'), 'chin_down');
  assert.equal(toggleHeadAttitude('chin_down', 'chin_down'), 'off');
  assert.equal(toggleHeadAttitude('tilt_left,turn_right', 'off'), 'off');
  for (const bad of ['', ' ', null, 123, 'unknown', 'toString', 'tilt_left, chin_down']) {
    assert.throws(() => resolveHeadAttitude(bad), error => error.code === 'INVALID_ARGS', String(bad));
  }
  for (const conflict of ['tilt_left,tilt_right', 'chin_down,chin_up', 'turn_left,turn_right', 'tilt_left,tilt_left', 'off,tilt_left', 'off,off']) {
    assert.throws(() => resolveHeadAttitude(conflict), error => error.code === 'INCOMPATIBLE_OPTIONS', conflict);
  }
});

test('head errors expose the actual axis vocabulary and a valid replacement', () => {
  for (const [input, repair] of [
    ['unknown', 'off'], ['off,tilt_left', 'off'], ['turn_left,tilt_right,turn_right', 'tilt_right,turn_left'],
  ]) {
    assert.throws(() => resolveHeadAttitude(input), error => {
      assert.deepEqual(error.details.allowedValues, HEAD_ATTITUDE_MODES);
      assert.equal(error.details.option, '--head');
      assert.equal(error.details.suggestion, '--head ' + repair);
      assert.equal(resolveHeadAttitude(repair).value, repair);
      return true;
    });
  }
});

for (const id of Object.keys(ATTENTION_RIGS)) {
  test(`${id}: static head attitude blends smoothly, respects signs/bounds, freezes on dt=0 and restores exact native pose`, () => {
    const f = fixture(id); const original = f.snapshot();
    assert.equal(f.controller.getState().headAttitude, 'off');
    assert.equal(f.controller.getState().effectiveHeadAttitude, 'off');
    assert.equal(f.controller.setHeadAttitude('chin_down,tilt_left'), true);
    assert.equal(f.controller.getState().headAttitude, 'tilt_left,chin_down');
    assert.equal(f.controller.getState().headAttitudeTransitioning, true);
    assert.equal(f.controller.getState().effectiveHeadAttitude, null);
    // Paused (dt=0) keeps native pose frozen until animation time advances.
    for (let i = 0; i < 10; i++) { f.controller.restore(); f.controller.update(0, f.camera); }
    assert.deepEqual(f.snapshot(), original);
    for (let i = 0; i < 10; i++) { f.controller.restore(); f.controller.update(HEAD_ATTITUDE_BLEND_SECONDS / 5, f.camera); }
    const settled = f.controller.getState();
    assert.equal(settled.headAttitudeTransitioning, false);
    assert.equal(settled.effectiveHeadAttitude, 'tilt_left,chin_down');
    assert.ok(Math.abs(settled.headOffsets[0] - 8 * Math.PI / 180) < 1e-9);
    assert.equal(settled.headOffsets[1], 0);
    assert.ok(Math.abs(settled.headOffsets[2] - 7 * Math.PI / 180) < 1e-9);
    const posed = f.snapshot();
    assert.notDeepEqual(posed, original);
    for (let i = 0; i < 50; i++) { f.controller.restore(); f.controller.update(0, f.camera); }
    assert.deepEqual(f.snapshot(), posed);
    assert.deepEqual(f.sibling.quaternion.toArray(), [0, 0, 0, 1]);
    // Reset returns immediately to native no-op.
    assert.equal(f.controller.reset(), true);
    assert.equal(f.controller.getState().headAttitude, 'off');
    assert.equal(f.controller.getState().effectiveHeadAttitude, 'off');
    assert.deepEqual(f.snapshot(), original);
    f.dispose();
    assert.equal(f.controller.setHeadAttitude('tilt_left'), false);
  });
}

test('head attitude pairs with camera gaze and opposing fixed gaze (chin_down + camera, turn_right + left)', () => {
  const f = fixture('cyrene');
  assert.equal(f.controller.setHeadAttitude('chin_down'), true);
  assert.equal(f.controller.setGaze('camera'), true);
  for (let i = 0; i < 30; i++) f.controller.update(.05, f.camera);
  let s = f.controller.getState();
  assert.ok(s.headOffsets[0] > 7.9 * Math.PI / 180, 'chin_down pitches head down (+X)');
  assert.ok(s.gazePitch < -5.5 * Math.PI / 180, 'camera gaze looks upward (-X) to meet camera');

  assert.equal(f.controller.setHeadAttitude('turn_right'), true);
  assert.equal(f.controller.setGaze('left'), true);
  for (let i = 0; i < 30; i++) f.controller.update(.05, f.camera);
  s = f.controller.getState();
  assert.ok(s.headOffsets[1] > 9.9 * Math.PI / 180, 'turn_right turns head to screen right (+Y)');
  assert.ok(s.gazeYaw < -7.9 * Math.PI / 180, 'gaze left looks to screen left (-Y)');
  f.dispose();
});

test('head attitude respects the contact posture gate and can be cleared while suppressed', () => {
  const f = fixture('cyrene');
  assert.equal(f.controller.setHeadAttitude('tilt_left'), true);
  for (let i = 0; i < 10; i++) f.controller.update(.05, f.camera);
  assert.equal(f.controller.getState().effectiveHeadAttitude, 'tilt_left');

  // Entering contact posture smoothly gates attitude to zero and reports suppression honestly.
  const blocked = attentionPolicy('cyrene', { posture: 'think' });
  assert.equal(blocked.headAllowed, false);
  for (let i = 0; i < 6; i++) f.controller.update(.05, f.camera, blocked);
  let s = f.controller.getState();
  assert.equal(s.headAttitude, 'tilt_left');
  assert.equal(s.headAttitudeSuppressed, true);
  assert.equal(s.headAttitudeTransitioning, false);
  assert.equal(s.effectiveHeadAttitude, 'off');
  assert.deepEqual(s.headOffsets, [0, 0, 0]);
  // Non-off edits rejected while blocked, but clearing to off succeeds immediately when gated to zero.
  assert.equal(f.controller.setHeadAttitude('turn_right'), false);
  assert.equal(f.controller.getState().headAttitude, 'tilt_left');

  // Leaving contact posture smoothly restores remembered head attitude.
  const free = attentionPolicy('cyrene', { posture: 'idle' });
  f.controller.update(.05, f.camera, free);
  assert.equal(f.controller.getState().headAttitudeTransitioning, true);
  assert.equal(f.controller.getState().effectiveHeadAttitude, null);
  for (let i = 0; i < 8; i++) f.controller.update(.05, f.camera, free);
  assert.equal(f.controller.getState().effectiveHeadAttitude, 'tilt_left');

  // Clearing while gated at zero clears immediately with no hidden transition.
  for (let i = 0; i < 6; i++) f.controller.update(.05, f.camera, blocked);
  assert.equal(f.controller.setHeadAttitude('off'), true);
  assert.equal(f.controller.getState().headAttitude, 'off');
  assert.equal(f.controller.getState().headAttitudeTransitioning, false);
  assert.equal(f.controller.getState().effectiveHeadAttitude, 'off');

  for (let i = 0; i < 6; i++) f.controller.update(.05, f.camera, free);
  assert.equal(f.controller.getState().effectiveHeadAttitude, 'off');
  assert.deepEqual(f.controller.getState().headOffsets, [0, 0, 0]);
  f.dispose();
});
