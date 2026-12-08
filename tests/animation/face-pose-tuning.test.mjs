import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDoubtRuntimePose, DOUBT_EYE_TUNING, DOUBT_MOUTH_BONES } from '../../src/animation/face-pose-tuning.js';
const eyeNames = ['eyeEnd_01', 'eyeEnd', 'eye_All', 'eye', 'eyeconner_inn', 'eyeconner_out', 'eyedn_M', 'eyedn_inn', 'eyedn_out', 'eyeup_M', 'eyeup_inn', 'eyeup_out', 'orbit', 'socketUpper'].flatMap(n => [`${n}_L`, `${n}_R`]);
const browNames = ['brow_M', 'brow_Inn_L', 'brow_Inn_R', 'brow_Mid_L', 'brow_Mid_R', 'brow_Out_L', 'brow_Out_R', 'eyebrow_Inn_L', 'eyebrow_Inn_R', 'eyebrow_Mid_L', 'eyebrow_Mid_R', 'eyebrow_Out_L', 'eyebrow_Out_R'];
const protectedNames = ['brow_M', 'brow_Inn_L', 'eyebrow_Mid_L', 'eyebrow_Mid_R', 'joint_face', 'nosemid_M', 'nosetip_M', 'lipConner_L', 'lipConner_R', 'lipUpper_M', 'lipLower_M', 'Head_M', 'eyeUnknown_L'];
const axis = new THREE.Vector3(-1, 2, 3).normalize();
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-11, `${a} != ${b}`);
const snapshot = pose => [...pose].map(([n, t]) => [n, t.position.toArray(), t.quaternion.toArray(), t.scale.toArray()]);
function qdistance(a, b) { const x = a.toArray(), y = b.toArray(); return Math.min(Math.hypot(...x.map((v, i) => v - y[i])), Math.hypot(...x.map((v, i) => v + y[i]))); }
function fixture(names = [...eyeNames, ...protectedNames], angle = 0.85) {
  const neutral = new Map(), source = new Map();
  for (const name of names) {
    const n = { position: new THREE.Vector3(.13, -.4, .6), quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 2, -1).normalize(), .37), scale: new THREE.Vector3(.9, 1.1, 1.3) };
    neutral.set(name, n); source.set(name, { position: n.position.clone().add(new THREE.Vector3(.012, -.008, .02)), quaternion: n.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)), scale: n.scale.clone().add(new THREE.Vector3(.2, -.15, .3)) });
  }
  return { neutral, source };
}
test('Web-only immutable calibration is not original game weighting', () => {
  assert.equal(DOUBT_EYE_TUNING.kind, 'web-runtime-only'); assert.equal(DOUBT_EYE_TUNING.reference, 'neutral');
  assert.deepEqual(DOUBT_EYE_TUNING.retainedDelta, { L: 1.25, R: .25 });
  assert.deepEqual(DOUBT_EYE_TUNING.browDelta, { L: 1.10, M: 1.40, R: 2.70 });
  assert.deepEqual(DOUBT_EYE_TUNING.mouthBlend, { sourcePose: 'trouble', weight: .70 });
  assert.ok(Object.isFrozen(DOUBT_EYE_TUNING)); assert.ok(Object.isFrozen(DOUBT_EYE_TUNING.retainedDelta));
  assert.ok(Object.isFrozen(DOUBT_EYE_TUNING.browDelta)); assert.ok(Object.isFrozen(DOUBT_EYE_TUNING.mouthBlend));
});
test('all 28 sided eye TRS retain the correct neutral-relative fractions', () => {
  const { neutral, source } = fixture(eyeNames, .6), result = createDoubtRuntimePose(neutral, source, new Set(eyeNames));
  assert.equal(result.size, 28); assert.notEqual(result, source);
  for (const [name, t] of result) {
    const w = name.endsWith('_L') ? 1.25 : .25, n = neutral.get(name), s = source.get(name);
    for (const p of ['position', 'scale']) for (const k of ['x', 'y', 'z']) near(t[p][k], n[p][k] + w * (s[p][k] - n[p][k]));
    near(qdistance(t.quaternion, n.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, .6 * w))), 0); near(t.quaternion.length(), 1);
  }
});
test('exact region and manifest intersection preserve brows mouth roots body and unselected eyes', () => {
  const { neutral, source } = fixture(), allowed = new Set(['eyeup_M_L', 'orbit_R', ...protectedNames]);
  const result = createDoubtRuntimePose(neutral, source, allowed), before = new Map(snapshot(source).map(x => [x[0], x])), after = new Map(snapshot(result).map(x => [x[0], x]));
  for (const name of source.keys()) if (!['eyeup_M_L', 'orbit_R'].includes(name)) assert.deepEqual(after.get(name), before.get(name));
  assert.deepEqual(snapshot(createDoubtRuntimePose(neutral, source, new Set())), snapshot(source));
});
test('brow and mouth calibration applies when faceNames and mouthPose are supplied while preserving shared roots', () => {
  const allNames = [...new Set([...eyeNames, ...browNames, ...DOUBT_MOUTH_BONES, 'joint_face', 'nosemid_M', 'nosetip_M', 'chhek_L'])];
  const { neutral, source } = fixture(allNames, .35);
  const { source: trouble } = fixture(allNames, .5);
  const result = createDoubtRuntimePose(neutral, source, new Set(eyeNames), { faceNames: new Set(allNames), mouthPose: trouble });
  for (const name of browNames) {
    const w = name.endsWith('_L') ? 1.10 : name.endsWith('_R') ? 2.70 : 1.40;
    const n = neutral.get(name), s = source.get(name), t = result.get(name);
    for (const p of ['position', 'scale']) for (const k of ['x', 'y', 'z']) near(t[p][k], n[p][k] + w * (s[p][k] - n[p][k]));
    near(qdistance(t.quaternion, n.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, .35 * w))), 0);
  }
  for (const name of DOUBT_MOUTH_BONES) {
    const w = .70, n = neutral.get(name), m = trouble.get(name), t = result.get(name);
    for (const p of ['position', 'scale']) for (const k of ['x', 'y', 'z']) near(t[p][k], n[p][k] + w * (m[p][k] - n[p][k]));
    near(qdistance(t.quaternion, n.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, .5 * w))), 0);
  }
  for (const rootName of ['joint_face', 'nosemid_M', 'nosetip_M', 'chhek_L']) {
    assert.deepEqual(result.get(rootName).position.toArray(), source.get(rootName).position.toArray());
  }
});
test('inputs stay immutable and repeated calls do not accumulate or share tuned TRS', () => {
  const { neutral, source } = fixture(), nb = snapshot(neutral), sb = snapshot(source), mask = new Set(eyeNames);
  const first = createDoubtRuntimePose(neutral, source, mask), expected = snapshot(first);
  for (let i = 0; i < 12; i++) {
    const next = createDoubtRuntimePose(neutral, source, mask); assert.deepEqual(snapshot(next), expected);
    for (const name of eyeNames) for (const p of ['position', 'quaternion', 'scale']) { assert.notEqual(next.get(name)[p], source.get(name)[p]); assert.notEqual(next.get(name)[p], neutral.get(name)[p]); assert.notEqual(next.get(name)[p], first.get(name)[p]); }
    next.get('eyeup_M_L').position.set(99, 98, 97); next.get('eyeup_M_L').quaternion.identity(); next.get('eyeup_M_L').scale.set(9, 8, 7);
    assert.deepEqual(snapshot(neutral), nb); assert.deepEqual(snapshot(source), sb); assert.deepEqual(snapshot(first), expected);
  }
});
test('shortest quaternion arc crosses 180 degrees with equivalent signs unchanged', () => {
  const y = new THREE.Vector3(0, 1, 0), r = Math.PI / 180;
  for (const side of ['L', 'R']) for (const sign of [1, -1]) {
    const name = `eyeup_M_${side}`, w = side === 'L' ? 1.25 : .25, { neutral, source } = fixture([name]);
    neutral.get(name).quaternion.setFromAxisAngle(y, 170 * r); const q = source.get(name).quaternion.setFromAxisAngle(y, -170 * r); q.set(q.x * sign, q.y * sign, q.z * sign, q.w * sign);
    const actual = createDoubtRuntimePose(neutral, source, new Set([name])).get(name).quaternion;
    near(qdistance(actual, new THREE.Quaternion().setFromAxisAngle(y, (170 + 20 * w) * r)), 0); near(actual.length(), 1);
  }
});
test('large angles use spherical fractions rather than normalized linear quaternion interpolation', () => {
  const angle = 80 * Math.PI / 180, { neutral, source } = fixture(['eyeup_M_L', 'eyeup_M_R'], angle), result = createDoubtRuntimePose(neutral, source, new Set(source.keys()));
  for (const [name, t] of result) {
    const w = name.endsWith('_L') ? 1.25 : .25, n = neutral.get(name).quaternion, s = source.get(name).quaternion;
    near(qdistance(t.quaternion, n.clone().multiply(new THREE.Quaternion().setFromAxisAngle(axis, angle * w))), 0); near(t.quaternion.length(), 1);
    const a = n.toArray(), b = s.toArray(), nl = new THREE.Quaternion().fromArray(a.map((v, i) => v * (1 - w) + b[i] * w)).normalize(); assert.ok(qdistance(t.quaternion, nl) > 1e-3);
  }
});
test('zero delta does not shrink baseline; missing selected neutral fails without mutations', () => {
  const { neutral, source } = fixture(['eyeup_M_L', 'lipUpper_M']); const n = neutral.get('eyeup_M_L');
  source.set('eyeup_M_L', { position: n.position.clone(), quaternion: n.quaternion.clone(), scale: n.scale.clone() });
  const mask = new Set(['eyeup_M_L', 'eyeup_M_R']), result = createDoubtRuntimePose(neutral, source, mask);
  assert.deepEqual(result.get('eyeup_M_L').position.toArray(), n.position.toArray()); assert.deepEqual(result.get('eyeup_M_L').scale.toArray(), n.scale.toArray()); assert.equal(result.has('eyeup_M_R'), false);
  neutral.delete('eyeup_M_L'); const before = snapshot(source); assert.throws(() => createDoubtRuntimePose(neutral, source, mask), /missing its neutral reference/); assert.deepEqual(snapshot(source), before);
});
