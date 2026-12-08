import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSulkyRuntimePose, SULKY_TUNING, SULKY_EYE_BONES, SULKY_BROW_BONES, SULKY_MOUTH_BONES, SULKY_CHEEK_BONES } from '../../src/animation/sulky-expression.js';
import { prepareAnimation } from '../../src/animation/prepare-animation.js';
import { ExpressionController, EXPRESSION_IDS, WINK_TIMING } from '../../src/animation/expression-controller.js';
import { ActionFaceController } from '../../src/animation/action-face-controller.js';
import { parsePerformanceEvent, validatePerformanceRequest } from '../../src/animation/performance-event.js';
import { mixFacePoses, poseError, quaternionSlerp } from '../../scripts/lib/animation-oracle.mjs';

const protectedNames = ['chhek_L', 'chhek_R', 'joint_face', 'nosemid_M', 'nosetip_M', 'tongue_01', 'tongue_02', 'tongue_03', 'tongue_04'];
const changedNames = [...SULKY_EYE_BONES, ...SULKY_BROW_BONES, ...SULKY_MOUTH_BONES];
const names = [...changedNames, ...protectedNames];
const snapshot = pose => Object.fromEntries([...pose].map(([n, t]) => [n, { position: t.position.toArray(), quaternion: t.quaternion.toArray(), scale: t.scale.toArray() }]));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
function fixture() {
  const axis = new THREE.Vector3(1, 2, -1).normalize();
  const poses = Object.fromEntries(SULKY_TUNING.sources.map((id, i) => [id, new Map(names.map((n, j) => [n, {
    position: new THREE.Vector3(j * .001 + i * .002, -.03 + i * .001, .06 + i * .0001),
    quaternion: new THREE.Quaternion().setFromAxisAngle(axis, .15 + .3 * i), scale: new THREE.Vector3(1 + i * .02, 1, 1),
  }]))]));
  const face = new Set(names), eyes = new Set(SULKY_EYE_BONES);
  return { poses, face, eyes, make: () => createSulkyRuntimePose(poses, face, eyes) };
}
function compareTRS(actual, a, b, weight, offset = [0, 0, 0], scale = [1, 1, 1]) {
  for (const prop of ['position', 'scale']) for (const [i, key] of ['x', 'y', 'z'].entries()) near(actual[prop][key], (a[prop][key] * (1 - weight) + b[prop][key] * weight) * (prop === 'scale' ? scale[i] : 1) + (prop === 'position' ? offset[i] : 0));
  const q = quaternionSlerp(a.quaternion.toArray(), b.quaternion.toArray(), weight);
  near(Math.abs(actual.quaternion.toArray().reduce((v, x, i) => v + x * q[i], 0)), 1);
}

test('sulky is a distinct public held expression with explicit immutable Web provenance and exact disjoint masks', () => {
  assert.deepEqual(EXPRESSION_IDS.slice(20, 23), ['disdain', 'sulky', 'hold_tears']); // keep the established sulky slot
  assert.equal(SULKY_TUNING.kind, 'web-runtime-only');
  assert.deepEqual([SULKY_EYE_BONES.length, SULKY_BROW_BONES.length, SULKY_MOUTH_BONES.length, SULKY_CHEEK_BONES.length], [28, 13, 22, 2]);
  assert.equal(new Set(changedNames).size, 63);
  assert.ok(protectedNames.every(n => !changedNames.includes(n)));
  const frozen = value => { if (value && typeof value === 'object') { assert.ok(Object.isFrozen(value)); Object.values(value).forEach(frozen); } };
  frozen(SULKY_TUNING);
});

test('sulky eye/brow/mouth regions use independent exact TRS blends and paired lip offsets', () => {
  const { poses: p, make } = fixture(), target = make();
  for (const n of SULKY_EYE_BONES) compareTRS(target.get(n), p.disdain.get(n), p.sleepy.get(n), .15, [0, SULKY_TUNING.upperLidY[n] ?? 0, 0]);
  for (const n of SULKY_BROW_BONES) compareTRS(target.get(n), p.neutral.get(n), p.angry.get(n), n.endsWith('_R') ? 1.35 : 1.40);
  for (const n of SULKY_MOUTH_BONES) compareTRS(target.get(n), p.angry.get(n), p.pout.get(n), .35, SULKY_TUNING.lipOffsets[n] ?? (['UpTeeth', 'DownTeeth'].includes(n) ? [0, 0, -.003] : [0, 0, 0]));
  for (const suffix of ['00_L', '00_R', '01_L', '01_R', 'M']) assert.deepEqual(SULKY_TUNING.lipOffsets[`lipUpper_${suffix}`], SULKY_TUNING.lipOffsets[`lipLower_${suffix}`]);
  assert.deepEqual(SULKY_TUNING.cornerCrease, { bone: 'lipConner_L', scope: 'lip-ink-only', inkScaleY: 14, surfaceClearance: .002 });
  assert.deepEqual(SULKY_TUNING.lipOffsets.lipUpper_01_L, [.0011, .0005, 0], 'Flat lip seam meets the wider transverse fold, not a raised spike');
});

test('small brow angles extrapolate spherically rather than taking the nlerp shortcut', () => {
  const f = fixture(), axis = new THREE.Vector3(0, 0, 1), angle = .035;
  for (const name of SULKY_BROW_BONES) {
    f.poses.neutral.get(name).quaternion.identity();
    f.poses.angry.get(name).quaternion.setFromAxisAngle(axis, angle);
  }
  const target = f.make();
  for (const name of SULKY_BROW_BONES) {
    const weight = name.endsWith('_R') ? 1.35 : 1.4;
    near(target.get(name).quaternion.z, Math.sin(angle * weight / 2));
    near(target.get(name).quaternion.w, Math.cos(angle * weight / 2));
  }
});

test('reference lid fitting is restricted to six upper-lid positions and keeps paired eyes symmetric', () => {
  assert.deepEqual(SULKY_TUNING.upperLidY, { eyeup_inn_L: .0012, eyeup_inn_R: .0012, eyeup_M_L: .0006, eyeup_M_R: .0006, eyeup_out_L: -.0007, eyeup_out_R: -.0007 });
  assert.ok(Object.keys(SULKY_TUNING.upperLidY).every(n => SULKY_EYE_BONES.includes(n)));
  assert.equal(SULKY_TUNING.cornerCrease.rotation, undefined, 'No rotation of the enlarged fold into the jaw');
});

test('cheeks, shared roots, nose and tongue stay neutral; inputs and repeated targets never alias or accumulate', () => {
  const f = fixture(), before = Object.fromEntries(Object.entries(f.poses).map(([id, p]) => [id, snapshot(p)]));
  const first = f.make(), expected = snapshot(first);
  for (const n of protectedNames) assert.deepEqual(expected[n], before.neutral[n]);
  for (let i = 0; i < 5; i++) {
    const next = f.make(); assert.deepEqual(snapshot(next), expected);
    for (const n of names) for (const prop of ['position', 'quaternion', 'scale']) {
      assert.notEqual(next.get(n)[prop], first.get(n)[prop]);
      for (const p of Object.values(f.poses)) assert.notEqual(next.get(n)[prop], p.get(n)[prop]);
    }
    next.get('lipUpper_M').position.set(9, 9, 9);
    assert.deepEqual(Object.fromEntries(Object.entries(f.poses).map(([id, p]) => [id, snapshot(p)])), before);
  }
});

test('older or incomplete bundles do not advertise a partial/fabricated sulky expression', () => {
  for (const id of SULKY_TUNING.sources) { const f = fixture(); delete f.poses[id]; assert.equal(f.make(), null); }
  for (const name of [...changedNames, ...SULKY_CHEEK_BONES]) { const f = fixture(); f.face.delete(name); assert.equal(f.make(), null); }
  for (const name of SULKY_EYE_BONES) { const f = fixture(); f.eyes.delete(name); assert.equal(f.make(), null); }
  const f = fixture(); f.poses.pout.delete('lipLower_M'); assert.equal(f.make(), null);
});

test('equivalent quaternion signs keep the same shortest-arc calibrated shape', () => {
  const f = fixture(), before = snapshot(f.make());
  for (const pose of [f.poses.angry, f.poses.sleepy]) for (const t of pose.values()) t.quaternion.fromArray(t.quaternion.toArray().map(v => -v));
  near(poseError(snapshot(f.make()), before), 0);
});

function animationFixture() {
  const f = fixture(), root = new THREE.Group(), body = new THREE.Bone(); body.name = 'Head_M'; root.add(body);
  for (const name of names) { const b = new THREE.Bone(); b.name = name; root.add(b); }
  const native = { ...f.poses, wink: f.poses.angry, blinkClosed: f.poses.sleepy };
  const clips = Object.entries(native).map(([id, pose]) => new THREE.AnimationClip(`face_${id}`, 1,
    [...pose].flatMap(([name, trs]) => [new THREE.VectorKeyframeTrack(`${name}.position`, [0], trs.position.toArray()),
      new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0], trs.quaternion.toArray()), new THREE.VectorKeyframeTrack(`${name}.scale`, [0], trs.scale.toArray())])));
  clips.push(new THREE.AnimationClip('idle', 1, [new THREE.VectorKeyframeTrack('Head_M.position', [0, 1], [0, 0, 0, 0, 1, 0])]));
  const manifest = { faceBoneNames: names, eyeBoneNames: SULKY_EYE_BONES, animations: { idle: 'idle', poses: Object.fromEntries(Object.keys(native).map(id => [id, `face_${id}`])) } };
  return { root, clips, manifest };
}

test('prepareAnimation advertises the prepared runtime target without a fake exported clip/reference', () => {
  const f = animationFixture(), manifestBefore = JSON.stringify(f.manifest), tracksBefore = f.clips.map(c => c.tracks.map(t => [...t.values]));
  const a = prepareAnimation(f.root, f.clips, f.manifest);
  assert.ok(a.supportedExpressions.includes('sulky'));
  assert.equal(a.diagnostics.faceTrackCounts.sulky, undefined);
  assert.equal(a.getFaceReferenceErrors().sulky, undefined);
  const c = new ExpressionController(); c.setAutoBlink(false);
  c.setExpression('pout'); c.update(1); a.applyFace(c.getState()); const pout = a.getFaceMotionSample(true);
  c.setExpression('sulky'); c.update(1); a.applyFace(c.getState());
  for (const e of Object.values(a.getFaceTargetErrors().sulky)) assert.ok(e < 1e-7);
  assert.equal(f.root.getObjectByName('Head_M').position.length(), 0);
  const target = a.getFaceMotionSample(true);
  c.setExpression('neutral'); c.update(1); a.applyFace(c.getState()); const neutral = a.getFaceMotionSample(true);
  for (const name of SULKY_CHEEK_BONES) {
    assert.notDeepEqual(pout[name], neutral[name]);
    assert.deepEqual(target[name], neutral[name], `No residual pout on ${name}`);
  }
  for (const intensity of [0, .4, 1]) {
    c.setExpression('sulky'); c.setIntensity(intensity); c.update(1);
    a.applyFace(c.getState());
    near(a.sulkyLipInkDeltaY, 13 * target.lipConner_L.scale[1]);
    near(poseError(a.getFaceMotionSample(true), mixFacePoses(neutral, target, intensity)), 0);
  }
  assert.equal(JSON.stringify(f.manifest), manifestBefore); assert.deepEqual(f.clips.map(c => c.tracks.map(t => [...t.values])), tracksBefore);
});

test('runtime availability follows actual prepared dependencies, not an untrusted sulky manifest alias', () => {
  const f = animationFixture(); delete f.manifest.animations.poses.disdain;
  f.manifest.animations.poses.sulky = 'face_angry';
  const a = prepareAnimation(f.root, f.clips, f.manifest);
  assert.ok(!a.supportedExpressions.includes('sulky')); assert.equal(a.diagnostics.facePoseTuning.sulky, undefined);
  assert.equal(a.getFaceTargetErrors().sulky, undefined);
});

test('sulky transitions/intensity/pause/Wink use existing layers without sleepy timing or automatic blush', () => {
  const c = new ExpressionController(); c.setAutoBlink(false); c.setExpression('shy'); c.update(1);
  c.setExpression('sulky'); c.update(.1); assert.ok(c.getState().poseWeights.sulky > 0 && c.getState().poseWeights.sulky < 1);
  c.setPaused(true); const held = c.getState(); c.update(30); assert.deepEqual(c.getState(), held);
  c.setPaused(false); c.update(1); assert.equal(c.getState().blushWeight, 0); assert.equal(c.getState().blinkTimeScale, 1);
  c.triggerWink(); c.update(WINK_TIMING.attack); assert.equal(c.getState().poseWeights.wink, 1);
  c.setIntensity(.4); c.update(1); near(c.getState().poseWeights.sulky, .4); near(c.getState().poseWeights.neutral, .6);
});

test('events, constrained actions and fixed prayer retain and restore the new requested face', () => {
  const c = new ExpressionController(); c.setAutoBlink(false); c.setExpression('sulky'); c.update(1);
  const a = new ActionFaceController({ prayer: { pose: 'pray_closed' } });
  const body = id => ({ posture: id, activePosture: id, bodyStage: id === 'idle' ? 'idle' : 'hold' });
  const s = a.update(1, c.getState(), body('pray')); assert.equal(s.poseWeights.pray_closed, 1); assert.equal(s.requestedExpression, 'sulky');
  assert.equal(a.update(1, c.getState(), body('idle')).poseWeights.sulky, 1);
  assert.equal(a.setPolicy('hold_arm', { defaultExpression: 'serious', allowedExpressions: ['serious'], recommendedExpressions: ['serious'] }), true);
  assert.equal(a.update(1, c.getState(), body('hold_arm')).effectiveExpression, 'serious');
  assert.equal(a.update(1, c.getState(), body('idle')).poseWeights.sulky, 1);
  const event = parsePerformanceEvent('{"expression":"sulky"}');
  assert.deepEqual(event, { expression: 'sulky' });
  assert.throws(() => validatePerformanceRequest(event, { supportedExpressions: ['neutral'], supportedPostures: ['idle'], posture: 'idle', canSelectExpression: () => true }), /尚未提供/);
});
