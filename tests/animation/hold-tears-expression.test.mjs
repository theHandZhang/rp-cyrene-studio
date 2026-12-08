import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { ExpressionController, EXPRESSION_IDS, POSE_IDS, WINK_TIMING } from '../../src/animation/expression-controller.js';
import { HOLD_TEARS_TUNING } from '../../src/animation/hold-tears-expression.js';
import { prepareAnimation } from '../../src/animation/prepare-animation.js';
import { RawAnimationGLB, mixFacePoses, poseError } from '../../scripts/lib/animation-oracle.mjs';

const sha = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
const verified = { modelSha256: sha, librarySha256: '32bfa5be682b02f01cb1c6f828e160e45080698709372670cf008644c2cc86b9' };
const clipsById = { neutral: 'face_neutral', sad: 'face_sad', aggrieved: 'face_aggrieved', trouble: 'face_trouble',
  gentle: 'face_gentle', happy: 'face_happy', closed_smile: 'face_closed_smile', sleepy: 'face_sleepy',
  surprise: 'face_surprise', wink: 'face_wink', blinkClosed: 'face_blink_closed' };
const pair = (...stems) => stems.flatMap(n => [`${n}_L`, `${n}_R`]);
const eyes = pair('eye_All', 'eye', 'eyeEnd', 'eyeEnd_01', 'eyeconner_inn', 'eyeconner_out', 'eyedn_inn', 'eyedn_M', 'eyedn_out', 'eyeup_inn', 'eyeup_M', 'eyeup_out', 'orbit', 'socketUpper');
const face = [...eyes, 'joint_face', 'brow_M', ...pair('brow_Inn', 'brow_Mid', 'brow_Out', 'eyebrow_Inn', 'eyebrow_Mid', 'eyebrow_Out', 'chhek'),
  'DownTeeth', 'UpTeeth', 'JawdnEnd_M', ...pair('lipConner', 'lipUpper_00', 'lipLower_00', 'lipUpper_01', 'lipLower_01', 'mouthUpper_01', 'mouthUpper_02', 'mouthUpper_03'),
  'lipUpper_M', 'lipLower_M', 'mouthLower_M', 'nosemid_M', 'nosetip_M', 'tongue_01', 'tongue_02', 'tongue_03', 'tongue_04'];
const closePose = (actual, expected) => assert.ok(poseError(actual, expected) < 2e-7);
const subset = (sample, names) => Object.fromEntries(names.map(n => [n, sample[n]]));
function addSkin(root, bones) {
  const mesh = new THREE.SkinnedMesh(); root.add(mesh); mesh.bind(new THREE.Skeleton(bones)); return mesh;
}
function synthetic() {
  const root = new THREE.Group(), nodes = new Map();
  for (const n of ['Head_M', 'joint_skin_GRP', ...face]) { const b = new THREE.Bone(); b.name = n; nodes.set(n, b); }
  for (const [n, b] of nodes) {
    const side = n.at(-1);
    const parent = n === 'Head_M' ? null : n === 'joint_skin_GRP' ? 'Head_M' : n === 'joint_face' ? 'joint_skin_GRP'
      : n.startsWith('eyeEnd_01') ? `eyeEnd_${side}` : n.startsWith('eyeEnd_') ? `eye_${side}`
        : /^(eye_[LR]$|eyeconner_|eyeup_|eyedn_)/u.test(n) ? `eye_All_${side}`
          : /^tongue_0[234]$/u.test(n) ? 'tongue_0' + (Number(side) - 1) : 'joint_face';
    (nodes.get(parent) ?? root).add(b);
  }
  const mesh = addSkin(root, [...nodes.values()]);
  const data = Object.fromEntries(Object.keys(clipsById).map((id, i) => [id, Object.fromEntries(face.map((n, j) => [n, {
    position: [j * .001, i * .002 + .03, i * .0005], scale: [1 + i * .001, 1, 1],
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(.3, .4, .5).normalize(), i * .1 + j * .0006).toArray(),
  }]))]));
  return { root, mesh, ...fixture(root, data) };
}
function fixture(root, data) {
  const manifest = { faceBoneNames: [...face], eyeBoneNames: [...eyes], animations: { idle: 'idle', poses: { ...clipsById } } };
  const clips = [new THREE.AnimationClip('idle', 1, [new THREE.VectorKeyframeTrack('Head_M.position', [0, 1], [0, 0, 0, 0, .01, 0])]),
    ...Object.entries(clipsById).map(([id, name]) => new THREE.AnimationClip(name, 1, Object.entries(data[id]).flatMap(([bone, row]) => [
      new THREE.VectorKeyframeTrack(`${bone}.position`, [0], row.position), new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0], row.quaternion),
      new THREE.VectorKeyframeTrack(`${bone}.scale`, [0], row.scale),
    ])))];
  return { data, manifest, clips, prepare: options => prepareAnimation(root, clips, manifest, options) };
}
function pose(animation, id, overlays = {}) {
  animation.applyFace({ poseWeights: { [id]: 1 }, winkWeight: 0, blinkWeight: 0, ...overlays }); return animation.getFaceMotionSample(true);
}
function unavailable(a) {
  assert.ok(!a.supportedExpressions.includes('hold_tears'));
  assert.equal(a.getFaceTargetErrors().hold_tears, undefined); assert.equal(a.diagnostics.facePoseTuning.hold_tears, undefined);
}

test('only an authenticated complete adult publishes this held Web face, never an exported clip', () => {
  const f = synthetic(); f.manifest.modelSha256 = sha; f.manifest.animations.poses.hold_tears = 'face_sad';
  assert.ok(EXPRESSION_IDS.includes('hold_tears') && POSE_IDS.includes('hold_tears'));
  for (const option of [undefined, {}, { modelSha256: null }, { modelSha256: '0'.repeat(64) }]) {
    const a = f.prepare(option); unavailable(a); assert.ok(a.supportedExpressions.includes('sad') && a.supportedExpressions.includes('aggrieved'));
  }
  const a = f.prepare({ modelSha256: sha }); assert.ok(a.supportedExpressions.includes('hold_tears'));
  assert.equal(a.diagnostics.facePoseTuning.hold_tears.kind, 'web-runtime-only'); assert.ok(Object.isFrozen(HOLD_TEARS_TUNING.brow));
  assert.equal(a.diagnostics.faceTrackCounts.hold_tears, undefined); assert.equal(a.getFaceReferenceErrors().hold_tears, undefined);
  pose(a, 'hold_tears'); assert.ok(Object.values(a.getFaceTargetErrors().hold_tears).every(v => v < 1e-7));
});

test('aliases, inherited neutral channels, wrong bone parent, eye mask holes, and lookalike unskinned rigs fail closed', () => {
  const offline = f => { const a = f.prepare({ modelSha256: sha }); unavailable(a); assert.ok(a.supportedExpressions.includes('neutral')); };
  for (const id of ['aggrieved', 'surprise', 'trouble']) {
    const f = synthetic(); delete f.manifest.animations.poses[id]; offline(f);
    const alias = synthetic(); alias.manifest.animations.poses[id] = 'face_sad'; offline(alias);
  }
  for (const [id, channel] of [['neutral', 'joint_face.scale'], ['aggrieved', 'eyebrow_Inn_R.quaternion'], ['surprise', 'eyeup_out_R.scale'],
    ['trouble', 'eyedn_M_R.position'], ['trouble', 'lipLower_M.scale'], ['blinkClosed', 'eyeup_M_L.position'], ['wink', 'eyeEnd_R.quaternion']]) {
    const f = synthetic(), clip = f.clips.find(c => c.name === clipsById[id]); clip.tracks = clip.tracks.filter(t => t.name !== channel); offline(f);
  }
  const eyesMissing = synthetic(); eyesMissing.manifest.eyeBoneNames = eyes.filter(n => n !== 'orbit_R'); offline(eyesMissing);
  const partial = synthetic(); partial.manifest.faceBoneNames = face.filter(n => n !== 'lipUpper_M'); offline(partial);
  const reparented = synthetic(); reparented.root.getObjectByName('eye_All_L').add(reparented.root.getObjectByName('eyedn_M_R')); offline(reparented);
  const unbound = synthetic(); unbound.root.remove(unbound.mesh); unbound.root.add(new THREE.SkinnedMesh()); offline(unbound);
  const duplicate = synthetic(); const prop = new THREE.Group(); prop.name = 'lipUpper_M'; duplicate.root.add(prop); offline(duplicate);
});

test('transitions, intensity and pause stay on the existing normalized face mixer; no native sources or body edits', () => {
  const f = synthetic(), source = f.clips.map(c => c.tracks.map(t => t.values.slice())), manifest = JSON.stringify(f.manifest);
  const a = f.prepare({ modelSha256: sha }), c = new ExpressionController(); c.setAutoBlink(false);
  const neutral = pose(a, 'neutral'), target = pose(a, 'hold_tears');
  const protectedNames = ['joint_face', 'JawdnEnd_M', 'DownTeeth', 'UpTeeth', 'nosemid_M', 'nosetip_M', 'tongue_01', 'tongue_02', 'tongue_03', 'tongue_04',
    ...pair('chhek', 'eye', 'eye_All', 'eyeEnd', 'eyeEnd_01', 'orbit', 'socketUpper', 'eyeconner_inn', 'eyeconner_out')];
  assert.deepEqual(subset(target, protectedNames), subset(neutral, protectedNames));
  c.setExpression('hold_tears'); c.update(.1); assert.ok(c.baseWeights.hold_tears > 0 && c.baseWeights.hold_tears < 1);
  c.setPaused(true); const frozen = c.getState(); c.update(5); assert.deepEqual(c.getState(), frozen); c.setPaused(false);
  for (const intensity of [1, .4, 0, 1]) {
    c.setIntensity(intensity); c.update(1); const s = c.getState(); assert.equal(s.blinkTimeScale, 1); assert.equal(s.blushWeight, 0);
    a.applyFace(s); closePose(a.getFaceMotionSample(true), mixFacePoses(neutral, target, intensity));
  }
  for (const id of ['aggrieved', 'sad', 'trouble', 'surprise', 'neutral']) closePose(pose(a, id), f.data[id]);
  assert.deepEqual(f.clips.map(c => c.tracks.map(t => t.values)), source); assert.equal(JSON.stringify(f.manifest), manifest);
  assert.deepEqual(f.root.getObjectByName('Head_M').position.toArray(), [0, 0, 0]);
});

test('Blink and held/live Wink own their normal eye masks and recover without disturbing the restrained lips or brows', () => {
  const f = synthetic(), a = f.prepare({ modelSha256: sha }), base = pose(a, 'hold_tears');
  for (const side of ['left', 'right']) {
    const changed = eyes.filter(n => n.endsWith(side === 'left' ? '_L' : '_R'));
    const state = { heldEyeWeights: { left: 0, right: 0, wink: 0, [side]: 1 } };
    closePose(pose(a, 'hold_tears', state), { ...base, ...subset(f.data.blinkClosed, changed) });
  }
  closePose(pose(a, 'hold_tears', { blinkWeight: 1 }), { ...base, ...subset(f.data.blinkClosed, eyes) });
  const c = new ExpressionController(); c.setAutoBlink(false); c.setExpression('hold_tears'); c.update(1);
  c.triggerWink(); c.update(WINK_TIMING.attack); const peak = c.getState(); assert.equal(peak.winkWeight, 1);
  // The adult actor supplies sustained base weights separately to mask the live eye gesture.
  closePose(pose(a, 'hold_tears', { gesture: peak.gesture, winkWeight: peak.winkWeight, heldEyeWeights: { left: 0, right: 0, wink: 0 } }),
    { ...base, ...subset(f.data.wink, eyes) });
  c.update(1); assert.equal(c.getState().poseWeights.hold_tears, 1); closePose(pose(a, 'hold_tears'), base);
});

const micro = ['stunned', 'tender', 'bite_lip'];
test('micro expressions require both hashes, all skinned parent links and actual source tracks', () => {
  const offered = (f, hashes = verified) => f.prepare(hashes).supportedExpressions.filter(id => micro.includes(id));
  assert.deepEqual(offered(synthetic()), micro);
  for (const key of Object.keys(verified)) assert.deepEqual(offered(synthetic(), { ...verified, [key]: 'wrong' }), []);
  for (const name of ['eyeEnd_R', 'tongue_04', 'UpTeeth', 'nosemid_M']) {
    const f = synthetic();
    f.root.getObjectByName('eye_All_L').add(f.root.getObjectByName(name));
    assert.deepEqual(offered(f), []);
  }
  const alias = synthetic();
  alias.manifest.animations.poses.closed_smile = 'face_sad';
  alias.manifest.animations.poses.tender = 'face_happy';
  assert.deepEqual(offered(alias), ['stunned', 'bite_lip']);
  for (const [source, channel, excluded] of [['surprise', 'lipLower_M.position', ['stunned']],
    ['happy', 'eyedn_M_L.quaternion', ['tender']], ['trouble', 'lipLower_00_R.scale', ['bite_lip']],
    ['blinkClosed', 'eyeEnd_L.position', micro], ['wink', 'eyeEnd_R.scale', micro]]) {
    const f = synthetic(), clip = f.clips.find(c => c.name === clipsById[source]);
    clip.tracks = clip.tracks.filter(t => t.name !== channel);
    assert.deepEqual(offered(f), micro.filter(id => !excluded.includes(id)));
  }
});

test('micro expressions preserve gaze bones, intensity zero and both held Wink sides', () => {
  const f = synthetic(), a = f.prepare(verified);
  const neutral = pose(a, 'neutral');
  for (const id of micro) {
    const full = pose(a, id);
    const keep = ['joint_face', 'nosetip_M', 'nosemid_M', ...pair('chhek', 'eye', 'eye_All', 'eyeEnd', 'eyeEnd_01')];
    assert.deepEqual(subset(full, keep), subset(neutral, keep));
    assert.ok(Object.values(a.getFaceTargetErrors()[id]).every(n => n < 1e-7));
    assert.equal(a.getFaceReferenceErrors()[id], undefined);
    for (const side of ['left', 'right']) {
      const held = { left: 0, right: 0, wink: 0, [side]: 1 };
      const closed = eyes.filter(n => n.endsWith(side === 'left' ? '_L' : '_R'));
      closePose(pose(a, id, { heldEyeWeights: held }), { ...full, ...subset(f.data.blinkClosed, closed) });
    }
    const c = new ExpressionController();
    c.setAutoBlink(false); c.setExpression(id);
    for (const w of [.55, 0]) {
      c.setIntensity(w); a.applyFace(c.update(1));
      if (!w) assert.deepEqual(a.getFaceMotionSample(true), neutral);
      else closePose(a.getFaceMotionSample(true), mixFacePoses(neutral, full, w));
    }
  }
});

const asset = name => new URL(`../../public/assets/cyrene-reactions-v12/${name}`, import.meta.url);
const privateAvailable = ['avatar.glb', 'animations.glb'].every(n => existsSync(asset(n)));
function realFixture() {
    const readGlb = (name, expectedHash) => { const bytes = readFileSync(asset(name)); assert.equal(createHash('sha256').update(bytes).digest('hex'), expectedHash); return new RawAnimationGLB(bytes); };
    const model = readGlb('avatar.glb', sha), lib = readGlb('animations.glb', verified.librarySha256);
    const data = Object.fromEntries(Object.entries(clipsById).map(([id, clip]) => [id, (model.clips.has(clip) ? model : lib).sample(clip, 0, face)]));
    // Actual declared skin/parent identities; the isolated face mixer only
    // needs these bones and exact native TRS, not textures, vertices, or WebGL.
    const doc = model.doc, joints = new Set(doc.skins.flatMap(s => s.joints)), root = new THREE.Group();
    const nodes = doc.nodes.map((row, i) => { const n = joints.has(i) ? new THREE.Bone() : new THREE.Group(); n.name = row.name; return n; });
    doc.nodes.forEach((row, i) => { for (const j of row.children ?? []) nodes[i].add(nodes[j]); });
    for (const i of doc.scenes[doc.scene ?? 0].nodes) root.add(nodes[i]);
    for (const skin of doc.skins) addSkin(root, skin.joints.map(i => nodes[i]));
    return fixture(root, data);
}

test('actual adult GLB: stunned is restrained, tender smiles with open eyes, bite_lip rolls the lower centre in',
  { skip: privateAvailable ? false : 'Private adult GLBs are not part of the source checkout.' }, () => {
    const f = realFixture(), a = f.prepare(verified);
    const [stunned, tender, bite] = micro.map(id => pose(a, id));
    const { neutral, surprise, sleepy } = f.data;
    const y = (p, name) => p[name].position[1];
    const gap = p => y(p, 'lipUpper_M') - y(p, 'lipLower_M');
    assert.ok(gap(neutral) < gap(stunned) && gap(stunned) < gap(surprise));
    assert.ok(gap(bite) > 0 && bite.lipLower_M.position[2] < neutral.lipLower_M.position[2]);
    for (const side of ['L', 'R']) {
      const aperture = p => y(p, 'eyeup_M_' + side) - y(p, 'eyedn_M_' + side);
      assert.ok(aperture(sleepy) < aperture(tender) && aperture(tender) < aperture(neutral));
      assert.ok(y(tender, 'lipConner_' + side) > y(neutral, 'lipConner_' + side));
      assert.ok(y(stunned, 'eyebrow_Inn_' + side) > y(neutral, 'eyebrow_Inn_' + side));
    }
  });

test('actual adult GLB: lifted inner brows, tightened open lids and a short pressed seam, distinct from both stored sad faces',
  { skip: privateAvailable ? false : 'Private adult GLBs are not part of the source checkout.' }, () => {
    const f = realFixture(), a = f.prepare({ modelSha256: sha }), t = pose(a, 'hold_tears'), n = f.data.neutral;
    assert.ok(a.supportedExpressions.includes('hold_tears'));
    const y = (p, bone) => p[bone].position[1], dy = name => y(t, name) - y(n, name);
    for (const side of ['L', 'R']) {
      const b = stem => `${stem}_${side}`;
      assert.ok(dy(b('eyebrow_Inn')) > .001 && dy(b('eyebrow_Out')) < -.003);
      assert.ok(dy(b('eyedn_M')) > .0015 && dy(b('eyedn_M')) < .004);
      const aperture = p => y(p, b('eyeup_M')) - y(p, b('eyedn_M'));
      assert.ok(aperture(t) > aperture(n) * .80 && aperture(t) < aperture(n));
      const arc = y(t, 'lipUpper_M') - y(t, b('lipConner'));
      assert.ok(arc > .0015 && arc < .005, 'a small symmetric arch, not an open jaw');
      const span = p => Math.abs(p[b('lipConner')].position[0]);
      assert.ok(span(t) > span(n) * .72 && span(t) < span(n) * .86);
    }
    const seal = p => y(p, 'lipUpper_M') - y(p, 'lipLower_M');
    assert.ok(seal(t) > 0 && seal(t) < seal(n) * .7, 'lips meet more closely than neutral, without crossing');
    for (const other of ['sad', 'aggrieved']) {
      for (const region of [pair('eyebrow_Inn', 'eyebrow_Mid'), pair('eyeup_M', 'eyedn_M'), ['lipUpper_M', ...pair('lipConner')]]) {
        assert.ok(poseError(subset(t, region), subset(f.data[other], region)) > .0005, `${other}: every authored region must differ`);
      }
    }
  });
