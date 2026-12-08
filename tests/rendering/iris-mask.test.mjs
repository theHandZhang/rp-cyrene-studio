import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildAdultIris, buildCompanionIris } from '../../src/rendering/iris-mask.js';
import { buildFrontlitDetails, FRONTLIT_DETAIL_MODEL } from '../../src/rendering/cyrene-frontlit-details.js';
import { installCompanionMaterials } from '../../src/rendering/companion-materials.js';
import { bindCompanionRenderSource, COMPANION_RENDER_SOURCES } from '../../src/resources/companion-render-source.js';
import { createGltfResourceOwner } from '../../src/resources/gltf-resources.js';

const asset = path => new URL('../../public/assets/' + path, import.meta.url);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function load(path) {
  const bytes = readFileSync(path);
  const loader = new GLTFLoader().register(() => ({ name: 'TEST_TEXTURE', loadTexture: async () => new Texture() }));
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  return { gltf, modelSha256: hash(bytes) };
}

// Count raw triangles, rejecting any interpolation between an iris, a glint
// and unowned skin. Side is checked against bind positions independently.
function triangleCounts(mesh, mask) {
  const { index, attributes } = mesh.geometry;
  const counts = { left: [0, 0], right: [0, 0], outside: 0 };
  for (let t = 0; t < index.count; t += 3) {
    const vertices = [0, 1, 2].map(k => index.getX(t + k));
    const side = mask.getZ(vertices[0]), glint = mask.getW(vertices[0]);
    for (const v of vertices) {
      assert.equal(mask.getZ(v), side);
      assert.equal(mask.getW(v), glint);
      if (side) assert.equal(Math.sign(attributes.position.getX(v)), side);
    }
    if (side) counts[side === 1 ? 'left' : 'right'][glint]++;
    else counts.outside++;
  }
  return counts;
}

const adult = asset('cyrene-reactions-v12/avatar.glb');
test('adult Face_2 pins both iris and catchlight islands; hash, UV, skin and primitive mismatch fail closed',
  { skip: !existsSync(adult) && 'Private adult GLB required' }, async () => {
    const { gltf, modelSha256 } = await load(adult);
    assert.equal(modelSha256, FRONTLIT_DETAIL_MODEL);
    const mesh = gltf.scene.getObjectByName('Face_2');
    const record = { sourceName: 'Cyrene_00_Mat_Face', role: 'face' };
    const modelIdentity = { modelSha256, parserAssociations: gltf.parser.associations, modelJson: gltf.parser.json };
    const details = () => buildFrontlitDetails({ mesh, record, modelSha256 });
    const frontlitDetails = await details();
    const build = (overrides = {}) => buildAdultIris({ mesh, modelIdentity, frontlitDetails, ...overrides });
    const mask = build().attributes.get(mesh);
    assert.deepEqual(triangleCounts(mesh, mask), { left: [90, 12], right: [90, 12], outside: 4044 });
    assert.throws(() => build({ modelIdentity: { ...modelIdentity, modelSha256: '0'.repeat(64) } }), /Face source/);
    assert.throws(() => build({ modelIdentity: { ...modelIdentity, parserAssociations: new Map() } }), /Face source/);
    const v = mesh.geometry.index.getX(2636 * 3);
    const joints = mesh.geometry.attributes.skinIndex, oldJoint = joints.getX(v);
    joints.setX(v, mesh.skeleton.bones.findIndex(b => b.name === 'Head_M'));
    assert.throws(() => build(), /skin ancestry/);
    joints.setX(v, oldJoint);
    mesh.geometry.attributes.uv.setX(v, .5);
    const moved = await details();
    assert.equal(moved.enabled, false);
    assert.throws(() => build({ frontlitDetails: moved }), /Face source/);
  });

for (const [id, irisTriangles] of [['mini-cyrene', 100], ['mem', 24]]) {
  const model = asset('companions-v1/' + id + '/model.glb'), sidecar = asset('companions-render-v1/' + id + '.json');
  test(id + ' binds only verified native eyes and withdraws the shader on fallback',
    { skip: !(existsSync(model) && existsSync(sidecar)) && 'Private GLB and PMX sidecar required' }, async () => {
      const { gltf, modelSha256 } = await load(model);
      const source = readFileSync(sidecar), sha256 = hash(source);
      assert.equal(modelSha256, COMPANION_RENDER_SOURCES[id].modelSha256);
      assert.equal(sha256, COMPANION_RENDER_SOURCES[id].sha256);
      const { bindings } = bindCompanionRenderSource(gltf, JSON.parse(source), { id, modelSha256 });
      const build = () => buildCompanionIris(id, bindings);
      const { attributes } = build();
      assert.deepEqual([...attributes.keys()].map(m => m.material.name).sort(), id === 'mem' ? ['目'] : ['目', '目光']);
      for (const [mesh, mask] of attributes) {
        const half = mesh.material.name === '目' ? [irisTriangles, 0] : [0, 16];
        assert.deepEqual(triangleCounts(mesh, mask), { left: half, right: half, outside: 0 });
      }
      const eye = bindings.find(b => b.record.materialName === '目');
      const index = eye.mesh.geometry.index, old = index.getX(0);
      index.setX(0, eye.record.vertexCount);
      assert.throws(build, /triangle index/);
      index.setX(0, old);
      const opts = { status: 'ready', modelSha256, sha256, bindings };
      const resources = createGltfResourceOwner();
      try {
        for (const override of [{ modelSha256: 'wrong' }, { sha256: 'wrong' }, {}]) {
          for (const { mesh, sourceMaterial } of bindings) mesh.material = sourceMaterial;
          const materials = installCompanionMaterials({ id, root: gltf.scene, resources, renderSource: { ...opts, ...override } });
          assert.equal(materials.darkEyesAvailable, Object.keys(override).length === 0);
          materials.useFallback('test');
          assert.equal(materials.darkEyesAvailable, false);
          materials.dispose();
        }
      } finally { resources.dispose(); }
    });
}
