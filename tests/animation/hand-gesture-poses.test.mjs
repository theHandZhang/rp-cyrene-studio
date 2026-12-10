import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { AnimationClip, Bone, Euler, Group, Quaternion, QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Vector3 } from 'three';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { createHandGestureClips } from '../../src/animation/hand-gesture-poses.js';
import { recipe as wave } from '../../src/animation/hand-poses/wave.js';
import { recipe as shyHands } from '../../src/animation/hand-poses/shy_hands.js';
import { recipe as reachOut } from '../../src/animation/hand-poses/reach_out.js';
import { recipe as cheekRest } from '../../src/animation/hand-poses/cheek_rest.js';
import { recipe as shush } from '../../src/animation/hand-poses/shush.js';
import { recipe as heartChest } from '../../src/animation/hand-poses/heart_chest.js';
import { recipe as hugSelf } from '../../src/animation/hand-poses/hug_self.js';
import { recipe as skirtLift, skirtLiftFrame } from '../../src/animation/hand-poses/skirt_lift.js';
import { createStudyClips } from '../fixtures/m5b1-study-clips.js';
import { createStudyClips as createContactStudyClips } from '../fixtures/m5b3-study-clips.js';

const identity = {
  modelSha256: '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c',
  librarySha256: '32bfa5be682b02f01cb1c6f828e160e45080698709372670cf008644c2cc86b9',
};
const recipeHashes = {
  wave: '41aa3fc9942d04c525b6a2e23ba5cb5b4e225226cfb9ac8c822ecac7c6887dd3',
  shy_hands: '953e0d808c4c29fba3538d2ad0ca591492ddbcb5a3ed236e4098087e4248c108',
  reach_out: '4ed3904fb6bfcbaa7e6194ed1e0ff737b3fc1922301942e88e92fb74e89557fe',
  cheek_rest: '11cb7985c08bb23687833deb4ed6f800ce40c960be9d2534b47b506b28731eb8',
  shush: 'da99eb439879968c8921bd974bd3e7df809f73bf51a094f5a2af1538600f4a4f',
  heart_chest: 'ca5157e15741001be4c608e4e47f3eec81d7afc3e1dc40bac3f2695d2cf4369b',
  hug_self: 'fa54f3aa33e44f2fa3e9216358c0ec19183dddf99096ed1061bbcad49a429b9a',
  skirt_lift: '294c789e58f5aa085df1c2bf367eafd64ad5967271a785942229d5396a6fba99',
};
const recipes = [wave, shyHands, reachOut, cheekRest, shush, heartChest, hugSelf];
const skirt = [
  'SkirtBR_00_JNT',
  'SkirtR_00_JNT', 'SkirtR_01_JNT', 'SkirtR_02_JNT', 'SkirtR_a_00_JNT', 'SkirtR_a_01_JNT',
  'SkirtFR_00_JNT', 'SkirtFR_01_JNT', 'SkirtFR_02_JNT', 'SkirtFR_a_00_JNT', 'SkirtFR_a_01_JNT',
];
// A small rig with the accepted hierarchy and signed arm lengths. Even the
// wrists move on idle, so a baked frame-zero handoff would fail the edge check.
function fixture({ completeDress = false } = {}) {
  const root = new Group(), bones = {};
  function add(name, parent, x = 0) {
    const bone = new Bone();
    bones[name] = bone; bone.name = name; bone.position.x = x;
    (bones[parent] ?? root).add(bone);
  }
  add('Root_M'); add('Spine1_M', 'Root_M'); add('Spine2_M', 'Spine1_M'); add('Chest_M', 'Spine2_M');
  add('Neck_M', 'Chest_M'); add('Head_M', 'Neck_M'); add('joint_face', 'Head_M');
  add('Skirt_JNT', 'Root_M'); add('SkirtBR_00_JNT', 'Skirt_JNT'); add('SkirtL_00_JNT', 'Skirt_JNT');
  for (const panel of ['SkirtR', 'SkirtFR']) {
    add(panel + '_00_JNT', 'Skirt_JNT');
    add(panel + '_01_JNT', panel + '_00_JNT'); add(panel + '_02_JNT', panel + '_01_JNT');
    add(panel + '_a_00_JNT', panel + '_00_JNT'); add(panel + '_a_01_JNT', panel + '_a_00_JNT');
  }
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? -1 : 1;
    add('Scapula_' + side, 'Chest_M'); add('Shoulder_' + side, 'Scapula_' + side, sign * .08573);
    add('Elbow_' + side, 'Shoulder_' + side, sign * .22779); add('Wrist_' + side, 'Elbow_' + side, sign * .190975);
    add('ShoulderPart1_' + side, 'Shoulder_' + side, sign * .113895); add('ElbowPart1_' + side, 'Elbow_' + side, sign * .095488);
    for (const digit of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) {
      let parent = 'Wrist_' + side;
      for (let i = 1; i <= 3; i++) {
        const name = `${digit}Finger${i}_${side}`;
        add(name, parent, sign * .02); parent = name;
      }
    }
  }
  if (completeDress) {
    for (const [panel, count] of Object.entries({ F: 2, FL: 4, L: 5, R: 5, B: 5, BL: 9, BR: 9 })) {
      let parent = 'Skirt_JNT';
      for (let i = 0; i < count; i++) {
        const name = `Skirt${panel}_0${i}_JNT`;
        if (!bones[name]) add(name, parent);
        parent = name;
      }
    }
    add('SkirtFR_b_00_JNT', 'SkirtFR_a_00_JNT');
    add('Ribbon_JNT', 'Skirt_JNT');
    for (const side of ['L', 'R']) {
      add(`RibbonShort${side}_a_00_JNT`, 'Ribbon_JNT');
      add(`ChestRibbonF${side}_01_JNT`, 'Shoulder_' + side);
      add(`ShoulderAssF${side}_00_JNT`, 'Shoulder_' + side);
    }
  }
  const mesh = new SkinnedMesh();
  mesh.bind(new Skeleton(Object.values(bones))); root.add(mesh);
  const start = [0, 0, 0, 1], peak = [0, Math.sin(.35), 0, Math.cos(.35)];
  const tracks = Object.keys(bones).map(name => new QuaternionKeyframeTrack(name + '.quaternion', [0, 1, 2], [...start, ...peak, ...start]));
  const clips = ['idle', 'enter', 'hold', 'exit'].map(name => new AnimationClip(name, 2, tracks));
  const manifest = { faceBoneNames: ['joint_face'], animationLibrary: { baseModelSha256: identity.modelSha256, sha256: identity.librarySha256 },
    animations: { idle: 'idle', postures: { pray: { enter: 'enter', hold: 'hold', exit: 'exit' } } } };
  const rig = { ...identity, root, library: manifest.animationLibrary, faceNames: new Set(manifest.faceBoneNames),
    idleRows: tracks.map(track => ({ node: bones[track.name.split('.')[0]], property: 'quaternion', interpolant: track.createInterpolant() })) };
  return { rig, bones, mesh, manifest, clips, animator: () => createBodyAnimator(root, clips, manifest, identity) };
}

test('skirt_lift shares one 24 Hz clock for all 97 reviewed arm samples and holds f052 continuously', async () => {
  const file = new URL('../../src/animation/hand-poses/skirt_lift.js', import.meta.url);
  assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'), recipeHashes.skirt_lift);
  const clips = createHandGestureClips(fixture({ completeDress: true }).rig).skirt_lift;
  const names = [...Object.keys(shyHands.bones), 'ChestRibbonFL_01_JNT', 'ShoulderAssFL_00_JNT',
    'ChestRibbonFR_01_JNT', 'ShoulderAssFR_00_JNT'];
  assert.deepEqual(Object.keys(skirtLift.bones).sort(), names.sort());
  assert.deepEqual([clips.enter.duration, clips.hold.duration, clips.exit.duration], [52 / 24, 1, 44 / 24]);
  for (const [stage, first, count] of [['enter', 0, 53], ['hold', 52, 1], ['exit', 52, 45]]) {
    const clip = clips[stage];
    assert.equal(clip.name, 'web_skirt_lift_' + stage);
    assert.deepEqual(clip.tracks.map(t => t.name).sort(), names.map(name => name + '.quaternion'));
    for (const track of clip.tracks) {
      assert.deepEqual(track.times, Float32Array.from({ length: count }, (_, i) => i / 24));
      const samples = skirtLift.bones[track.name.split('.')[0]];
      assert.equal(samples.length, 4 * 97);
      assert.deepEqual(track.values, Float32Array.from(samples.slice(4 * first, 4 * (first + count))));
      for (let i = 0; i < count; i++) {
        assert.ok(Math.abs(new Quaternion().fromArray(track.values, i * 4).length() - 1) < 1e-6);
        assert.ok(Math.abs(skirtLiftFrame(stage, track.times[i]) - (first + i)) < 1e-5);
      }
    }
  }
  assert.equal(skirtLiftFrame('enter', 1.0625), 25.5);
  assert.equal(skirtLiftFrame('enter', 10), 52);
  assert.equal(skirtLiftFrame('hold', 123.45), 52);
  assert.equal(skirtLiftFrame('exit', .0625), 53.5);
  assert.equal(skirtLiftFrame('exit', 2), 96);
});

test('skirt_lift elbows keep their hinge and distribute axial twist through both helper bones', () => {
  const degrees = 180 / Math.PI;
  const twist = q => 2 * Math.atan2(q.x * Math.sign(q.w), Math.abs(q.w)) * degrees;
  for (const side of ['L', 'R']) for (let i = 0; i <= 96; i++) {
    const rotation = bone => new Quaternion().fromArray(skirtLift.bones[bone + '_' + side], 4 * i).normalize();
    const elbow = rotation('Elbow');
    const label = side + ' frame ' + i;
    assert.ok(Math.abs(new Euler().setFromQuaternion(elbow, 'ZYX').y * degrees) < 1, label + ' hinge');
    assert.ok(Math.abs(twist(elbow)) < 10, label + ' roll');
    for (const [helper, joint] of [['ShoulderPart1', 'Elbow'], ['ElbowPart1', 'Wrist']]) {
      const q = rotation(helper);
      assert.ok(Math.hypot(q.y, q.z) < 1e-5, label + ' ' + helper);
      assert.ok(Math.abs(twist(q) - twist(rotation(joint)) / 2) < .0001, label + ' ' + joint);
    }
  }
});

test('skirt_lift fails closed per recipe on a broken panel, trim or shoulder helper binding', () => {
  const expected = recipes.map(r => r.id);
  for (const name of ['SkirtF_01_JNT', 'SkirtFL_03_JNT', 'SkirtFR_b_00_JNT', 'SkirtL_04_JNT',
    'SkirtBL_08_JNT', 'RibbonShortR_a_00_JNT', 'ChestRibbonFL_01_JNT', 'ShoulderAssFR_00_JNT']) {
    for (const failure of ['parent', 'idle', 'skin']) {
      const { rig, bones, mesh } = fixture({ completeDress: true });
      if (failure === 'parent') bones.Chest_M.add(bones[name]);
      if (failure === 'idle') rig.idleRows = rig.idleRows.filter(row => row.node !== bones[name]);
      if (failure === 'skin') mesh.skeleton.bones = mesh.skeleton.bones.filter(b => b !== bones[name]);
      assert.deepEqual(Object.keys(createHandGestureClips(rig)), expected, name + ' ' + failure);
    }
  }
  const { rig, bones } = fixture({ completeDress: true });
  bones.Chest_M.add(bones.SkirtFR_00_JNT);
  assert.deepEqual(Object.keys(createHandGestureClips(rig)), expected.filter(id => id !== 'hug_self'));
});

test('production recipes and every quaternion keyframe match the approved gesture studies', async () => {
  const { rig } = fixture();
  const clips = createHandGestureClips(rig);
  for (const [recipe, builder, trackCount] of [
    [wave, createStudyClips, 21], [shyHands, createStudyClips, 42],
    [cheekRest, createContactStudyClips, 23], [shush, createContactStudyClips, 24],
  ]) {
    const file = new URL(`../../src/animation/hand-poses/${recipe.id}.js`, import.meta.url);
    assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'), recipeHashes[recipe.id]);
    const study = builder(rig, recipe);
    for (const stage of ['enter', 'hold', 'exit']) {
      const clip = clips[recipe.id][stage];
      assert.equal(clip.name, `web_${recipe.id}_${stage}`); assert.equal(clip.duration, recipe[stage]);
      assert.equal(clip.tracks.length, trackCount);
      clip.tracks.forEach((track, i) => {
        const original = study[stage].tracks[i];
        assert.equal(track.name, original.name);
        assert.deepEqual(track.times, original.times); assert.deepEqual(track.values, original.values);
      });
    }
  }
});

test('approved chest and self-hug paths drive exactly both arms and the eleven self-hug skirt joints', async () => {
  const clips = createHandGestureClips(fixture().rig);
  const arms = Object.keys(shyHands.bones);
  assert.equal(arms.length, 42);
  for (const recipe of [heartChest, hugSelf]) {
    const file = new URL(`../../src/animation/hand-poses/${recipe.id}.js`, import.meta.url);
    assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'), recipeHashes[recipe.id]);
    const names = [...arms, ...(recipe === hugSelf ? skirt : [])].sort();
    assert.deepEqual(Object.keys(recipe.bones).sort(), names);
    const { enter, hold, exit } = clips[recipe.id];
    assert.deepEqual([enter.duration, hold.duration, exit.duration], recipe === hugSelf ? [1.26, 2.4, 1.13] : [1.16, 2.4, 1.04]);
    for (const [stage, clip] of Object.entries({ enter, hold, exit })) {
      assert.equal(clip.name, `web_${recipe.id}_${stage}`);
      assert.deepEqual(clip.tracks.map(t => t.name).sort(), names.map(name => name + '.quaternion'));
      for (const track of clip.tracks) {
        const pose = recipe.bones[track.name.split('.')[0]];
        const target = new Quaternion().fromArray(pose.hold).normalize();
        if (stage === 'hold') {
          assert.deepEqual(track.times, Float32Array.of(0));
          assert.deepEqual(track.values, Float32Array.from(target.toArray()));
          continue;
        }
        const control = stage === 'enter' ? pose.lift : pose.release;
        const rotations = [new Quaternion(), new Quaternion().fromArray(control).normalize(),
          new Quaternion().fromArray(pose.approach).normalize(), target];
        assert.equal(track.times.length, 49);
        for (let i = 0; i <= 48; i++) {
          const u = stage === 'enter' ? i / 48 : 1 - i / 48, t = u * u * (3 - 2 * u);
          let level = rotations;
          while (level.length > 1) level = level.slice(1).map((q, j) => new Quaternion().slerpQuaternions(level[j], q, t));
          const sample = new Quaternion().fromArray(track.values, 4 * i).normalize();
          assert.ok(sample.angleTo(level[0]) < 1e-6, `${recipe.id}/${stage}/${track.name}/${i}`);
        }
      }
    }
  }
});

test('reach_out reproduces the reviewed left-hand path, static hold and reverse exit', async () => {
  const file = new URL('../../src/animation/hand-poses/reach_out.js', import.meta.url);
  assert.equal(createHash('sha256').update(await readFile(file)).digest('hex'), recipeHashes.reach_out);
  const { enter, hold, exit } = createHandGestureClips(fixture().rig).reach_out;
  assert.deepEqual([enter.duration, hold.duration, exit.duration], [1.16, 2.4, 1.08]);
  const names = Object.keys(reachOut.bones);
  assert.equal(names.length, 21);
  assert.ok(names.every(name => name.endsWith('_L')));
  for (const clip of [enter, hold, exit]) {
    assert.deepEqual(clip.tracks.map(track => track.name), names.map(name => name + '.quaternion'));
  }
  for (const [index, name] of names.entries()) {
    const pose = reachOut.bones[name], target = new Quaternion().fromArray(pose.hold).normalize();
    const lift = new Quaternion().fromArray(pose.lift).normalize();
    const mid = new Quaternion().slerp(lift, .5).slerp(lift.clone().slerp(target, .5), .5);
    const entry = enter.tracks[index], still = hold.tracks[index], leave = exit.tracks[index];
    assert.equal(entry.times.length, 49);
    assert.equal(leave.times.length, 49);
    assert.deepEqual(still.times, Float32Array.of(0));
    assert.deepEqual(still.values, Float32Array.from(target.toArray()));
    assert.deepEqual(entry.values.slice(0, 4), Float32Array.of(0, 0, 0, 1));
    assert.deepEqual(entry.values.slice(-4), still.values);
    assert.ok(new Quaternion().fromArray(entry.values, 24 * 4).normalize().angleTo(mid) < 1e-6);
    for (let i = 0; i < 49; i++) {
      const a = new Quaternion().fromArray(entry.values, i * 4).normalize();
      const b = new Quaternion().fromArray(leave.values, (48 - i) * 4).normalize();
      assert.ok(a.angleTo(b) < 1e-6, name + ' sample ' + i);
    }
  }
});

test('greeting and clasp keep the elbow hinge and split local X twist across the native skin helpers', () => {
  const degrees = 180 / Math.PI;
  const twist = q => 2 * Math.atan2(q.x * Math.sign(q.w), Math.abs(q.w)) * degrees;
  for (const [recipe, sides] of [[wave, ['L']], [shyHands, ['L', 'R']]]) {
    for (const side of sides) for (const key of Object.keys(recipe.bones['Elbow_' + side])) {
      const rotation = bone => new Quaternion().fromArray(recipe.bones[bone + '_' + side][key]).normalize();
      const elbow = rotation('Elbow');
      const label = recipe.id + '/' + side + '/' + key;
      assert.ok(Math.abs(new Euler().setFromQuaternion(elbow, 'ZYX').y * degrees) < 1, label + ' hinge plane');
      assert.ok(Math.abs(twist(elbow)) < 10, label + ' elbow roll');
      for (const [helper, joint] of [['ShoulderPart1', 'Elbow'], ['ElbowPart1', 'Wrist']]) {
        const q = rotation(helper);
        assert.ok(Math.hypot(q.y, q.z) < 1e-5, label + ' ' + helper);
        assert.ok(Math.abs(twist(q) - twist(rotation(joint)) / 2) < 1, label + ' ' + joint);
      }
    }
  }
});

test('wave lowers along its authored release arc and meets the single hold key at both boundaries', () => {
  const clips = createHandGestureClips(fixture().rig).wave;
  const track = stage => clips[stage].tracks.find(row => row.name === 'Shoulder_L.quaternion');
  const sample = (stage, index) => new Quaternion().fromArray(track(stage).values, index * 4).normalize();
  const hold = sample('hold', 0);
  assert.deepEqual(track('hold').times, Float32Array.of(0));
  assert.ok(sample('enter', 48).angleTo(hold) < 1e-6);
  assert.ok(sample('exit', 0).angleTo(hold) < 1e-6);
  const release = new Quaternion().fromArray(wave.bones.Shoulder_L.release).normalize();
  const mid = new Quaternion().slerp(release, .5).slerp(release.clone().slerp(hold, .5), .5);
  assert.ok(sample('exit', 24).angleTo(mid) < 1e-6);
  assert.ok(sample('enter', 24).angleTo(mid) > .01);
});

test('both hands in the held clasp follow the long axis of their forearm', () => {
  const { hold } = createHandGestureClips(fixture().rig).shy_hands;
  for (const side of ['L', 'R']) {
    const wrist = hold.tracks.find(track => track.name === 'Wrist_' + side + '.quaternion');
    const forearmAxis = new Vector3(side === 'L' ? -1 : 1, 0, 0);
    const handAxis = forearmAxis.clone().applyQuaternion(new Quaternion().fromArray(wrist.values).normalize());
    const bendDegrees = forearmAxis.angleTo(handAxis) * 180 / Math.PI;
    assert.ok(bendDegrees < 25, `Wrist_${side} bends ${bendDegrees.toFixed(1)}° in the clasp`);
  }
});

test('the clasp follows both controls on the way to and from its single hold frame', () => {
  const clips = createHandGestureClips(fixture().rig).shy_hands;
  for (const name of ['Shoulder_L', 'Wrist_R', 'IndexFinger1_L']) {
    const pose = shyHands.bones[name];
    const track = stage => clips[stage].tracks.find(row => row.name === name + '.quaternion');
    assert.deepEqual(track('hold').times, Float32Array.of(0));
    const rotations = [new Quaternion(), ...[pose.lift, pose.approach, pose.hold].map(q => new Quaternion().fromArray(q).normalize())];
    const u = .75, t = u * u * (3 - 2 * u);
    let level = rotations;
    while (level.length > 1) level = level.slice(1).map((q, i) => new Quaternion().slerpQuaternions(level[i], q, t));
    for (const [stage, i] of [['enter', 36], ['exit', 12]]) {
      assert.ok(new Quaternion().fromArray(track(stage).values, 4 * i).normalize().angleTo(level[0]) < 1e-6, name);
    }
  }
});

test('hand gestures guard the verified hash pair, unique bound hierarchy, finite signed lengths and idle channels', () => {
  for (const breakRig of [
    ({ rig }) => { rig.modelSha256 = identity.librarySha256; },
    ({ rig }) => { rig.librarySha256 = null; },
    ({ rig }) => { rig.library.sha256 = identity.modelSha256; },
    ({ rig }) => { rig.library.baseModelSha256 = 'other'; },
    ({ bones }) => { bones.Chest_M.add(bones.ThumbFinger2_L); },
    ({ rig }) => { const duplicate = new Bone(); duplicate.name = 'Scapula_L'; rig.root.add(duplicate); },
    ({ mesh, bones }) => { mesh.skeleton.bones = mesh.skeleton.bones.filter(b => b !== bones.Spine1_M); },
    ({ bones }) => { bones.Elbow_L.position.x = NaN; },
    ({ rig }) => { rig.faceNames.add('Shoulder_L'); },
    ({ rig, bones }) => { rig.idleRows = rig.idleRows.filter(row => row.node !== bones.Wrist_L); },
  ]) {
    const f = fixture(); breakRig(f);
    assert.deepEqual(createHandGestureClips(f.rig), {});
  }
  const f = fixture();
  f.bones.Elbow_R.position.x *= -1;
  assert.deepEqual(Object.keys(createHandGestureClips(f.rig)), ['wave', 'reach_out', 'cheek_rest', 'shush']);
  const animator = f.animator();
  assert.deepEqual(animator.supportedPostures, ['idle', 'pray', 'wave', 'reach_out', 'cheek_rest', 'shush']);
  assert.equal(animator.setPosture('shy_hands'), false);
  for (const recipe of [...recipes, skirtLift]) {
    const spoof = fixture();
    spoof.manifest.animations.postures[recipe.id] = spoof.manifest.animations.postures.pray;
    assert.throws(spoof.animator, /Reserved Web posture mapping/);
  }
});

test('a missing or invalid skirt binding disables only hug_self, never a partial arms-only substitute', () => {
  const rest = recipes.filter(r => r !== hugSelf).map(r => r.id);
  const check = ({ rig }, name) => assert.deepEqual(Object.keys(createHandGestureClips(rig)), rest, name);
  for (const name of ['Skirt_JNT', ...skirt]) {
    const f = fixture();
    f.bones.Chest_M.add(f.bones[name]);
    check(f, name + ' parent');
  }
  for (const name of skirt) {
    const f = fixture();
    f.rig.idleRows = f.rig.idleRows.filter(row => row.node !== f.bones[name]);
    check(f, name + ' idle');
  }
  for (const breakRig of [
    ({ bones }) => { bones.SkirtFR_02_JNT.removeFromParent(); },
    ({ rig }) => { const duplicate = new Bone(); duplicate.name = 'Skirt_JNT'; rig.root.add(duplicate); },
    ({ mesh, bones }) => { mesh.skeleton.bones = mesh.skeleton.bones.filter(b => b !== bones.SkirtR_00_JNT); },
    ({ rig }) => { rig.faceNames.add('SkirtR_a_00_JNT'); },
    ({ rig }) => { rig.idleRows.find(row => row.node.name === 'SkirtBR_00_JNT').interpolant = { evaluate: () => [NaN, 0, 0, 1] }; },
  ]) {
    const f = fixture(); breakRig(f); check(f, 'invalid skirt rig');
  }
  const f = fixture();
  f.bones.Spine1_M.add(f.bones.Skirt_JNT);
  const animator = f.animator();
  assert.deepEqual(animator.supportedPostures, ['idle', 'pray', ...rest]);
  assert.equal(animator.setPosture('hug_self'), false);
  assert.equal(animator.setPosture('heart_chest'), true);
});

test('invalid neck or head bindings disable only the contact gestures', () => {
  for (const name of ['Neck_M', 'Head_M']) {
    for (const breakRig of [
      ({ bones }) => { bones[name].removeFromParent(); },
      ({ bones }) => { bones.Spine1_M.add(bones[name]); },
      ({ rig }) => { const duplicate = new Bone(); duplicate.name = name; rig.root.add(duplicate); },
      ({ mesh, bones }) => { mesh.skeleton.bones = mesh.skeleton.bones.filter(b => b !== bones[name]); },
      ({ rig }) => { rig.faceNames.add(name); },
      ({ rig, bones }) => { rig.idleRows = rig.idleRows.filter(row => row.node !== bones[name]); },
    ]) {
      const f = fixture(); breakRig(f);
      assert.deepEqual(Object.keys(createHandGestureClips(f.rig)), ['wave', 'shy_hands', 'reach_out', 'heart_chest', 'hug_self'], name);
    }
  }
});

test('arm gestures crossfade only their reviewed entry/exit edges against live idle and leave other bones free', () => {
  const { rig, bones, animator } = fixture();
  const a = animator(), clips = createHandGestureClips(rig);
  for (const recipe of recipes) {
    const wrist = bones.Wrist_L;
    a.update(.63); assert.ok(a.setPosture(recipe.id));
    function checkEdge(stage, time) {
      const s = a.update(time);
      assert.equal(s.bodyStage, stage); assert.equal(s.blendProgress, 1);
      const u = s.stageTime / recipe[stage], edge = stage === 'enter' ? u / .26 : (1 - u) / .32;
      assert.ok(edge > 0 && edge < 1);
      for (const name of ['Wrist_L', ...skirt]) {
        const idle = rig.idleRows.find(row => row.node === bones[name]).interpolant.evaluate(s.idleTime % 2);
        const expected = new Quaternion().fromArray(idle).normalize();
        const track = clips[recipe.id][stage].tracks.find(row => row.name === name + '.quaternion');
        if (name === 'Wrist_L' || recipe === hugSelf) {
          const target = new Quaternion().fromArray(track.createInterpolant().evaluate(s.stageTime)).normalize();
          expected.slerp(target, edge * edge * (3 - 2 * edge));
        } else assert.equal(track, undefined);
        assert.ok(bones[name].quaternion.angleTo(expected) < 1e-6, recipe.id + '/' + stage + '/' + name);
      }
    }
    checkEdge('enter', .21);
    a.update(recipe.enter);
    a.update(.3);
    const s = a.getState();
    assert.equal(s.activePosture, recipe.id); assert.equal(s.bodyStage, 'hold'); assert.equal(s.actionSample, false);
    assert.equal(s.bodyTransitioning, false); assert.ok(s.bodySourcePoseMaxError < 1e-6 && s.bodyIdleFallbackMaxError < 1e-6);
    const held = wrist.quaternion.toArray();
    a.update(.2); assert.deepEqual(wrist.quaternion.toArray(), held);
    const sampleTime = a.getState().idleTime % 2;
    for (const row of rig.idleRows.filter(row => !rig.faceNames.has(row.node.name))) {
      const pose = recipe.bones[row.node.name];
      const expected = new Quaternion().fromArray(pose ? pose.hold : row.interpolant.evaluate(sampleTime)).normalize();
      assert.ok(row.node.quaternion.angleTo(expected) < 1e-6, row.node.name);
    }
    const paused = a.getBodyBoneSample(); a.update(0); assert.deepEqual(a.getBodyBoneSample(), paused);
    a.setPosture('idle'); a.update(0); assert.deepEqual(a.getBodyBoneSample(), paused);
    checkEdge('exit', recipe.exit * .88);
    assert.equal(a.update(.5).bodyStage, 'idle');
    for (const dt of [0, .17, .41]) {
      const { idleTime } = a.update(dt);
      for (const name of skirt) {
        const sample = rig.idleRows.find(row => row.node === bones[name]).interpolant.evaluate(idleTime % 2);
        assert.deepEqual(bones[name].quaternion.toArray(), new Quaternion().fromArray(sample).normalize().toArray(), name);
      }
    }
  }
});
