import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COMPANION_IDS, initialCompanions, validateCompanionManifest } from '../../src/characters/companion-catalog.js';
import { bindCompanionMotions, createCompanionAnimator } from '../../src/animation/companion-animation.js';

const sha = 'a'.repeat(64);
const manifest = () => ({ schemaVersion: 1, id: 'mem', model: 'model.glb', modelSha256: sha,
  expressions: [{ id: 'neutral', label: '默认', weights: {} }, { id: 'happy', label: '开心', weights: { smile: .8 } }, { id: 'closed', label: '闭眼', weights: { blink: 1 }, suppressBlink: true }],
  blink: { morph: 'blink', duration: .18 }, actions: [{ id: 'idle', label: '待机', clip: 'idle', loop: true }, { id: 'happy', label: '开心', clip: 'happy', loop: false }] });
function rig() {
  const root = new THREE.Group(); const bone = new THREE.Bone(); bone.name = '頭'; root.add(bone);
  const face = new THREE.Object3D(); face.morphTargetDictionary = { smile: 0, blink: 1, utility: 2 }; face.morphTargetInfluences = [0, 0, .2]; root.add(face);
  const library = { schemaVersion: 1, modelSha256: sha, clips: [{ name: 'idle', duration: 1, tracks: [{ bone: '頭', property: 'quaternion', times: [0, .5, 1], values: [0, 0, 0, 1, 0, .1, 0, .995, 0, 0, 0, 1] }] },
    { name: 'happy', duration: .5, tracks: [{ bone: '頭', property: 'quaternion', times: [0, .25, .5], values: [0, 0, 0, 1, .2, 0, 0, .98, 0, 0, 0, 1] }] }] };
  return { root, bone, face, library };
}
function setup() { const fixture = rig(); return { ...fixture, animator: createCompanionAnimator(fixture.root, bindCompanionMotions(fixture.root, fixture.library, sha), manifest()) }; }
function advance(animator, count) { for (let i = 0; i < count; i++) animator.update(.05); }

test('normal entry adds both; explicit legacy/no companions routes stay isolated', () => {
  assert.deepEqual(initialCompanions(''), COMPANION_IDS);
  assert.deepEqual(initialCompanions('?sceneManifestUrl='), []);
  assert.deepEqual(initialCompanions('?sceneManifestUrl=&companions=all'), COMPANION_IDS);
  assert.deepEqual(initialCompanions('?companions=mem'), ['mem']);
  assert.deepEqual(initialCompanions('?companions=none'), []);
  assert.deepEqual(initialCompanions('?companions=evil'), []);
});
test('companion manifest validates identity, expressions and real idle requirements', () => {
  assert.equal(validateCompanionManifest(manifest(), 'mem').id, 'mem');
  for (const mutate of [m => m.id = 'other', m => m.modelSha256 = 'bad', m => m.expressions[1].weights.smile = NaN, m => m.expressions.push(m.expressions[1]), m => m.actions[0].loop = false, m => m.blink.duration = 0, m => m.actions[0].clip = '']) {
    const m = manifest(); mutate(m); assert.throws(() => validateCompanionManifest(m, 'mem'));
  }
});
test('source bone names survive GLTFLoader sanitization before UUID track binding', () => {
  const { root, bone, library } = rig();
  bone.userData.name = 'Head [source].L'; bone.name = 'Head_sourceL';
  for (const clip of library.clips) clip.tracks[0].bone = bone.userData.name;
  const clips = bindCompanionMotions(root, library, sha);
  assert.equal(clips[0].tracks[0].name, `${bone.uuid}.quaternion`);
  const duplicate = new THREE.Bone(); duplicate.name = 'different'; duplicate.userData.name = bone.userData.name; root.add(duplicate);
  assert.throws(() => bindCompanionMotions(root, library, sha), /骨名重复/);
});

test('motion binding uses strict bone identity and finite ordered TRS', () => {
  const { root, library } = rig();
  const clips = bindCompanionMotions(root, library, sha); assert.equal(clips.length, 2);
  assert.match(clips[0].tracks[0].name, /\.quaternion$/);
  assert.throws(() => bindCompanionMotions(root, library, 'b'.repeat(64)));
  for (const mutate of [l => l.clips[0].tracks[0].bone = 'missing', l => l.clips[0].tracks[0].times[1] = 0, l => l.clips[0].tracks[0].values[2] = Infinity, l => l.clips[0].tracks[0].values.fill(0), l => l.clips[0].tracks.push(l.clips[0].tracks[0]), l => l.clips[0].tracks[0].property = 'morphTargetInfluences']) {
    const bad = structuredClone(library); mutate(bad); assert.throws(() => bindCompanionMotions(root, bad, sha));
  }
});
test('expressions do not reset the body and utility morphs stay unchanged', () => {
  const { animator, face } = setup(); advance(animator, 4);
  const before = animator.getState(); assert.equal(animator.setExpression('happy'), true); advance(animator, 8);
  assert.ok(animator.getState().actionTime > before.actionTime);
  assert.ok(face.morphTargetInfluences[0] > .7); assert.equal(face.morphTargetInfluences[2], .2);
  assert.equal(animator.setExpression('unknown'), false); assert.equal(animator.setAction('unknown'), false);
  animator.dispose();
});
test('zero delta freezes both the native action and expression transitions', () => {
  const { animator, bone, face } = setup(); animator.setExpression('happy'); advance(animator, 3);
  const state = animator.getState(), quat = bone.quaternion.toArray(), weights = [...face.morphTargetInfluences];
  for (let i = 0; i < 20; i++) animator.update(0);
  assert.equal(animator.getState().elapsed, state.elapsed); assert.deepEqual(bone.quaternion.toArray(), quat); assert.deepEqual(face.morphTargetInfluences, weights);
  animator.setExpression('closed'); animator.update(0);
  assert.deepEqual(face.morphTargetInfluences, weights, 'paused new expression must remain pending');
});
test('finite clip plays completely then returns to native idle', () => {
  const { animator } = setup(); assert.equal(animator.setAction('happy'), true);
  advance(animator, 7); assert.equal(animator.getState().action, 'happy');
  advance(animator, 7); assert.equal(animator.getState().action, 'idle');
  const count = animator.getState().actionCount; animator.setAction('idle'); assert.equal(animator.getState().actionCount, count);
  animator.dispose(); assert.equal(animator.setAction('happy'), false);
});
test('rapid action reversals preserve the current normalized mixture', () => {
  const { animator, bone } = setup();
  animator.setAction('happy'); animator.update(.05);
  const before = animator.getState().actionWeights; const pose = bone.quaternion.toArray();
  assert.ok(Math.abs(before.happy - .25) < 1e-8);
  animator.setAction('idle');
  assert.deepEqual(animator.getState().actionWeights, before); assert.deepEqual(bone.quaternion.toArray(), pose);
  animator.update(.01); const after = animator.getState().actionWeights;
  assert.ok(after.happy < before.happy && before.happy - after.happy < .03);
  assert.ok(Math.abs(after.happy + after.idle - 1) < 1e-8);
  animator.setAction('happy'); animator.update(.01);
  const latest = animator.getState().actionWeights;
  assert.ok(latest.happy - after.happy < .06); assert.ok(Math.abs(latest.happy + latest.idle - 1) < 1e-8);
  animator.dispose();
});

test('reselecting a contributing action preserves sampled time, not only its weight', () => {
  const { root, bone, library } = rig();
  library.clips[0].tracks.push({ bone: '頭', property: 'position', times: [0, 1], values: [0, 0, 0, 10, 0, 0] });
  library.clips[1].tracks.push({ bone: '頭', property: 'position', times: [0, .5], values: [0, 0, 0, 0, 0, 0] });
  const animator = createCompanionAnimator(root, bindCompanionMotions(root, library, sha), manifest());
  advance(animator, 10); animator.setAction('happy'); animator.update(.05);
  const before = bone.position.x;
  animator.setAction('idle'); animator.update(.00001);
  assert.ok(Math.abs(bone.position.x - before) < .003, `pose jumped from ${before} to ${bone.position.x}`);
  animator.dispose();
});

test('closed-eye expression suppresses scheduled blinking', () => {
  const { animator, face } = setup(); animator.setExpression('closed'); advance(animator, 100);
  assert.equal(animator.getState().blinkWeight, 0); assert.ok(face.morphTargetInfluences[1] > .999);
});
test('automatic blink replaces only eye morphs and preserves mouth shape', () => {
  const { root, face, library } = rig();
  face.morphTargetDictionary.eyeSmile = 3; face.morphTargetInfluences.push(0);
  const m = manifest(); m.expressions[1].weights.eyeSmile = .55; m.blink.eyeMorphs = ['blink', 'eyeSmile'];
  const animator = createCompanionAnimator(root, bindCompanionMotions(root, library, sha), m);
  animator.setExpression('happy'); let sawBlink = false;
  for (let i = 0; i < 100; i++) {
    animator.update(.05);
    const values = animator.getState().morphValues;
    assert.ok(values.blink + values.eyeSmile <= 1.000001);
    if (values.blink > .8) { sawBlink = true; assert.ok(values.eyeSmile < .12); assert.ok(values.smile > .79); }
  }
  assert.equal(sawBlink, true); animator.dispose();
});

test('incompatible morph/clip fails closed without placeholder motion', () => {
  const { root, library } = rig(); const clips = bindCompanionMotions(root, library, sha);
  const m = manifest(); m.expressions[1].weights = { missing: 1 };
  assert.throws(() => createCompanionAnimator(root, clips, m), /表情缺失/);
  assert.throws(() => createCompanionAnimator(root, [], manifest()), /动作缺失/);
});
