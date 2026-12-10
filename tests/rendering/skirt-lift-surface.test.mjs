import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { Line3, Ray, Texture, Triangle, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RUNTIME_ASSETS } from '../../src/runtime-assets.js';
import { bindAnimationLibrary } from '../../src/animation/animation-library.js';
import { createBodyAnimator } from '../../src/animation/body-animation.js';
import { decodeSkirtLiftData } from '../../src/animation/skirt-lift-data/index.js';
import { bindSkirtLiftSurface } from '../../src/rendering/skirt-lift-surface.js';
import { sharedSkinnedMesh } from '../../src/rendering/avatar-render-geometry.js';

const asset = new URL('../../public' + RUNTIME_ASSETS.adult, import.meta.url);
const available = ['avatar.glb', 'animations.glb'].every(name => existsSync(new URL(name, asset)));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function load(name) {
  const bytes = await readFile(new URL(name, asset));
  const loader = new GLTFLoader().register(() => ({ name: 'geometry_only', loadTexture: async () => new Texture() }));
  return { hash: hash(bytes), gltf: await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '') };
}

// Barycentric witnesses on the actual distal finger pads and the two small
// patches they grasp. Use the final skinned positions and the rendered morph
// weights, independently of the clip sampler or any offline world coordinates.
const grips = [
  { thumb: [19684, 19680, .3554], index: [8408, 8404, .2816], faces: [8208, 8538], rim: [[2247, 9942], [10648, 2748]] },
  { thumb: [7454, 7450, .3632], index: [7856, 7866, .2998], faces: [15688, 15690], rim: [[5066, 3927]] },
];
function checkGrip(skin, cloth) {
  const point = (mesh, id) => mesh.getVertexPosition(id, new Vector3()).applyMatrix4(mesh.matrixWorld);
  const pad = ([a, b, u]) => point(skin, a).lerp(point(skin, b), u);
  for (const grip of grips) {
    const a = pad(grip.thumb), b = pad(grip.index), axis = b.clone().sub(a);
    const ray = new Ray(a, axis.clone().normalize());
    const along = p => p.clone().sub(a).dot(axis) / axis.lengthSq();
    const crossed = grip.faces.some(id => {
      const tri = new Triangle(...[0, 1, 2].map(i => point(cloth, cloth.geometry.index.getX(id * 3 + i))));
      const p = ray.intersectTriangle(tri.a, tri.b, tri.c, false, new Vector3());
      if (!p || along(p) >= 1) return false;
      const n = tri.getNormal(new Vector3());
      const signed = [a, b].map(padPoint => padPoint.clone().sub(p).dot(n) * 1000);
      assert.ok(signed[0] * signed[1] < 0 && signed.every(d => Math.abs(d) >= 1 && Math.abs(d) <= 3));
      return grip.rim.some(([i, j]) => {
        const rim = new Line3(point(cloth, i), point(cloth, j)).closestPointToPoint(p, true, new Vector3());
        return along(rim) > 0 && along(rim) < 1 && p.distanceTo(rim) < .001;
      });
    });
    assert.ok(crossed, 'the free edge must pass between the opposing pads');
  }
}

test('skirt lift follows breathing through enter, hold and exit and releases both render layers',
  { skip: available ? false : 'Requires private adult GLBs' }, async () => {
    const manifest = JSON.parse(await readFile(asset, 'utf8'));
    const [avatar, motions] = await Promise.all([load(manifest.model), load(manifest.animationLibrary.file)]);
    const root = avatar.gltf.scene, dress = root.getObjectByName('Body_1'), skin = root.getObjectByName('Body_2');
    const { clips } = bindAnimationLibrary(root, avatar.gltf.animations, motions.gltf, manifest.animationLibrary.clipNames);
    const animator = createBodyAnimator(root, clips, manifest, { modelSha256: avatar.hash, librarySha256: motions.hash });
    const source = dress.geometry, positions = source.attributes.position, before = hash(positions.array);
    const outline = sharedSkinnedMesh(dress, source, dress.material, 'outline');
    const data = await decodeSkirtLiftData(source.index.array,
      await readFile(new URL('../../src/animation/skirt-lift-data/motion.txt', import.meta.url), 'utf8'));
    const surface = bindSkirtLiftSurface(root, dress, data);
    const advance = t => { surface.update(animator.update(t)); root.updateMatrixWorld(true); };
    assert.ok(animator.setPosture('skirt_lift'));
    advance(12 / 24);
    assert.equal(dress.geometry, source);
    advance(18 / 24);
    const patch = root.getObjectByName('SkirtLift__Body_1'), ink = root.getObjectByName('SkirtLift__outline');
    assert.equal(patch.geometry, ink.geometry);
    assert.equal(dress.geometry.index.count, source.index.count - 3 * data.omit.length);
    assert.equal(dress.geometry.attributes.position, positions);
    checkGrip(skin, patch);
    advance(22 / 24 + .01);
    for (let i = 0; i < 5; i++) {
      advance(animator.diagnostics.bodyDuration / 4);
      checkGrip(skin, patch);
      assert.equal(patch.morphTargetInfluences[52 - 15], 1);
    }
    outline.visible = false;
    surface.syncLayers();
    assert.ok(patch.visible && !ink.visible);
    assert.ok(animator.setPosture('idle'));
    advance(22 / 24);
    checkGrip(skin, patch);
    advance(1.2);
    assert.equal(dress.geometry, source);
    assert.equal(outline.geometry, source);
    assert.ok(!patch.visible && !ink.visible);
    animator.setPosture('skirt_lift');
    advance(2.5);
    assert.ok(patch.visible);
    surface.dispose();
    assert.equal(dress.geometry, source);
    assert.equal(hash(positions.array), before);
    assert.ok(!patch.parent && !ink.parent);
  });
