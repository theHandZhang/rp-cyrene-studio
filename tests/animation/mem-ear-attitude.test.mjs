import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Group, Quaternion, Skeleton, SkinnedMesh } from 'three';
import { createMemEarAttitude } from '../../src/animation/mem-ear-attitude.js';
import { COMPANION_EXPRESSION_PROFILES } from '../../src/animation/companion-expressions.js';

function fixture() {
  const manifest = { id: 'mem', modelSha256: COMPANION_EXPRESSION_PROFILES.mem.modelSha256,
    motionLibrary: { sha256: '20e01956b9d6f86b11087cd4eb5efa170da33866933d794bf5d9fa669b02908a' } };
  const root = new Group(), head = new Bone(), bones = [head];
  head.name = '頭'; root.add(head);
  for (const prefix of ['左耳', '右耳']) {
    let parent = head;
    for (let i = 1; i <= 7; i++) {
      const bone = new Bone(); bone.name = prefix + i; parent.add(bone); bones.push(bone); parent = bone;
    }
  }
  const skin = new SkinnedMesh(); root.add(skin); skin.bind(new Skeleton(bones));
  const tracks = bones.slice(1).map(bone => ({ name: bone.uuid + '.quaternion' }));
  return { root, head, bones, manifest, tracks, bind: () => createMemEarAttitude(root, manifest, [{ clip: { tracks } }]) };
}

test('Mem ear attitudes require both asset hashes, unique skinned seven-link chains and native rotation tracks', () => {
  for (const edit of [
    f => { f.manifest.modelSha256 = ''; }, f => { f.manifest.motionLibrary.sha256 = ''; },
    f => { f.manifest.id = 'mini-cyrene'; }, f => f.tracks.pop(),
    f => f.head.add(f.bones[7]), f => { const extra = new Bone(); extra.name = '右耳7'; f.root.add(extra); },
    f => f.root.children.find(node => node.isSkinnedMesh).skeleton.bones.pop(),
  ]) {
    const f = fixture(); edit(f); assert.equal(f.bind(), null);
  }
});

test('Mem ears retarget from the displayed pose, return exact native samples and leave all distal joints alone', () => {
  const f = fixture(), ears = f.bind(), sample = () => f.bones.map(bone => bone.quaternion.toArray());
  const rest = sample();
  const step = dt => { ears.restore(); ears.update(dt); };
  ears.select('ear_up'); step(0); assert.deepEqual(sample(), rest);
  step(.14); const mid = sample();
  ears.select('ear_asymmetric'); step(0); assert.deepEqual(sample(), mid);
  step(.28); const held = sample();
  for (let i = 0; i < 20; i++) step(0);
  assert.deepEqual(sample(), held);
  assert.equal(ears.transitioning, false);
  for (const i of [0, 5, 6, 7, 12, 13, 14]) assert.deepEqual(held[i], rest[i]);
  assert.ok(held[1][2] > 0 && held[8][2] > 0);
  ears.restore(); assert.deepEqual(sample(), rest);
  const motion = new Quaternion(.1, .2, .05, .96).normalize();
  for (const bone of f.bones) bone.quaternion.copy(motion);
  const native = sample();
  ears.update(.05); assert.notDeepEqual(sample(), native);
  ears.select(null); step(.28); assert.deepEqual(sample(), native);
  ears.select('ear_down'); step(.1);
  assert.ok(ears.transitioning);
  ears.resetForCapture();
  assert.equal(ears.transitioning, false);
  assert.deepEqual(sample(), native);
  step(.28); assert.deepEqual(sample(), native);
});
