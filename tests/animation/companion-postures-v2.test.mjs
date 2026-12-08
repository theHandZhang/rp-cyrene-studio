import assert from 'node:assert/strict';
import test from 'node:test';
import { AnimationClip, Group, VectorKeyframeTrack } from 'three';
import { COMPANION_EXPRESSION_PROFILES } from '../../src/animation/companion-expressions.js';
import { companionPostures, validatePosturesV2, verifiedPosturesV2 } from '../../src/animation/companion-postures.js';
import { POSTURES_V2 } from '../../src/resources/companion-posture-libraries.js';

const cases = {
  'mini-cyrene': {
    hash: '3af74f462c8f4c03e5563dc147fc28284e695723cd2e49cae6a30752d9cd9f42',
    frames: { akimbo: 214, think: 202, worry: 139, chest: 150, hold_arm: 144 },
  },
  mem: {
    hash: '20e01956b9d6f86b11087cd4eb5efa170da33866933d794bf5d9fa669b02908a',
    frames: { sad: 205, consult: 157, take_notes: 180 },
  },
};

for (const [id, { hash, frames }] of Object.entries(cases)) {
  const { file, sha256 } = POSTURES_V2[id];
  const modelSha256 = COMPANION_EXPRESSION_PROFILES[id].modelSha256;
  const manifest = {
    id, modelSha256, motionLibrary: { sha256: hash }, posturesV2MotionLibrary: { file, sha256 },
    actions: [{ id: 'idle', clip: 'idle', label: '待机', loop: true }],
  };
  const ids = Object.keys(frames);
  const clip = name => new AnimationClip(name, 5, [
    new VectorKeyframeTrack('root.position', [0, 5], [0, 0, 0, 5, 0, 0]),
  ]);
  const extras = ids.map(clip);
  const poses = (meta, additional) => companionPostures(new Group(), [clip('idle')], meta, additional);
  test(id + ' appends the complete pack and freezes the approved 60 Hz frames', () => {
    const before = structuredClone(manifest);
    const rows = poses(manifest, [...extras].reverse());
    assert.deepEqual(rows.map(row => row.definition.id), ['idle', ...ids]);
    for (const { definition, sample } of rows.slice(1)) {
      const time = frames[definition.id] / 60;
      assert.equal(definition.loop, false);
      assert.equal(definition.sampleTime, time);
      assert.ok(Math.abs(sample.tracks[0].values[0] - time) < 1e-6);
    }
    assert.deepEqual(manifest, before);
  });

  test(id + ' keeps legacy actions when the optional pack is unavailable or untrusted', () => {
    for (const change of [
      { posturesV2MotionLibrary: undefined }, { posturesV2MotionLibrary: { file, sha256: hash } },
      { posturesV2MotionLibrary: { file: 'motions.json', sha256 } },
      { modelSha256: hash }, { motionLibrary: { sha256 } },
    ]) {
      const meta = { ...manifest, ...change };
      assert.equal(verifiedPosturesV2(meta), false);
      assert.deepEqual(poses(meta, extras).map(row => row.definition.id), ['idle']);
    }
    for (const pack of [[], extras.slice(1), [extras[1], ...extras.slice(1)], [...extras, clip('unknown')]]) {
      assert.deepEqual(poses(manifest, pack).map(row => row.definition.id), ['idle']);
    }
  });

  test(id + ' rejects mismatched, incomplete or garment-driving raw tracks before binding', () => {
    const library = {
      assetId: id, modelSha256,
      actions: ids.map(name => ({ id: name, clip: name, loop: false })),
      clips: ids.map(name => ({ name, duration: 5, tracks: [{ bone: '頭' }] })),
    };
    validatePosturesV2(manifest, library);
    for (const mutate of [
      p => { p.assetId = 'other'; }, p => { p.modelSha256 = hash; },
      p => p.actions.pop(), p => { p.actions[0] = p.actions[1]; },
      p => { p.clips[0].duration = 1; }, p => { p.clips[0].name = 'idle'; },
      p => { p.clips[0].tracks[0].bone = '裙_1'; }, p => { p.clips[0].tracks[0].bone = '外套_1'; },
    ]) {
      const copy = structuredClone(library);
      mutate(copy);
      assert.throws(() => validatePosturesV2(manifest, copy), /伙伴姿态库/u);
    }
  });
}
