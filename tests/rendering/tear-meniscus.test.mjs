import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { AnimationMixer, Bone, Group, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createTearMeniscus } from '../../src/rendering/tear-meniscus.js';
import { createEyeEffectLayer, cyreneEyeOpenness } from '../../src/animation/eye-effect-layer.js';

const SHA = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
const file = new URL('../../public/assets/cyrene-reactions-v12/avatar.glb', import.meta.url);
const real = { skip: !existsSync(file) && 'Requires the ignored local v12 avatar; no substitute geometry or network download.' };
const skinWorld = (mesh, i) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld);
const marks = root => { const meshes = []; root.traverse(o => { if (o.userData.cyreneTearMeniscus) meshes.push(o); }); return meshes; };
const opacity = weight => ({ weight, left: weight, right: weight });
const near = (actual, expected) => assert.ok(Math.abs(actual-expected) < 1e-10, `${actual} != ${expected}`);

// Normal GLTFLoader skeleton, bind matrices, index buffers, animations and skin
// weights from the untouched binary. Texture pixels alone are irrelevant here.
async function fixture() {
  const bytes = readFileSync(file);
  const modelSha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(modelSha256, SHA);
  const loader = new GLTFLoader().register(() => ({ name: 'NO_TEST_TEXTURE_IO', loadTexture: async () => new Texture() }));
  const { scene: root, animations } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const face = root.getObjectByName('Face_2'), wrap = new Group(); wrap.add(root); wrap.updateMatrixWorld(true);
  return { root, face, wrap, animations, bind: () => createTearMeniscus({ root, modelSha256 }) };
}

test('rejects an unknown identity or a source without the actual adult eyelid skin', () => {
  // A wrong hash doesn't even inspect unrelated companion or prop geometry.
  const wrong = createTearMeniscus({ root: { traverse: () => assert.fail('traversed an unverified actor') }, modelSha256: '0'.repeat(64) });
  const empty = createTearMeniscus({ root: new Group(), modelSha256: SHA });
  for (const tears of [wrong, empty, createTearMeniscus()]) {
    assert.equal(tears.available, false); tears.update(opacity(1)); tears.dispose(); tears.dispose();
    assert.equal(tears.getState().visible, false);
    assert.equal(tears.trail.set('stream'), false);
  }
});

test('real missing, duplicate or wrongly parented lid bones and reordered geometry fail closed', real, async () => {
  const { bind, root, face } = await fixture();
  assert.ok(bind().available);
  const b = root.getObjectByName('eyedn_out_R'), parent = b.parent;
  parent.remove(b); assert.equal(bind().available, false, 'stale skeleton reference alone is not a live bone');
  root.add(b); assert.equal(bind().available, false); parent.add(b);
  const ambiguous = new Bone(); ambiguous.name = b.name; parent.add(ambiguous);
  assert.equal(bind().available, false); ambiguous.removeFromParent();
  const upper = root.getObjectByName('eyeup_M_L'), originalParent = upper.parent;
  upper.removeFromParent(); assert.equal(bind().available, false); originalParent.add(upper);
  const a = face.geometry.attributes.position, before = a.getX(409);
  a.setX(409, -before); assert.equal(bind().available, false); a.setX(409, before);
  assert.ok(bind().available); assert.deepEqual(marks(root), []);
});

test('neutral has no attached geometry or matrix walks; open waterlines and bilateral closed-lid water crossfade cleanly', real, async () => {
  const { root, face, animations, bind } = await fixture(), tears = bind();
  const layer = createEyeEffectLayer({
    tears: { autoWeight: pose => pose.baseWeights?.hold_tears, update: tears.update },
  });
  const update = pose => layer.update(pose, cyreneEyeOpenness(pose));
  const state = (weight, extra = {}) => ({ baseWeights: { hold_tears: weight }, ...extra });
  const expected = (left, right, closedLeft = 0, closedRight = 0) => {
    const s = tears.getState();
    near(s.left, left); near(s.right, right); near(s.closedLeft, closedLeft); near(s.closedRight, closedRight);
    near(s.closedBead, closedLeft);
    const count = [left, right, closedLeft, closedRight, closedLeft].filter(v => v > 0).length;
    assert.equal(s.visible, count > 0);
    assert.equal(marks(root).length, count);
  };
  const stop = () => assert.fail('an off/update frame should not recompute actor transforms');
  const saved = [root.updateMatrixWorld, face.updateMatrixWorld, root.updateWorldMatrix];
  root.updateMatrixWorld = face.updateMatrixWorld = root.updateWorldMatrix = stop;
  for (let i=0; i<20; i++) update(state(0)); update({ expression: 'hold_tears' }); expected(0, 0, 0);
  [root.updateMatrixWorld, face.updateMatrixWorld, root.updateWorldMatrix] = saved;
  update(state(.4)); expected(.4, .4, 0);
  update(state(.4, { blinkWeight: .5, heldEyeWeights: { left: .25, right: 0, wink: 0 } })); expected(.15, .20, .10);
  update(state(1, { heldEyeWeights: { left: 0, right: 1, wink: 0 } })); expected(1, 0, 0, 1);
  update(state(1, { heldEyeWeights: { left: 1, right: 0, wink: 0 } })); expected(0, 1, 1);
  // Check which side the ACTUAL original Wink closes rather than assuming the
  // letter on a UI button: lower/upper centre joints cross on L only.
  const wink = animations.find(c => c.name === 'face_wink');
  const gap = s => wink.tracks.find(t => t.name === `eyeup_M_${s}.position`).values[1] - wink.tracks.find(t => t.name === `eyedn_M_${s}.position`).values[1];
  assert.ok(gap('L') < 0 && gap('R') > .006);
  // Transient live Wink and automatic Blink suppress open waterlines without flashing closed-lid water.
  update(state(1, { winkWeight: 1 })); expected(0, 1, 0);
  update(state(1, { heldEyeWeights: { left: .6, right: 0, wink: .4 } })); expected(0, 1, 1);
  update(state(.5, { heldEyeWeights: { left: 0, right: 0, wink: .4 }, winkWeight: .5 })); expected(.15, .5, .2);
  update(state(1, { blinkWeight: 1 })); expected(0, 0, 0);
  update(state(1)); expected(1, 1, 0); update(state(.18)); expected(.18, .18, 0);
  update(state(0)); expected(0, 0, 0);
  assert.equal(layer.set({ tears: .7 }), true);
  update({ baseWeights: { gentle: 1 } }); expected(1, 1, 0);
  for (const id of ['closed_smile', 'calm_closed', 'pray_closed']) {
    update({ baseWeights: { [id]: .5 } }); expected(.5, .5, .5, .5);
    update({ baseWeights: { [id]: 1 } }); expected(0, 0, 1, 1);
  }
  update({ baseWeights: { aggrieved: 1 } }); expected(1, 1, 0);
  assert.equal(layer.set({ tears: -0 }), true);
  assert.equal(Object.is(layer.getState().tears.requested, 0), true);
  update(state(1)); expected(0, 0, 0);
  assert.equal(layer.set({ tears: 'auto' }), true);
  update(state(1)); expected(1, 1, 0);
  layer.dispose();
  assert.deepEqual(layer.ids, []);
  assert.deepEqual(layer.getState(), {});
  assert.equal(layer.set({ tears: 1 }), false);
  tears.dispose();
});

test('capture clears detached tear sorting bounds and reuses the same lid and trail meshes', real, async () => {
  const { root, bind } = await fixture(), tears = bind();
  const closed = { weight: 1, left: 0, right: 0, closedLeft: 1, closedRight: 1 };
  tears.update(closed);
  assert.ok(tears.trail.set('stream'));
  const wet = marks(root);
  assert.equal(wet.length, 4);
  for (const mesh of wet) mesh.computeBoundingSphere();
  tears.update(opacity(0));
  assert.equal(marks(root).length, 2);
  tears.resetForCapture();
  assert.equal(tears.trail.value, 'off');
  assert.equal(marks(root).length, 0);
  tears.trail.set('stream');
  tears.update(closed);
  const reused = marks(root);
  for (const mesh of wet) {
    assert.ok(reused.includes(mesh));
    assert.equal(mesh.boundingSphere, null);
  }
  tears.dispose();
});

test('actual skinned water stays on lower skin through body, face and independent head/lid movement', real, async () => {
  const { root, face, wrap, animations, bind } = await fixture(), tears = bind();
  const mixer = new AnimationMixer(root);
  mixer.clipAction(animations.find(c => c.name === 'body_idle')).play();
  mixer.clipAction(animations.find(c => c.name === 'face_trouble')).play();
  tears.update(opacity(1)); wrap.updateMatrixWorld(true);
  const [left, right] = ['left', 'right'].map(s => root.getObjectByName(`LowerLidWater_${s}`));
  assert.equal(marks(root).length, 2);
  for (const mesh of [left,right]) {
    assert.equal(mesh.skeleton, face.skeleton); assert.ok(mesh.bindMatrix.equals(face.bindMatrix));
    assert.ok(mesh.userData.avatarAuxiliary && mesh.isSkinnedMesh);
    assert.ok(mesh.material.transparent && mesh.material.depthTest && !mesh.material.depthWrite);
    assert.ok(!mesh.material.stencilWrite); assert.notEqual(mesh.geometry, face.geometry);
  }
  // Independent references: skinned vertices of the lower lash, not a head joint.
  // A slightly broader film straddles that seam. The larger bead must not float:
  // its neck meets the moving film even though its bulb is easy to see below it.
  const refs = { left: [908,1284,1283,1286,1288,1290,1293,1295,1036,677], right: [279,2688,2687,2685,2683,2680,2676,2677,420,71] };
  function checkContact() {
    for (const [s, mesh] of [['left',left],['right',right]]) {
      const coords = mesh.geometry.attributes.wetCoord, refsWorld = refs[s].map(id => skinWorld(face, id));
      const film = [], neck = [];
      let capCount = 0, reach = 0;
      for (let i=0; i<coords.count; i++) {
        const p = skinWorld(mesh, i);
        if (coords.getZ(i) > .5) {
          capCount++;
          reach = Math.max(reach, p.distanceTo(refsWorld[5])); // independent outer-third seam vertex
          if (coords.getY(i) > .70) neck.push(p);
        } else {
          assert.ok(Math.min(...refsWorld.map(q => p.distanceTo(q))) < .0026, `water outside ${s} lower lid`);
          film.push(p);
        }
      }
      if (s === 'left') {
        assert.ok(capCount > 30 && reach > .008 && reach < .0115, `bulb should read clearly without a running tear: ${reach}`);
        assert.ok(neck.some(p => film.some(q => q.distanceTo(p) < .001)), 'bead neck detached from the lid water');
      } else assert.equal(capCount, 0);
    }
  }
  checkContact(); const before = skinWorld(left, 28);
  mixer.update(.73);
  root.getObjectByName('eyedn_M_L').position.y += .003;
  root.getObjectByName('eyedn_out_L').rotation.x += .13;
  root.getObjectByName('Head_M').rotation.y -= .31;
  wrap.position.set(.17,.12,-.24); wrap.rotation.set(.12,.58,-.15); wrap.updateMatrixWorld(true);
  assert.ok(before.distanceTo(skinWorld(left,28)) > .05); checkContact();
  const buffer = left.geometry.attributes.position;
  for (let i=0; i<32; i++) tears.update(opacity(.2+.8*i/32));
  assert.equal(buffer, left.geometry.attributes.position); assert.equal(buffer.version, 0);
  tears.update({ weight: 1, left: 0, right: 0, closedLeft: 1, closedRight: 1, closedBead: 1 });
  const closedBead = root.getObjectByName('ClosedLidTear_left');
  assert.equal(closedBead.skeleton, face.skeleton);
  assert.equal(closedBead.material.uniforms.uBeadOpacity, left.material.uniforms.uBeadOpacity);
  for (const clipName of ['face_closed_smile', 'face_pray_closed', 'face_wink']) {
    mixer.stopAllAction();
    mixer.clipAction(animations.find(c => c.name === clipName)).play();
    mixer.update(.2); wrap.updateMatrixWorld(true);
    for (const side of ['left', 'right']) {
      const mesh = root.getObjectByName('ClosedLidWater_' + side);
      assert.equal(mesh.skeleton, face.skeleton);
      assert.ok(mesh.bindMatrix.equals(face.bindMatrix));
      const { wetCoord, skinIndex, skinWeight } = mesh.geometry.attributes;
      const rail = side === 'left' ? [908,1019,1020,1022,1026,1032,1033,1035,1036,677] : [279,402,403,405,409,415,416,419,420,71];
      for (let i = 0; i < wetCoord.count; i++) {
        const anchor = rail[Math.floor(i * rail.length / wetCoord.count)];
        assert.equal(wetCoord.getZ(i), 0, 'closed film has no dome vertices');
        assert.ok(skinWorld(mesh, i).distanceTo(skinWorld(face, anchor)) < .0045);
        for (let k = 0; k < 4; k++) {
          assert.equal(skinIndex.getComponent(i, k), face.geometry.attributes.skinIndex.getComponent(anchor, k));
          near(skinWeight.getComponent(i, k), face.geometry.attributes.skinWeight.getComponent(anchor, k));
        }
      }
    }
  }
  tears.dispose(); mixer.stopAllAction(); mixer.uncacheRoot(root);
});

test('cheek trails retain the original drop (1.15s) and stream (3.85s) samples and release their buffers once', real, async () => {
  const { root, face, bind } = await fixture(), tears = bind(), { trail } = tears;
  assert.ok(trail.available);
  assert.equal(trail.value, 'off');
  assert.equal(trail.set('unknown'), false);
  assert.deepEqual(marks(root), []);
  const check = (side, head, size, front, ripple, stream) => {
    const mesh = root.getObjectByName('CheekTear_' + side);
    assert.equal(mesh.skeleton, face.skeleton);
    assert.ok(mesh.bindMatrix.equals(face.bindMatrix));
    assert.equal(mesh.geometry.attributes.position.version, 0);
    const u = mesh.material.uniforms;
    near(u.uHead.value, head); near(u.uSize.value, size); near(u.uFront.value, front);
    near(u.uRipple.value, ripple); near(u.uTrail.value, 1); near(u.uStream.value, stream);
    return mesh;
  };
  assert.ok(trail.set('drop'));
  const left = check('left', .3553629650668633, 1, .3553629650668633, 3.45, 0);
  assert.equal(root.getObjectByName('CheekTear_right'), undefined);
  assert.equal(tears.beadOpacity, 0);
  assert.ok(trail.set('stream'));
  assert.equal(check('left', .3681569819231722, 1, .92, 5.2668146928204145, 1), left);
  const right = check('right', .08, .6706451136254246, .92, 3.6468146928204135, 1);
  assert.equal(tears.beadOpacity, 0);
  assert.equal(trail.set('stelle'), false);
  assert.equal(trail.value, 'stream');
  assert.ok(trail.set('stream'));
  assert.equal(check('right', .08, .6706451136254246, .92, 3.6468146928204135, 1), right);
  assert.ok(trail.set('drop'));
  assert.equal(right.parent, null);
  assert.ok(trail.set('off'));
  assert.equal(tears.beadOpacity, 1);
  assert.deepEqual(marks(root), []);
  let released = 0;
  for (const item of [left.geometry, left.material, right.geometry, right.material]) item.addEventListener('dispose', () => released++);
  trail.set('stream'); tears.dispose(); tears.dispose();
  assert.equal(released, 4); assert.equal(trail.available, false); assert.equal(trail.set('drop'), false);
  assert.deepEqual(marks(root), []);
});

test('sustained left closure shows the outer bead only when no cheek trail is selected', real, async () => {
  const { root, bind } = await fixture(), tears = bind();
  const layer = createEyeEffectLayer({ tears: { autoWeight: () => 1, update: tears.update } });
  for (const heldEyeWeights of [{ left: 1 }, { wink: 1 }, { right: 1 }]) {
    for (const mode of ['off', 'drop', 'stream', 'off']) {
      assert.ok(tears.trail.set(mode));
      const pose = { heldEyeWeights, tearBeadOpacity: tears.beadOpacity };
      layer.update(pose, cyreneEyeOpenness(pose));
      const expected = Number(mode === 'off' && !heldEyeWeights.right);
      near(layer.getState().tears.closedBead, expected);
      near(tears.getState().closedBead, expected);
      assert.equal(Boolean(root.getObjectByName('ClosedLidTear_left')), Boolean(expected));
      assert.equal(root.getObjectByName('ClosedLidTear_right'), undefined);
    }
  }
  layer.dispose(); tears.dispose();
});

test('release never leaks into auxiliary light passes, reuses buffers, and disposes only owned resources once', real, async () => {
  const { root, face, bind } = await fixture();
  const pass = { uEmissionPass: { value: 0 }, uSurfaceDiffusionPass: { value: 0 } };
  face.material.uniforms = pass; // shape of installAvatarMaterials' actual face material
  const tears = bind(); tears.update({ weight: 1, left: 1, right: 1, closedLeft: 1, closedRight: 1, closedBead: 1 }); const parts = marks(root);
  assert.equal(parts.length, 5);
  let retired = 0, sourceRetired = 0;
  for (const x of [face.geometry,face.material]) x.addEventListener('dispose',()=>sourceRetired++);
  for (const mesh of parts) {
    for (const x of [mesh.geometry,mesh.material]) x.addEventListener('dispose',()=>retired++);
    assert.equal(mesh.material.uniforms.uEmissionPass, pass.uEmissionPass);
    assert.equal(mesh.material.uniforms.uSurfaceDiffusionPass, pass.uSurfaceDiffusionPass);
  }
  tears.update(opacity(0)); assert.deepEqual(marks(root), []);
  tears.update({ weight: .8, left: .8, right: .8, closedLeft: .8, closedRight: .8, closedBead: .8 }); assert.deepEqual(marks(root), parts);
  tears.dispose(); tears.dispose(); tears.update({ weight: 1, left: 1, right: 1, closedLeft: 1, closedRight: 1 });
  assert.equal(tears.available, false); assert.equal(tears.getState().weight,0); assert.equal(tears.getState().visible,false);
  assert.deepEqual(marks(root), []); assert.equal(retired,10); assert.equal(sourceRetired,0);
});
