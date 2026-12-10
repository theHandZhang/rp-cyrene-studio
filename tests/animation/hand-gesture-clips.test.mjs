import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Quaternion, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindAnimationLibrary } from '../../src/animation/animation-library.js';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { createHandGestureClips } from '../../src/animation/hand-gesture-poses.js';
import { recipe as skirtLift } from '../../src/animation/hand-poses/skirt_lift.js';
import { RUNTIME_ASSETS } from '../../src/runtime-assets.js';

// Ordered track names and raw Float32 key times/values from 05adbb3 (first five)
// and the approved M10-B1 v08 and S2 cloth-v4 clips. No review directory required.
const expected = {
  wave: {
    enter: 'a44c8bcdfc56080a4491adea1d2ad0202c7f7045cafdee3c091a20fac441a7e6',
    hold: 'b70ad799665c21a1ef26fc072cc2723e445e5cb6b988a63770cb87426e97e90e',
    exit: '053b228b30f3e31921b30f6afda3a7fbcec5a36efd92f82e498e4ac27a4ffe3a',
  },
  shy_hands: {
    enter: 'cdf8fd2eb1fc3bada5f249d3a1d76d03542a0546ccf30f7e9a5b9a612baec17d',
    hold: 'c5bf294896439e95422e07d38d63fba0b2ed65eb43ab06cee2b8461ed79d7787',
    exit: '59f3b05afb8f4d9cc429304a6239da424ef8e565b3b73abdea39f34425a10a92',
  },
  reach_out: {
    enter: 'f8ddce5065df275636e966064cebeded15a279de1a8370032d56fd9f3c4a48db',
    hold: '4c5181a77e90fc96f5e114695c9da9dd4f9f1165b5673259c6f5bf173332b249',
    exit: '4c627c928e2adea222858fa77d95cd0099b7b11a4b6d8dcfaa5541e1ba7f09f0',
  },
  cheek_rest: {
    enter: '976bdca667227c6238da80a3b82341816af0db6bae5d9b474127953960941777',
    hold: 'f85ee6492ab223ad34d0f83592c4792e98dbba8c99037a3babfe64e4d816a205',
    exit: 'e2b251fb742b4187897f47a458543ca21b618a468ce13c61cdacc6a6be459c66',
  },
  shush: {
    enter: '9db846da2afe81f36077e9110f29301e381e58e8b1b1d0f1029344a80d96c5a2',
    hold: '4e278e229a29a5c72d1a5a21dd20352c17040accd468a60354ca87a78165d7bb',
    exit: '6c976a55bb1b2ccbbe9b5aa04936ea776d7d5641079f38819955596d5c805207',
  },
  heart_chest: {
    enter: 'bb16d88ee37b938703d18c0b2195a04c76aa7927bb4e3cacd9a7a1bd41f1abb5',
    hold: '00881b7cbb585ac9c2772fcc6b5b2fe91f6976b3a2419dbe2da3ffc87c018f33',
    exit: '0dc8bf8f771e5da816152cbdcb7cdf2d749468ff5caccde6c1edfbe7146a20cc',
  },
  hug_self: {
    enter: 'bc608db624afdd5c3ed29aec4bf493931c37f1c4786d7a832c674d0168281af9',
    hold: 'b037ad24a1989f617d50a94f29b1dfb00fc9ebdeb0233eb8fab994a64ec87553',
    exit: 'bec18ddf4fabc09fd744f6b99ae74ec9928769eb2fdd4207f2d6b1e8be90c94f',
  },
  skirt_lift: {
    enter: 'a037c9ad371210412e39f6182c146e1cb5c63cec4fa886f916bc5348db0d932f',
    hold: '0c92b7454ef0d911b69042b05962886fc57d7af1c4dd0cebebf37aa94023e721',
    exit: '163871b06b4adc32ca81194729eeb7b43a378ea127de935d050e67635e647a5a',
  },
};
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = clip => sha256(JSON.stringify(clip.tracks.map(t => [t.name, sha256(t.times), sha256(t.values)])));
const asset = new URL('../../public' + RUNTIME_ASSETS.adult, import.meta.url);
const available = ['avatar.glb', 'animations.glb'].every(name => existsSync(new URL(name, asset)));

async function load(file) {
  const bytes = await readFile(new URL(file, asset));
  const loader = new GLTFLoader().register(() => ({
    name: 'geometry_only', loadTexture: () => Promise.resolve(new Texture()),
  }));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return { gltf, hash: sha256(bytes) };
}

test('actual adult GLBs preserve native idle and all reviewed hand gesture keyframes',
  { skip: available ? false : 'Private adult GLBs are not part of the source checkout.' }, async () => {
    const manifest = JSON.parse(await readFile(asset, 'utf8'));
    const library = manifest.animationLibrary;
    const [avatar, motions] = await Promise.all([load(manifest.model), load(library.file)]);
    const identity = { modelSha256: avatar.hash, librarySha256: motions.hash };
    const root = avatar.gltf.scene;
    const { clips } = bindAnimationLibrary(root, avatar.gltf.animations, motions.gltf, library.clipNames);
    const idle = clips.find(c => c.name === manifest.animations.idle);
    const idleRows = idle.tracks.filter(t => t.name.endsWith('.quaternion')).map(t => ({
      node: root.getObjectByName(t.name.split('.')[0]), property: 'quaternion', interpolant: t.createInterpolant(),
    }));
    const faceNames = new Set(manifest.faceBoneNames);
    const gestures = createHandGestureClips({ root, ...identity, library, faceNames, idleRows });
    assert.deepEqual(Object.keys(gestures), Object.keys(expected));
    const animator = createBodyAnimator(root, clips, manifest, identity);
    for (const [id, stages] of Object.entries(expected)) {
      for (const [stage, hash] of Object.entries(stages)) {
        const key = id + ':' + stage;
        assert.equal(digest(gestures[id][stage]), hash, key);
        assert.equal(animator.diagnostics.postureClips[key].bodyTracks, gestures[id][stage].tracks.length);
      }
    }
    // Compare the displayed, normalized rotations to the same instant of the
    // untouched native clip, including a loop wrap and a direct posture switch.
    const body = idleRows.filter(row => !faceNames.has(row.node.name));
    const skirt = body.filter(row => row.node.name.startsWith('Skirt'));
    function checkIdle(rows, dt) {
      const state = animator.update(dt);
      const time = ((state.idleTime % idle.duration) + idle.duration) % idle.duration;
      for (const { node, interpolant } of rows) {
        const expected = new Quaternion().fromArray(interpolant.evaluate(time)).normalize();
        assert.deepEqual(node.quaternion.toArray(), expected.toArray(), node.name);
      }
    }
    checkIdle(body, 0);
    checkIdle(body, idle.duration + .43);
    assert.ok(animator.setPosture('hug_self'));
    animator.update(gestures.hug_self.enter.duration + .35);
    assert.ok(animator.setPosture('heart_chest'));
    checkIdle(skirt, gestures.hug_self.exit.duration + .3);
    assert.equal(animator.getState().activePosture, 'heart_chest');
    checkIdle(skirt, gestures.heart_chest.enter.duration);
    assert.ok(animator.setPosture('idle'));
    checkIdle(body, gestures.heart_chest.exit.duration + .4);

    // Compare both hands to the approved parent-local samples at idle(0).
    // Moving Root_M must carry the cloth and both pads through the same arc.
    const pelvis = root.getObjectByName('Root_M');
    const contacts = ['L', 'R'].flatMap(side => ['Wrist', 'ThumbFinger3', 'IndexFinger3'].map(
      name => root.getObjectByName(name + '_' + side)));
    const contactPositions = () => contacts.map(bone => pelvis.worldToLocal(bone.getWorldPosition(new Vector3())));
    const grip = Array.from({ length: 52 }, (_, i) => i + 26);
    animator.resetForCapture();
    const reference = new Map(grip.map(frame => {
      for (const [name, samples] of Object.entries(skirtLift.bones)) {
        root.getObjectByName(name).quaternion.fromArray(samples, frame * 4).normalize();
      }
      return [frame, contactPositions()];
    }));
    for (const phase of [.25, .50, .75]) {
      animator.resetForCapture();
      animator.update(idle.duration * phase);
      assert.ok(animator.setPosture('skirt_lift'));
      const verify = frame => {
        contactPositions().forEach((p, i) => {
          assert.ok(p.distanceTo(reference.get(frame)[i]) < .00001, `${contacts[i].name} f${frame}, idle ${phase}`);
        });
      };
      let previous = 0;
      for (const frame of grip) {
        animator.update((frame - previous) / 24);
        verify(frame);
        if (frame === 52) {
          animator.update(idle.duration * 1.25);
          assert.equal(animator.getState().bodyStage, 'hold');
          verify(frame);
          assert.ok(animator.setPosture('idle'));
        }
        previous = frame;
      }
      checkIdle(body, (96 - previous) / 24 + .3);
    }
    assert.equal(digest(idle), '271d67e52d376070eb9f4aca5d882ab842de600b9b3f353af80f0ee79848a8b6');
  });
