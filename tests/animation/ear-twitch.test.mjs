import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createEarTwitch, sampleEarTwitch, EAR_TWITCH_BONES, EAR_TWITCH_TUNING, EAR_TWITCH_MODEL_SHA256 } from '../../src/animation/ear-twitch.js';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { parsePerformanceEvent, dispatchPerformanceEvent, validatePerformanceRequest } from '../../src/animation/performance-event.js';
import { EXPRESSION_IDS, POSE_IDS } from '../../src/animation/expression-controller.js';
import { POSTURE_IDS } from '../../src/animation/posture-controller.js';

const near = (a, b, epsilon = 1e-12) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);
function rig() {
  const root = new THREE.Group();
  const head = new THREE.Bone(); head.name = 'Head_M'; root.add(head);
  const names = [...EAR_TWITCH_BONES, 'joint_face', 'Earlace_00_JNT', 'Hair_00', 'Wrist_L'];
  const nodes = names.map((name, i) => {
    const bone = new THREE.Bone(); bone.name = name; head.add(bone);
    bone.position.set(.03 + i / 10, .02, .01);
    bone.quaternion.setFromEuler(new THREE.Euler(.1, i / 5, -.03));
    return bone;
  });
  const options = { root, modelSha256: EAR_TWITCH_MODEL_SHA256, faceBoneNames: ['joint_face'] };
  return { root, head, nodes, options, ears: nodes.slice(0, 2), gesture: createEarTwitch(options) };
}
const trs = node => ({ position: node.position.toArray(), quaternion: node.quaternion.toArray(), scale: node.scale.toArray() });
const snapshot = f => Object.fromEntries([f.head, ...f.nodes].map(n => [n.name, trs(n)]));

test('ear twitch is a one-shot gesture, never a sustained face or body posture', () => {
  assert.equal(EXPRESSION_IDS.includes('ear_twitch'), false);
  assert.equal(POSE_IDS.includes('ear_twitch'), false);
  assert.equal(POSTURE_IDS.includes('ear_twitch'), false);
  assert.deepEqual(EAR_TWITCH_BONES, ['EarL_00_JNT', 'EarR_00_JNT']);
  assert.equal(EAR_TWITCH_TUNING.kind, 'web-additive-ear-gesture');
});

test('capture restores both native ears and clears interrupted held offsets immediately', () => {
  const f = rig(), baseline = snapshot(f), initial = f.gesture.getState();
  for (const pose of ['ear_asymmetric', 'ear_twitch']) {
    assert.ok(f.gesture.setHeld(pose));
    f.gesture.update(.15);
    assert.notDeepEqual(snapshot(f), baseline);
    f.gesture.resetForCapture();
    assert.deepEqual(snapshot(f), baseline);
    f.gesture.update(.3);
    assert.deepEqual(f.gesture.getState(), initial);
    assert.deepEqual(snapshot(f), baseline);
  }
});

test('asymmetric ears hold opposite signed offsets and share the live twitch lock', () => {
  const { gesture } = rig();
  assert.ok(gesture.setHeld('ear_asymmetric')); gesture.update(.30);
  assert.equal(gesture.getState().offsets.left, .7);
  assert.ok(gesture.getState().offsets.right < 0);
  assert.equal(gesture.trigger(), false);
  assert.ok(gesture.setHeld(null)); gesture.update(.30);
  assert.deepEqual(gesture.getState().offsets, { left: 0, right: 0 });
  assert.ok(gesture.trigger()); assert.equal(gesture.setHeld('ear_asymmetric'), false);
});

test('rhythmic pulse keeps small signed bounds and has a complete smooth handoff', () => {
  const up = .5 * (.25 + Math.asin(.2) / (2 * Math.PI)), down = up + .25;
  assert.equal(EAR_TWITCH_TUNING.duration, 1.82);
  assert.equal(EAR_TWITCH_TUNING.profile, 'active-rhythmic-soft-end-v5');
  assert.equal(EAR_TWITCH_TUNING.period, .5); assert.equal(EAR_TWITCH_TUNING.cycles, 3);
  near(EAR_TWITCH_TUNING.duration, EAR_TWITCH_TUNING.settleStart + EAR_TWITCH_TUNING.settleDuration + EAR_TWITCH_TUNING.rightDelay);
  near(EAR_TWITCH_TUNING.period * EAR_TWITCH_TUNING.cycles, EAR_TWITCH_TUNING.settleStart + EAR_TWITCH_TUNING.settleDuration / 2);
  for (const t of [undefined, null, NaN, Infinity, -1, 0, EAR_TWITCH_TUNING.duration, 5]) assert.deepEqual(sampleEarTwitch(t), { left: 0, right: 0 });
  near(sampleEarTwitch(up).left, .75); near(sampleEarTwitch(down).left, -.5);
  near(sampleEarTwitch(up).left * EAR_TWITCH_TUNING.liftRadians, 9.6 * Math.PI / 180);
  near(sampleEarTwitch(down).left * EAR_TWITCH_TUNING.liftRadians, -6.4 * Math.PI / 180);
  near(EAR_TWITCH_TUNING.foldRadians, 1.6 * Math.PI / 180);
  near(sampleEarTwitch(up + .02).right, .72); near(sampleEarTwitch(down + .02).right, -.48);
  assert.equal(sampleEarTwitch(.01).right, 0);
  for (let t = 0; t < 1.85; t += .0005) {
    const a = sampleEarTwitch(t), b = sampleEarTwitch(t + .0005);
    for (const key of ['left', 'right']) {
      assert.ok(a[key] >= -.5 - 1e-12 && a[key] <= .75 + 1e-12, 'Up/down range must not grow with speed');
      assert.ok(Math.abs(a[key] - b[key]) < .006, 'Continuous motion without discontinuous kicks');
    }
  }
  for (const end of [0, .12, 1.20, 1.80, 1.82]) for (let power = 4; power <= 14; power++) {
    for (const sign of [-1, 1]) for (const value of Object.values(sampleEarTwitch(end + sign * 10 ** -power))) {
      assert.ok(value >= -.5 - 1e-12 && value <= .75 + 1e-12, 'Eased boundaries cannot overshoot the intended bounds');
    }
  }
  for (const t of [0, 1.82]) for (const key of ['left', 'right']) {
    assert.ok(Math.abs(sampleEarTwitch(t - 1e-6)[key]) < 1e-8);
    assert.ok(Math.abs(sampleEarTwitch(t + 1e-6)[key]) < 1e-8);
  }
});

test('three small beats keep their extrema; only the final half-beat slows down', () => {
  const up = .5 * (.25 + Math.asin(.2) / (2 * Math.PI)), down = up + .25;
  // Invert an independent integral form of the outgoing clock for its last trough.
  let lo = 1.2, hi = 1.8;
  for (let i = 0; i < 60; i++) {
    const time = (lo + hi) / 2, u = (time - 1.2) / .6;
    const phase = 1.2 + .6 * (u - 2.5*u**4 + 3*u**5 - u**6);
    if (phase < down + 1) lo = time; else hi = time;
  }
  const finalDown = (lo + hi) / 2;
  assert.ok(finalDown > down + 1 && finalDown < 1.45);
  for (const [side, delay, gain] of [['left', 0, 1], ['right', .02, .96]]) {
    for (let beat = 0; beat < 3; beat++) {
      const peak = up + beat * .5 + delay, trough = (beat === 2 ? finalDown : down + beat * .5) + delay;
      near(sampleEarTwitch(peak)[side], .75 * gain);
      near(sampleEarTwitch(trough)[side], -.5 * gain);
      for (const offset of [-.01, .01]) {
        assert.ok(sampleEarTwitch(peak + offset)[side] < (.75 - .001) * gain, 'No flat upper hold');
        assert.ok(sampleEarTwitch(trough + offset)[side] > (-.5 + .001) * gain, 'No flat lower hold');
      }
      for (let t = .12; t < .40 && t + beat * .5 <= 1.20; t += .01) near(sampleEarTwitch(t + delay + beat * .5)[side], sampleEarTwitch(t + delay)[side]);
    }
    const lobes = [];
    for (let t = 0; t <= 1.85; t += .001) {
      const value = sampleEarTwitch(t)[side];
      if (Math.abs(value) < 1e-8) continue;
      if (lobes.at(-1) !== Math.sign(value)) lobes.push(Math.sign(value));
    }
    assert.deepEqual(lobes, [1, -1, 1, -1, 1, -1], 'No added rebound or fourth beat');
  }
  assert.ok(sampleEarTwitch(.02).left < .01, 'The start remains eased rather than an impact');
  assert.ok(sampleEarTwitch(1.60).left < -.05, 'The tail really keeps moving, not just an extended busy flag');
  assert.ok(sampleEarTwitch(1.70).left < -1e-4 && sampleEarTwitch(1.70).left > -.02);
});

test('the first 1.20s are unchanged and the settle join/end match position, velocity and acceleration', () => {
  const oldPrefix = time => {
    if (time <= 0) return 0;
    const x = Math.min(1, time / .12), envelope = x*x*x*(10 - 15*x + 6*x*x);
    return (.125 + .625 * Math.sin(4*Math.PI*time - Math.asin(.2))) * envelope;
  };
  for (let i = 0; i <= 1200; i++) {
    const t = i / 1000, actual = sampleEarTwitch(t);
    near(actual.left, oldPrefix(t)); near(actual.right, oldPrefix(t - .02) * .96);
  }
  const h = 1e-4;
  for (const [side, delay] of [['left', 0], ['right', .02]]) {
    const f = time => sampleEarTwitch(time)[side];
    for (const boundary of [1.2 + delay, 1.8 + delay]) {
      const v0 = (f(boundary) - f(boundary - h)) / h, v1 = (f(boundary + h) - f(boundary)) / h;
      const a0 = (f(boundary) - 2*f(boundary-h) + f(boundary-2*h)) / (h*h);
      const a1 = (f(boundary+2*h) - 2*f(boundary+h) + f(boundary)) / (h*h);
      near(v0, v1, .02); near(a0, a1, .3);
    }
    const end = 1.8 + delay;
    assert.ok(Math.abs((f(end) - f(end-h))/h) < 1e-5, 'No residual additive velocity at handoff');
  }
});

test('final return decelerates progressively without overshoot or an abrupt last-frame brake', () => {
  const h = 1e-5, speed = (time, side) => (sampleEarTwitch(time+h)[side] - sampleEarTwitch(time-h)[side]) / (2*h) * 12.8;
  for (const side of ['left', 'right']) {
    let priorPosition = -Infinity;
    for (let t = 1.45; t <= 1.83; t += .002) {
      const value = sampleEarTwitch(t)[side];
      assert.ok(value >= priorPosition - 1e-12 && value <= 1e-12, 'Single smooth approach to the current idle pose');
      assert.ok(speed(t, side) < 40, 'No fast snap-back after the final downbeat');
      priorPosition = value;
    }
    let priorSpeed = Infinity;
    for (let t = 1.55; t <= 1.83; t += .01) {
      const v = speed(t, side);
      assert.ok(v >= -1e-6 && v <= priorSpeed + 1e-5, 'Return velocity must taper towards zero');
      priorSpeed = v;
    }
  }
});

test('10–144fps handoffs, pause and repeat triggers cannot snap or truncate the settling tail', () => {
  for (const fps of [10, 15, 24, 30, 60, 144]) for (const phase of [0, .23, .67, .95]) {
    const f = rig(), baseline = snapshot(f); f.gesture.trigger(); f.gesture.update(phase / fps);
    let sawSettle = false;
    while (f.gesture.getState().active) {
      const before = f.gesture.getState(), quaternions = f.ears.map(ear => ear.quaternion.clone());
      if (before.settling) {
        sawSettle = true; const bones = snapshot(f);
        f.gesture.update(0); assert.deepEqual(snapshot(f), bones); assert.deepEqual(f.gesture.getState(), before);
        assert.equal(f.gesture.trigger(), false);
      }
      f.gesture.update(1 / fps);
      if (!f.gesture.getState().active) {
        for (const [i, ear] of f.ears.entries()) assert.ok(quaternions[i].angleTo(ear.quaternion) * 180 / Math.PI < (fps === 10 ? .13 : .035), 'Last displayed offset must already be imperceptible');
      }
    }
    assert.equal(sawSettle, true); assert.equal(f.gesture.getState().settling, false);
    assert.deepEqual(snapshot(f), baseline);
  }
});

test('negative phases actually lower both ear tips in the original mirrored rig bases', () => {
  const f = rig();
  // Source ear bases; Head_M X/Y/Z point up/forward/right in the neutral rig.
  f.head.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
  f.ears[0].quaternion.fromArray([.1033721343, -.6247434616, -.0705558881, .7707344890]).normalize();
  f.ears[1].quaternion.fromArray([-.1033721417, .6247434020, -.0705558807, .7707345486]).normalize();
  const tips = () => f.ears.map(ear => ear.localToWorld(new THREE.Vector3(.05, 0, 0)).y);
  const baseline = snapshot(f), y0 = tips();
  f.gesture.trigger(); f.gesture.update(.15);
  tips().forEach((y, i) => assert.ok(y > y0[i] + .004, 'First rhythmic stroke raises each ear'));
  f.gesture.update(.25); // t=.40: both ears are below idle on the first downbeat.
  tips().forEach((y, i) => assert.ok(y < y0[i] - .004, 'Downward stroke lowers each ear, not just its label'));
  f.gesture.update(2); assert.deepEqual(snapshot(f), baseline);
});

test('held ears fade in, reverse from the displayed offset, and release exactly to native', () => {
  const f = rig(), before = snapshot(f), e = f.gesture;
  const up = sampleEarTwitch(.15);
  assert.ok(e.setHeld('ear_up')); e.update(0);
  assert.deepEqual(snapshot(f), before); assert.ok(e.heldTransitioning);
  e.update(.15); near(e.getState().offsets.left, up.left / 2);
  const mid = snapshot(f), offsets = e.getState().offsets;
  assert.ok(e.setHeld('ear_down')); e.update(0); assert.deepEqual(snapshot(f), mid);
  e.update(.15); const midwayDown = e.getState().offsets.left;
  assert.ok(e.setHeld('ear_down')); // Changing only the base face does not restart the ear clock.
  e.update(.15); assert.equal(e.heldTransitioning, false);
  const down = e.getState().offsets;
  assert.ok(down.left < 0 && down.right < 0);
  near(midwayDown, (offsets.left + down.left) / 2);
  assert.ok(e.setHeld(null)); e.update(.15); near(e.getState().offsets.right, down.right / 2);
  e.update(.16); assert.deepEqual(snapshot(f), before); assert.equal(e.heldTransitioning, false);
});

test('a live ear gesture can take over a releasing hold without snapping or stacking', () => {
  const { gesture: e } = rig(); e.setHeld('ear_up'); e.update(.4);
  assert.equal(e.trigger(), false); e.setHeld(null); assert.ok(e.trigger());
  e.update(0); assert.deepEqual(e.getState().offsets, sampleEarTwitch(.15));
  e.update(.1); const remaining = 1 - (1/3)**2 * (3 - 2/3);
  near(e.getState().offsets.left, sampleEarTwitch(.15).left * remaining + sampleEarTwitch(.1).left * (1 - remaining));
  e.update(.3); assert.deepEqual(e.getState().offsets, sampleEarTwitch(.4));
});

test('inactive frames and a just-triggered zero-time frame do not touch a transform', () => {
  const f = rig(), before = snapshot(f);
  assert.equal(f.gesture.available, true);
  for (const t of [0, .01, 100]) { f.gesture.restore(); f.gesture.update(t); }
  assert.deepEqual(snapshot(f), before);
  assert.equal(f.gesture.trigger(), true); f.gesture.update(0);
  assert.deepEqual(snapshot(f), before);
  assert.equal(f.gesture.getState().count, 1);
});

test('rapid trigger requests never stack, restart or extend the gesture', () => {
  const { gesture } = rig();
  gesture.trigger(); gesture.update(.11);
  const before = gesture.getState();
  for (let i = 0; i < 50; i++) assert.equal(gesture.trigger(), false);
  assert.deepEqual(gesture.getState(), before);
  gesture.update(EAR_TWITCH_TUNING.duration); assert.equal(gesture.getState().active, false);
  assert.equal(gesture.getState().time, null);
  assert.equal(gesture.trigger(), true); assert.equal(gesture.getState().count, 2);
});

test('zero-time and invalid deltas freeze a live gesture; resumption has no catch-up', () => {
  const f = rig(); f.gesture.trigger(); f.gesture.update(.1);
  const state = f.gesture.getState(), bones = snapshot(f);
  for (const dt of [0, -1, Infinity, NaN, undefined]) for (let i = 0; i < 20; i++) {
    f.gesture.update(dt); assert.deepEqual(f.gesture.getState(), state); assert.deepEqual(snapshot(f), bones);
  }
  f.gesture.update(.02); near(f.gesture.getState().time, .12);
});

test('only two ear quaternions change on both upward and downward strokes; all other channels stay untouched', () => {
  for (const time of [.15, .40, .65, .90, 1.15, 1.40]) {
    const f = rig(), before = snapshot(f);
    f.gesture.trigger(); f.gesture.update(time);
    const after = snapshot(f), weights = sampleEarTwitch(time);
    for (const [name, a] of Object.entries(after)) {
      const b = before[name], i = EAR_TWITCH_BONES.indexOf(name);
      if (i < 0) { assert.deepEqual(a, b); continue; }
      assert.deepEqual(a.position, b.position); assert.deepEqual(a.scale, b.scale);
      const weight = i ? weights.right : weights.left;
      const expected = new THREE.Quaternion().fromArray(b.quaternion)
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i ? -1 : 1) * weight * 12.8 * Math.PI / 180))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.abs(weight) * 1.6 * Math.PI / 180)).normalize();
      a.quaternion.forEach((v, j) => near(v, expected.toArray()[j]));
      assert.notDeepEqual(a.quaternion, b.quaternion);
    }
    f.gesture.restore(); assert.deepEqual(snapshot(f), before);
  }
});

test('restoration tracks the latest native body pose, never a stale trigger-time snapshot', () => {
  const f = rig(); f.gesture.trigger(); f.gesture.update(.1);
  for (let frame = 0; frame < 180; frame++) {
    f.gesture.restore();
    f.ears.forEach((ear, i) => ear.quaternion.setFromEuler(new THREE.Euler(frame / 200, i, -.04)));
    const source = snapshot(f);
    f.gesture.update(1 / 60); f.gesture.restore();
    assert.deepEqual(snapshot(f), source);
  }
  assert.equal(f.gesture.getState().active, false);
});

function bodyFixture() {
  const f = rig();
  const clip = (name, angle) => new THREE.AnimationClip(name, 1, [f.head, ...f.nodes].flatMap((node, i) => [
    new THREE.QuaternionKeyframeTrack(`${node.name}.quaternion`, [0, .5, 1], [0, angle, 0].flatMap(a => new THREE.Quaternion().setFromEuler(new THREE.Euler(a, i / 20, 0)).toArray())),
    new THREE.VectorKeyframeTrack(`${node.name}.position`, [0, 1], [...node.position.toArray(), ...node.position.toArray()]),
  ]));
  const manifest = { faceBoneNames: ['joint_face'], animations: { idle: 'idle', postures: { pray: { enter: 'enter', hold: 'hold', exit: 'exit' } } } };
  return { ...f, body: createBodyAnimator(f.root, [clip('idle', .2), clip('enter', .4), clip('hold', .1), clip('exit', .3)], manifest) };
}

test('ear overlay cannot contaminate body transition snapshots, including paused and interrupted switches', () => {
  const live = bodyFixture(), control = bodyFixture();
  live.gesture.trigger();
  for (let frame = 0; frame < 230; frame++) {
    if ([8, 20, 50, 90, 125].includes(frame)) {
      const posture = [8, 50].includes(frame) ? 'pray' : 'idle';
      live.body.setPosture(posture); control.body.setPosture(posture);
    }
    const dt = frame === 8 || frame === 90 ? 0 : 1 / 60;
    live.gesture.restore(); live.body.update(dt); control.body.update(dt);
    assert.deepEqual(snapshot(live), snapshot(control), `Clean underlying body at frame ${frame}`);
    live.gesture.update(dt);
    if (!live.gesture.getState().active) assert.deepEqual(snapshot(live), snapshot(control));
  }
});

test('absolute phase is consistent across frame rates and long deltas recover exactly', () => {
  const results = [];
  for (const steps of [1, 30, 60, 144]) {
    const f = rig(), before = snapshot(f); f.gesture.trigger();
    for (let i = 0; i < steps; i++) f.gesture.update(.73 / steps);
    results.push(f.gesture.getState().offsets);
    f.gesture.update(100); assert.deepEqual(snapshot(f), before);
  }
  for (const a of results) for (const key of ['left', 'right']) near(a[key], results[0][key]);
});

test('bad identity, missing/duplicate/misparented ears or a face-mask overlap disable only the optional gesture', () => {
  for (const fault of ['hash', 'missing', 'duplicate', 'parent', 'face', 'notBone']) {
    const f = rig();
    if (fault === 'hash') f.options.modelSha256 = '0'.repeat(64);
    if (fault === 'missing') f.ears[1].removeFromParent();
    if (fault === 'duplicate') { const b = new THREE.Bone(); b.name = EAR_TWITCH_BONES[0]; f.head.add(b); }
    if (fault === 'parent') f.root.add(f.ears[0]);
    if (fault === 'face') f.options.faceBoneNames.push(EAR_TWITCH_BONES[0]);
    if (fault === 'notBone') f.ears[0].isBone = false;
    const gesture = createEarTwitch(f.options), before = snapshot(f);
    assert.equal(gesture.available, false); assert.ok(gesture.getState().reason);
    assert.equal(gesture.trigger(), false); gesture.update(.2); gesture.restore();
    assert.deepEqual(snapshot(f), before); assert.equal(gesture.getState().count, 0);
  }
});

test('dispose restores the underlying pose, cancels playback and rejects future triggers', () => {
  const f = rig(), before = snapshot(f); f.gesture.trigger(); f.gesture.update(.1);
  f.gesture.dispose(); f.gesture.dispose(); assert.deepEqual(snapshot(f), before);
  assert.equal(f.gesture.available, false); assert.equal(f.gesture.trigger(), false);
  assert.equal(f.gesture.getState().active, false); f.gesture.update(1); assert.deepEqual(snapshot(f), before);
});

test('ear-twitch event is whitelist-only, supports gesture-only/combined requests and dispatches once', () => {
  const calls = [], handlers = { triggerEarTwitch: () => calls.push('ear'), setExpression: id => calls.push(id), setPosture: id => calls.push(id) };
  assert.deepEqual(parsePerformanceEvent('{"gesture":"ear_twitch"}'), { gesture: 'ear_twitch' });
  dispatchPerformanceEvent({ expression: 'sulky', posture: 'pray', gesture: 'ear_twitch' }, handlers);
  assert.deepEqual(calls, ['sulky', 'pray', 'ear']);
  assert.deepEqual(parsePerformanceEvent({ expression: 'ear_twitch' }), { expression: 'ear_twitch' }); // representative still, not playback
  for (const event of [{ gesture: 'earTwitch' }, { gesture: ['ear_twitch', 'wink'] }, { expression: 'ear_up,ear_twitch' }, { gesture: 'ear_twitch', duration: 4 }]) {
    assert.throws(() => parsePerformanceEvent(event));
  }
});

test('missing handler or unavailable rig rejects a combined event before any mutation', () => {
  const calls = [], event = { expression: 'sulky', posture: 'idle', gesture: 'ear_twitch' };
  const handlers = { setExpression: id => calls.push(id), setPosture: id => calls.push(id) };
  assert.throws(() => dispatchPerformanceEvent(event, handlers), /triggerEarTwitch/);
  const context = { supportedExpressions: ['sulky'], supportedPostures: ['idle', 'pray'], posture: 'idle', canSelectExpression: () => true };
  assert.throws(() => dispatchPerformanceEvent(event, { ...handlers, triggerEarTwitch: () => calls.push('ear'), validateEvent: e => validatePerformanceRequest(e, context) }), /抖耳朵/);
  assert.deepEqual(calls, []);
  assert.deepEqual(validatePerformanceRequest({ ...event, posture: 'pray' }, { ...context, earTwitchAvailable: true }), { ...event, posture: 'pray' });
});
