import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { deriveFrontlitDetails, buildFrontlitDetails, FRONTLIT_DETAIL_MODEL, FRONTLIT_DETAIL_SOURCES } from '../../src/rendering/cyrene-frontlit-details.js';
import { cyreneFrontlitRefinementGLSL } from '../../src/rendering/cyrene-frontlit-look.js';
import { companionFrontlitGLSL } from '../../src/rendering/companion-frontlit-look.js';

// Independent triangles with coincident positions but distinct atlas/skin
// ownership. Joining by position would wrongly opt eyes and oral cavity in.
function fixture(parts) {
  const geometry = new THREE.BufferGeometry(), names = [...new Set(parts.flatMap(p => p.bones))];
  const pos = [], uv = [], joints = [], weights = [], index = [];
  for (const [i, p] of parts.entries()) for (let c = 0; c < 3; c++) {
    pos.push(c, c % 2, 0); uv.push(...p.uv[c]); index.push(i * 3 + c);
    const bone = p.bones[c % p.bones.length]; joints.push(names.indexOf(bone), 0, 0, 0); weights.push(1, 0, 0, 0);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4)); geometry.setIndex(index);
  return { geometry, names };
}
const faceParts = [
  { bones: ['nosemid_M', 'nosetip_M'], uv: [[.48, .51], [.51, .51], [.49, .54]] },
  { bones: ['lipUpper_M', 'lipLower_M'], uv: [[.47, .78], [.53, .78], [.50, .784]] },
  { bones: ['eyeEnd_L'], uv: [[.1, .8], [.2, .8], [.1, .9]] },
  { bones: ['UpTeeth'], uv: [[.47, .78], [.53, .78], [.50, .784]] },
  { bones: ['lipUpper_M'], uv: [[.53, .02], [.54, .03], [.53, .04]] },
];
test('face/lip classification is component- and bone-bound, preserves all source attributes', () => {
  const { geometry, names } = fixture(faceParts);
  try {
    const before = Object.values(geometry.attributes).map(a => Array.from(a.array));
    const result = deriveFrontlitDetails(geometry, names, 'face');
    assert.deepEqual(result.counts, [3, 3, 0]); assert.deepEqual(result.triangles, [1, 1, 0]);
    for (let i = 6 * 3; i < result.values.length; i++) assert.equal(result.values[i], 0, 'Eyes, teeth and oral cavity must be excluded');
    assert.deepEqual(Object.values(geometry.attributes).map(a => Array.from(a.array)), before);
    assert.equal(geometry.getAttribute('avatarFrontlitDetail'), undefined, 'Pure selector must not install an attribute');
  } finally { geometry.dispose(); }
});

test('a seam-welded skin/iris component cannot be mistaken for the audited face island', () => {
  const { geometry, names } = fixture(faceParts);
  try {
    geometry.setIndex([0, 1, 2, 0, 6, 7]);
    const selected = deriveFrontlitDetails(geometry, names, 'face');
    assert.deepEqual(selected.counts, [0, 0, 0]);
  } finally { geometry.dispose(); }
});

test('pearl flowers require both atlas and head/neck ownership; jewels and other flowers stay protected', () => {
  const uv = [[.18, .90], [.20, .94], [.22, .98]], otherUv = [[.5, .5], [.6, .6], [.5, .6]];
  const { geometry, names } = fixture([
    { bones: ['Head_M', 'HairLeaf_d_00_JNT'], uv }, { bones: ['NeckFlower_00_JNT'], uv },
    { bones: ['Knee_R'], uv }, { bones: ['Head_M'], uv: otherUv }, { bones: ['SpineFlower_a_00_JNT'], uv },
  ]);
  try {
    const result = deriveFrontlitDetails(geometry, names, 'flowers');
    assert.deepEqual(result.counts, [0, 0, 6]); assert.deepEqual(result.triangles, [0, 0, 2]);
  } finally { geometry.dispose(); }
});

test('veil selection does not recolor whole Effect atlas, feathers, shoulders or back ribbons', () => {
  const uv = [[1.01, .2], [1.12, .3], [1.05, .4]];
  const { geometry, names } = fixture([
    { bones: ['Head_M'], uv }, { bones: ['Head_M', 'HairLeaf_c_00_JNT'], uv },
    { bones: ['Shoulder_L'], uv }, { bones: ['Head_M'], uv: [[1.2, .08], [1.3, .1], [1.25, .14]] },
  ]);
  try { assert.deepEqual(deriveFrontlitDetails(geometry, names, 'veil').counts, [0, 0, 3]); }
  finally { geometry.dispose(); }
});

test('invalid topology, skin weights, UVs and unknown region types fail closed', () => {
  const { geometry, names } = fixture(faceParts);
  try {
    assert.throws(() => deriveFrontlitDetails(geometry, names, 'unknown'));
    const uv = geometry.getAttribute('uv'), weights = geometry.getAttribute('skinWeight');
    uv.setX(0, NaN); assert.throws(() => deriveFrontlitDetails(geometry, names, 'face')); uv.setX(0, .48);
    weights.setX(0, .5); assert.throws(() => deriveFrontlitDetails(geometry, names, 'face')); weights.setX(0, 1);
    geometry.index.setX(0, 9999); assert.throws(() => deriveFrontlitDetails(geometry, names, 'face'));
  } finally { geometry.dispose(); }
});

test('production entry rejects matching-looking geometry without exact model/material/dimension fingerprints', async () => {
  const { geometry } = fixture(faceParts), material = new THREE.MeshBasicMaterial();
  material.name = 'WEB__Cyrene_00_Mat_Face'; const mesh = new THREE.SkinnedMesh(geometry, material);
  const record = { sourceName: 'Cyrene_00_Mat_Face', role: 'face' };
  try {
    for (const options of [{ modelSha256: '0'.repeat(64), record }, { modelSha256: FRONTLIT_DETAIL_MODEL, record },
      { modelSha256: FRONTLIT_DETAIL_MODEL, record: { ...record, role: 'hair' } },
      { modelSha256: FRONTLIT_DETAIL_MODEL, record: { ...record, sourceName: 'unknown' } }]) {
      const result = await buildFrontlitDetails({ mesh, ...options }); assert.equal(result.enabled, false); assert.equal(result.attribute, undefined);
    }
    assert.ok(Object.isFrozen(FRONTLIT_DETAIL_SOURCES));
    for (const s of Object.values(FRONTLIT_DETAIL_SOURCES)) {
      assert.ok(Object.isFrozen(s)); for (const key of ['position', 'uv', 'index', 'mask']) assert.match(s[key], /^[a-f0-9]{64}$/);
    }
  } finally { geometry.dispose(); material.dispose(); }
});

test('adult refinement cannot leak into companion shader or modify raster coverage', () => {
  assert.ok(!companionFrontlitGLSL.includes(cyreneFrontlitRefinementGLSL));
  assert.doesNotMatch(companionFrontlitGLSL, /cyreneFrontlitHairRefined|cyreneFrontlitNose|cyreneFrontlitBounce/);
  assert.doesNotMatch(cyreneFrontlitRefinementGLSL, /gl_FragColor|gl_FragDepth|gl_FragCoord|discard|texture2D/);
  assert.match(cyreneFrontlitRefinementGLSL, /headLight\.z/);
  assert.match(cyreneFrontlitRefinementGLSL, /halfVector \/ max\(length\(halfVector\), \.001\)/);
  assert.match(cyreneFrontlitRefinementGLSL, /ribbon/);
});
