import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Euler, Group, Quaternion, Vector3 } from 'three';
import { ATTENTION_RIGS, resolveHeadAttitude } from '../../src/animation/attention-controller.js';
import { createHairAttitudeFollow } from '../../src/animation/hair-attitude-follow.js';
import { CYRENE_TECHNIQUE_HEADPIECES_SHA256 } from '../../src/resources/runtime-assets.js';

function fixture(id, edit = () => {}) {
  const root = new Group(), bones = new Map();
  function add(parent, name) {
    const bone = new Bone();
    bone.name = name;
    parent.add(bone);
    bones.set(name, bone);
    return bone;
  }
  function chain(parent, prefix, count, pmx = false) {
    for (let i = 0; i < count; i++) {
      parent = add(parent, prefix + (pmx ? i + 1 : '_0' + i + '_JNT'));
      parent.rotation.set(.12, i % 2 ? 2.7 : -.3, .24);
    }
    return parent;
  }
  const rig = ATTENTION_RIGS[id];
  const modelSha256 = rig?.sha256 ?? CYRENE_TECHNIQUE_HEADPIECES_SHA256;
  const torso = id === 'mini-cyrene' ? add(root, '上半身2') : root;
  const head = id === 'veil' ? add(root, 'HeadpiecesRoot') : add(add(torso, rig.parent), rig.head);
  if (id === 'veil') {
    root.name = 'HeadpiecesAnchor';
    for (const prefix of ['EffectRibbonBL', 'EffectRibbonBR']) {
      const fork = chain(head, prefix, 3);
      for (const branch of ['_a', '_b']) chain(fork, prefix + branch, 5);
    }
    add(head, 'HeadAss_00_JNT');
  } else if (id === 'cyrene') {
    for (const prefix of ['HairBL', 'HairBR']) chain(head, prefix, 5);
    chain(head, 'HairBM', 6);
    for (const branch of ['a', 'b']) add(bones.get('HairBM_02_JNT'), 'HairBM_02_' + branch + '_JNT');
    chain(head, 'HairL', 4); chain(head, 'HairR', 3); chain(head, 'HeadRibbon', 3);
    add(bones.get('HairBL_01_JNT'), 'HairBL_01_Ik_JNT');
    add(head, 'HairF_a_00_JNT');
  } else {
    for (const [name, n] of [['左側髪', 4], ['右側髪', 3], ['左側長髮', 7], ['右側長髪', 5]]) chain(head, name, n, true);
    for (const prefix of ['左後髪1-', '左後髪2-', '中後髪1-', '右後髪1-', '右後髪2-']) chain(head, prefix, 2, true);
    head.position.set(0, .19, -.03);
    add(head, '左側髪3錘'); add(head, '髮飾');
  }
  edit({ root, head, bones, add });
  const follow = createHairAttitudeFollow({ root, id, modelSha256 });
  const basis = new Quaternion().setFromEuler(new Euler(.31, -.53, .17));
  root.quaternion.copy(basis);
  function pose(mode) {
    const target = resolveHeadAttitude(mode).target;
    head.quaternion.setFromEuler(new Euler(...target, 'YXZ'));
    return { readHeadDelta(angles, frame) {
      if (mode === 'off') return false;
      angles.fromArray(target); frame.copy(basis); return true;
    } };
  }
  const snapshot = () => [...bones.values()].map(b => b.quaternion.toArray());
  return { root, head, bones, follow, pose, snapshot, basis };
}

test('unverified hashes, duplicates, missing links and incorrect parents disable the whole binding', () => {
  const { root } = fixture('cyrene');
  for (const id of ['cyrene', 'mini-cyrene', 'mem', 'veil', 'unknown']) {
    const failed = createHairAttitudeFollow({ root, id, modelSha256: 'wrong' });
    assert.equal(failed.available, false);
    assert.ok(failed.getState().reason);
    failed.update(null);
  }
  for (const f of [
    fixture('cyrene', ({ root, add }) => add(root, 'HairBL_01_JNT')),
    fixture('mini-cyrene', ({ bones }) => { bones.get('左側長髮2').name = 'missing'; }),
    fixture('veil', ({ head, bones }) => head.add(bones.get('EffectRibbonBR_a_00_JNT'))),
  ]) {
    assert.equal(f.follow.available, false);
    assert.deepEqual(f.follow.getState().boneNames, []);
    f.follow.update(null);
  }
});

for (const [id, count] of [['cyrene', 27], ['mini-cyrene', 24], ['veil', 26]]) {
  test(id + ': off and gaze never write, paused redraw and latest native restore are exact', () => {
    const { follow, pose, bones, snapshot } = fixture(id);
    const { boneNames, reason } = follow.getState();
    assert.equal(boneNames.length, count, reason);
    const first = bones.get(boneNames[0]);
    let writes = 0;
    const onChange = first.quaternion._onChangeCallback;
    first.quaternion._onChange(() => { writes++; onChange(); });
    const off = pose('off');
    follow.update(off);
    follow.update({ readHeadDelta: () => false, gaze: 'camera' });
    assert.equal(writes, 0);
    const delta = pose('tilt_right,chin_up,turn_left');
    for (const nativeAngle of [.07, -.24]) {
      first.rotation.x = nativeAngle;
      const native = snapshot();
      follow.update(delta);
      const posed = snapshot();
      for (const [index, name] of [...bones.keys()].entries()) {
        assert.equal(!posed[index].every((v, j) => Object.is(v, native[index][j])), boneNames.includes(name), name);
      }
      for (let i = 0; i < 30; i++) follow.update(delta);
      assert.deepEqual(snapshot(), posed);
      follow.restore(); follow.restore();
      assert.deepEqual(snapshot(), native);
    }
    const native = snapshot();
    follow.update(delta); follow.dispose(); follow.dispose();
    assert.deepEqual(snapshot(), native);
    assert.equal(follow.available, false);
  });
}

test('mini collar clearance follows the native torso gap, independent of actor scale, and fades out with the head', () => {
  const { follow, pose, head, bones, root } = fixture('mini-cyrene');
  const tip = bones.get('中後髪1-2');
  const baseline = tip.quaternion.clone();
  function bend(depth, scale) {
    follow.restore();
    head.position.z = depth;
    root.scale.setScalar(scale);
    follow.update(pose('chin_up'));
    return tip.quaternion.angleTo(baseline);
  }
  const open = bend(-.03, 1), close = bend(.03, 1);
  assert.ok(close > open);
  assert.ok(Math.abs(close - bend(.03, .4)) < 1e-10);
  follow.update(pose('off'));
  assert.deepEqual(tip.quaternion.toArray(), baseline.toArray());
});

function residual(mode, name) {
  const { follow, pose, bones, basis } = fixture('cyrene');
  const tip = bones.get(name);
  const original = tip.getWorldQuaternion(new Quaternion());
  follow.update(pose(mode));
  const world = tip.getWorldQuaternion(new Quaternion()).multiply(original.invert());
  return new Euler().setFromQuaternion(basis.clone().invert().multiply(world).multiply(basis), 'YXZ');
}
test('world-frame residual is independent of mirrored local axes and uses the raised-side roll limit', () => {
  const near = (actual, degrees) => assert.ok(Math.abs(actual * 180 / Math.PI - degrees) < 1e-8);
  for (const [mode, sign] of [['tilt_left', 1], ['tilt_right', -1]]) {
    const raised = sign > 0 ? 'L' : 'R', lower = sign > 0 ? 'R' : 'L';
    near(residual(mode, 'HairB' + raised + '_04_JNT').z, sign * 7 * (1 - .96 * .92));
    near(residual(mode, 'HairB' + lower + '_04_JNT').z, sign * 7 * .04);
  }
  near(residual('chin_up', 'HairBM_05_JNT').x, -6 * .06);
  near(residual('chin_down', 'HairBM_05_JNT').x, 8 * .06);
  near(residual('turn_left', 'HairBM_05_JNT').y, -1.6);
  near(residual('turn_right', 'HairL_03_JNT').y, 10);
  const combined = residual('tilt_left,chin_down,turn_right', 'HairBM_05_JNT');
  near(combined.x, .48); near(combined.y, 1.6); near(combined.z, .28);
  assert.ok(residual('turn_left', 'HairBL_00_JNT').x > 0, 'shoulder-side rear lock bends back');
  assert.ok(residual('turn_right', 'HairL_01_JNT').x < 0, 'front lock clears the collar');
});

test('rear locks recover displacement by mid-length, not just the last joint angle', () => {
  // Joint centres relative to Head_M measured in body_idle at 1.45 s (metres).
  const chains = {
    HairBM: [[-.009,.058,-.088],[.002,-.104,-.130],[.024,-.268,-.237],[.038,-.405,-.354],[.009,-.579,-.445],[-.097,-.730,-.454]],
    HairBL: [[.071,.049,-.039],[.091,-.108,-.084],[.174,-.279,-.170],[.258,-.418,-.249],[.311,-.575,-.315]],
    HairBR: [[-.074,.045,-.038],[-.089,-.111,-.087],[-.153,-.284,-.185],[-.221,-.426,-.274],[-.272,-.591,-.319]],
  };
  for (const [prefix, points] of Object.entries(chains)) {
    const { follow, pose, basis, bones } = fixture('cyrene');
    const joints = points.map((point, i) => {
      const bone = bones.get(prefix + '_0' + i + '_JNT');
      bone.position.copy(bone.parent.worldToLocal(new Vector3(...point).applyQuaternion(basis)));
      return bone;
    });
    const inverse = basis.clone().invert();
    const position = bone => bone.getWorldPosition(new Vector3()).applyQuaternion(inverse);
    for (const [mode, axis] of [['tilt_left', 'x'], ['tilt_right', 'x'], ['chin_down', 'z']]) {
      for (const index of [3, joints.length - 1]) {
        const delta = pose(mode), joint = joints[index], native = points[index][axis === 'x' ? 0 : 2];
        const rigid = Math.abs(position(joint)[axis] - native);
        follow.update(delta);
        const remaining = Math.abs(position(joint)[axis] - native);
        assert.ok(remaining < rigid * (index === 3 ? .5 : .4), prefix + '/' + mode + '/' + index);
        follow.restore();
      }
    }
  }
});
