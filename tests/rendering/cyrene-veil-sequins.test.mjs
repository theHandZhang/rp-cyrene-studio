import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Bone, BufferGeometry, Float32BufferAttribute, Group, Skeleton, SkinnedMesh, Texture, Uint16BufferAttribute,
} from 'three';
import { createVeilSequins } from '../../src/rendering/cyrene-veil-sequins.js';

function emitter() {
  const anchor = new Group(), rig = new Group(), bone = new Bone();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([.1, .2, .3], 3));
  geometry.setAttribute('color', new Float32BufferAttribute([1, 0, 0], 3));
  geometry.setAttribute('normal', new Float32BufferAttribute([0, 1, 0], 3));
  geometry.setAttribute('tangent', new Float32BufferAttribute([1, 0, 0, 1], 4));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute([0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0], 4));
  const veil = new SkinnedMesh(geometry);
  anchor.add(rig, veil);
  rig.add(bone);
  anchor.updateMatrixWorld(true);
  veil.bind(new Skeleton([bone]));
  const textures = Object.fromEntries(
    ['atlas', 'colorRandom', 'colorOverLifetime', 'scaleOverLifetime'].map(name => [name, new Texture()]));
  const sequins = createVeilSequins({ veil, textures });
  veil.add(sequins.object);
  const { sequinCenter: centers, sequinState: states } = sequins.object.geometry.attributes;
  return { rig, veil, textures, sequins, centers, states };
}

test('seeded births, particle order and active attributes repeat for the same clock', () => {
  const first = emitter(), second = emitter();
  for (const dt of [0, 1 / 60, .5, .5, 2.1]) {
    first.sequins.advance(dt);
    second.sequins.advance(dt);
    const count = first.sequins.object.geometry.instanceCount;
    assert.ok(count > 1 && count <= 512);
    assert.equal(second.sequins.object.geometry.instanceCount, count);
    for (const key of ['centers', 'states']) {
      const end = count * first[key].itemSize;
      assert.deepEqual(first[key].array.subarray(0, end), second[key].array.subarray(0, end));
    }
  }
  first.sequins.dispose();
  second.sequins.dispose();
});

test('absolute sequin samples rebuild birth origins and order after unrelated poses and clock jumps', () => {
  const first = emitter(), second = emitter();
  function snapshot({ sequins, centers, states }) {
    const count = sequins.object.geometry.instanceCount;
    assert.ok(count > 0);
    return [centers, states].map(attribute => attribute.array.slice(0, count * attribute.itemSize));
  }
  first.rig.position.x = .7;
  first.sequins.advance(.65);
  first.rig.position.x = 0;
  assert.equal(first.sequins.setStaticSample(.85), true);
  assert.equal(second.sequins.setStaticSample(.85), true);
  const reference = snapshot(second);
  assert.deepEqual(snapshot(first), reference);
  first.sequins.advance(3);
  assert.notDeepEqual(snapshot(first), reference);
  for (const seconds of [0, .85, .85]) assert.equal(first.sequins.setStaticSample(seconds), true);
  assert.deepEqual(snapshot(first), reference);
  for (const value of [-1, NaN, Infinity, Number.MAX_VALUE, '0.85', null])
    assert.equal(first.sequins.setStaticSample(value), false);
  assert.deepEqual(snapshot(first), reference);
  first.sequins.dispose();
  assert.equal(first.sequins.setStaticSample(.85), false);
  second.sequins.dispose();
});

test('a frozen emitter skips skinning and uploads until its sibling skeleton moves', () => {
  const { rig, veil, sequins, centers, states } = emitter();
  let transforms = 0;
  const applyBoneTransform = veil.applyBoneTransform.bind(veil);
  veil.applyBoneTransform = (index, target) => {
    transforms++;
    return applyBoneTransform(index, target);
  };
  const versions = () => [centers.version, states.version];
  const initial = versions(), positions = centers.array.slice(), attributes = states.array.slice();
  sequins.advance(0);
  sequins.advance(0);
  assert.equal(transforms, 0);
  assert.deepEqual(versions(), initial);
  rig.position.x += .1;
  sequins.advance(0);
  const count = sequins.object.geometry.instanceCount;
  assert.ok(count > 0 && transforms > 0);
  for (let i = 0; i < count; i++) {
    assert.ok(Math.abs(centers.getX(i) - positions[i * 3] - .095) < 1e-6);
    assert.equal(centers.getY(i), positions[i * 3 + 1]);
    assert.equal(centers.getZ(i), positions[i * 3 + 2]);
  }
  assert.deepEqual(states.array, attributes);
  const moved = versions(), skinCount = transforms;
  assert.ok(moved[0] > initial[0]);
  sequins.advance(0);
  assert.deepEqual(versions(), moved);
  assert.equal(transforms, skinCount);
  sequins.advance(1 / 60);
  assert.ok(centers.version > moved[0] && states.version > moved[1] && transforms > skinCount);
  sequins.dispose();
});

test('dispose detaches and releases owned geometry and material once, leaving shared textures to their owner', () => {
  const { sequins, centers, textures } = emitter();
  const { object } = sequins;
  const disposed = { geometry: 0, material: 0, textures: 0 };
  object.geometry.addEventListener('dispose', () => disposed.geometry++);
  object.material.addEventListener('dispose', () => disposed.material++);
  for (const texture of Object.values(textures)) texture.addEventListener('dispose', () => disposed.textures++);
  assert.equal(object.material.defines.CYRENE_TECHNIQUE, 1);
  const version = centers.version;
  sequins.dispose();
  sequins.dispose();
  sequins.advance(1);
  assert.equal(object.parent, null);
  assert.equal(object.geometry.instanceCount, 0);
  assert.equal(centers.version, version);
  assert.deepEqual(disposed, { geometry: 1, material: 1, textures: 0 });
});
