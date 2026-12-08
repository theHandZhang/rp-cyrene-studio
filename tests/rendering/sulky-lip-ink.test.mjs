import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { Matrix4, MeshBasicMaterial, ShaderLib, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildFrontlitDetails, FRONTLIT_DETAIL_MODEL } from '../../src/rendering/cyrene-frontlit-details.js';
import { bindSulkyLipInk } from '../../src/rendering/sulky-lip-ink.js';

const model = new URL('../../public/assets/cyrene-reactions-v12/avatar.glb', import.meta.url);
const real = { skip: !existsSync(model) && 'Requires the private v12 avatar.' };

test('missing or unrelated lip-ink classification never opts a mesh in', () => {
  assert.equal(bindSulkyLipInk({}, null), null);
  assert.equal(bindSulkyLipInk({}, { enabled: true, kind: 'flowers' }), null);
});

test('verified adult lip ink alone receives the old corner transform, including between expressions', real, async () => {
  const bytes = readFileSync(model);
  const modelSha256 = createHash('sha256').update(bytes).digest('hex');
  assert.equal(modelSha256, FRONTLIT_DETAIL_MODEL);
  const loader = new GLTFLoader().register(() => ({ name: 'NO_TEXTURE_IO', loadTexture: async () => new Texture() }));
  const { scene } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const face = scene.getObjectByName('Face_2'), geometry = face.geometry;
  const details = await buildFrontlitDetails({ mesh: face, modelSha256, record: { role: 'face', sourceName: 'Cyrene_00_Mat_Face' } });
  assert.ok(details.enabled); geometry.setAttribute('avatarFrontlitDetail', details.attribute);
  const ink = bindSulkyLipInk(face, details); assert.ok(ink);
  const { bones, boneInverses } = face.skeleton, joint = bones.findIndex(b => b.name === 'lipConner_L'), corner = bones[joint];
  const { skinIndex, skinWeight } = geometry.attributes;
  const selected = [], sharedWithSkin = [];
  for (let i = 0; i < skinIndex.count; i++) for (let k = 0; k < 4; k++) {
    if (skinIndex.getComponent(i,k) === joint && skinWeight.getComponent(i,k) > 0)
      (details.attribute.getY(i) === 1 ? selected : sharedWithSkin).push(i);
  }
  assert.deepEqual(selected, Array.from({length:14}, (_,i) => 1435+i));
  assert.ok(sharedWithSkin.includes(1255) && sharedWithSkin.includes(1258), 'Actual jaw spike witnesses are outside the lip line');
  const basic = new MeshBasicMaterial(), shell = new MeshBasicMaterial(); ink.attach(basic); ink.attach(shell);
  const shaders = [basic,shell].map(material => {
    const shader = { vertexShader: ShaderLib.basic.vertexShader, uniforms: {} };
    material.onBeforeCompile(shader); return shader;
  });
  const { uLipInkJoint, uLipInkMatrix } = shaders[0].uniforms;
  assert.equal(shaders[1].uniforms.uLipInkMatrix,uLipInkMatrix);
  assert.equal(uLipInkJoint.value,-1);
  // The reference really scales the original bone, under a moved, non-uniform
  // parent. The matrix used by the ink shader must agree without mutating it.
  scene.rotation.set(.12,.37,-.28); scene.scale.set(1.12,.9,1.05);
  corner.scale.y = .84; scene.updateMatrixWorld(true);
  const actualBone = corner.matrixWorld.clone();
  for (const weight of [.04,.5,1,.3]) {
    const delta = 13*weight;
    ink.update(weight,13); assert.equal(uLipInkJoint.value,joint); assert.deepEqual(corner.matrixWorld, actualBone);
    corner.scale.y = .84+delta; scene.updateMatrixWorld(true);
    const expected = new Matrix4().multiplyMatrices(corner.matrixWorld,boneInverses[joint]);
    const root = corner.parent, frame = root.matrixWorld.clone().multiply(boneInverses[bones.indexOf(root)]).multiply(face.bindMatrix);
    // Transform the endpoints of a short face-forward segment. Subtracting
    // them measures only the translation needed to keep the ink on the skin.
    const offset = new Vector3(0,0,.002*weight).applyMatrix4(frame).sub(new Vector3().applyMatrix4(frame));
    expected.premultiply(new Matrix4().makeTranslation(offset.x,offset.y,offset.z));
    expected.elements.forEach((v,i) => assert.ok(Math.abs(v-uLipInkMatrix.value.elements[i]) < 1e-10));
    corner.scale.y = .84; scene.updateMatrixWorld(true);
  }
  ink.update(0); assert.equal(uLipInkJoint.value,-1); assert.deepEqual(corner.matrixWorld, actualBone);
  // A real mixed-weight ink vertex no longer present in the classified strip
  // must disable this optional binding rather than expanding its scope.
  details.attribute.setY(1435,0); assert.equal(bindSulkyLipInk(face,details),null);
  basic.dispose(); shell.dispose();
});
