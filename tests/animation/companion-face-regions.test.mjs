import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createCompanionFace } from '../../src/animation/companion-face.js';
import { COMPANION_EXPRESSION_PROFILES, MINI_CHEEK_PUFF } from '../../src/animation/companion-expressions.js';
import { CYRENE_FACE_REGION_OPTIONS, FACE_REGION_OPTIONS } from '../../src/animation/expression-selection.js';

const motion = { 'mini-cyrene': '3af74f462c8f4c03e5563dc147fc28284e695723cd2e49cae6a30752d9cd9f42',
  mem: '20e01956b9d6f86b11087cd4eb5efa170da33866933d794bf5d9fa669b02908a' };
const brows = ['上', '怒り', '困る', '悲しい', '怒り右', 'やっかい', '下', '真面目'];
const eyes = ['まばたき', '笑い', 'ウィンク２', 'ｳｨﾝｸ２右', 'じと目', 'ｷﾘｯ'];
const mouths = ['あ', 'お', 'ムッ', '口角上げ', 'にやり３', '口横缩げ', '倒ω', '口角下げ', '心配する', 'にやり', 'ワ1', '∧', '怒った', '口横広げ'];
function fixture(id, edit = () => {}) {
  const root = new T.Group(), neck = new T.Bone(), head = new T.Bone();
  neck.name = '首'; head.name = '頭'; root.add(neck); neck.add(head);
  const skel = new T.Skeleton([neck, head]);
  const mini = id === 'mini-cyrene';
  const counts = mini ? { '眉': 48, '颜': 1405, '颜+': 1405, '口': 203, '舌': 94, '齿': 112 }
    : { '眉睫': 290, '颜': 1149, '口腔': 95, '嘴唇': 60, '舌': 78, '齿': 120 };
  const meshes = {};
  for (const [material, count] of Object.entries(counts)) {
    const geometry = new T.BufferGeometry(), pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pos.set([i % 2 ? -.05 : .05, 1.207, .06], i * 3);
    geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [...brows, ...eyes, ...mouths, '汗颜'].map(name => {
      const delta = new Float32Array(count * 3);
      if (brows.includes(name)) {
        for (let i = 0; i < 26; i++) delta[i * 3 + 1] = .004;
      } else {
        const i = eyes.includes(name) ? 26 : 32;
        if (name !== 'ｳｨﾝｸ２右') delta[i * 3 + 1] = .01;
        if (name !== 'ウィンク２') delta[(i + 1) * 3 + 1] = .01;
      }
      const a = new T.Float32BufferAttribute(delta, 3); a.name = name; return a;
    });
    const mesh = new T.SkinnedMesh(geometry, new T.MeshBasicMaterial({ name: material }));
    mesh.skeleton = skel; root.add(mesh); meshes[material] = mesh;
  }
  const manifest = { id, modelSha256: COMPANION_EXPRESSION_PROFILES[id].modelSha256, motionLibrary: { sha256: motion[id] },
    blink: { morph: 'まばたき', duration: .2, eyeMorphs: ['まばたき', '笑い', 'ウィンク２'] }, expressions: [
      { id: 'neutral', weights: {} }, { id: 'happy', weights: { '困る': .4, '笑い': .55, '口角上げ': .55, '汗颜': .2 } },
    ] };
  edit({ manifest, meshes });
  const face = createCompanionFace(root, manifest);
  const state = () => face.getState({ diagnostics: true });
  return { face, state, meshes };
}
for (const id of Object.keys(motion)) {
  test(id + ' keeps the native smile intact and masks only the smirk overlay across matching mouth surfaces', () => {
    const { face, state, meshes } = fixture(id);
    assert.ok(face.setExpression('smug')); face.update(.16, 1);
    const native = state().morphValues;
    assert.equal(native['にやり'], 1);
    for (const material of (id === 'mem' ? ['颜', '嘴唇', '口腔'] : ['颜', '颜+', '口'])) {
      const node = meshes[material], attrs = node.geometry.morphAttributes.position;
      const original = attrs[node.morphTargetDictionary['にやり']];
      const mask = attrs[node.morphTargetDictionary['web:companion-smirk']];
      assert.ok(original.getY(32) > 0 && original.getY(33) > 0);
      assert.equal(mask.getY(32), original.getY(32));
      assert.equal(mask.getY(33), 0);
    }
    for (const [mouth, morph] of [['mouth_smirk', 'web:companion-smirk'], ['mouth_grin', 'ワ1']]) {
      assert.ok(face.setExpression('smug,' + mouth, 'subtle')); face.update(.16, 2);
      const mixed = state().morphValues;
      const strength = id === 'mem' && mouth === 'mouth_grin' ? .88 : 1;
      assert.equal(mixed[morph], .55 * strength); assert.equal(mixed['にやり'], 0);
      assert.equal(mixed['じと目'], native['じと目'] * .55);
      if (id === 'mini-cyrene') {
        assert.ok(face.setExpression('puff_cheek,' + mouth, 'normal')); face.update(.16, 3);
        assert.equal(state().morphValues[MINI_CHEEK_PUFF], 0); assert.equal(state().morphValues['ムッ'], 0);
      }
    }
    assert.ok(face.setExpression('smug', 'normal')); face.update(.16, 4);
    assert.deepEqual(state().morphValues, native);
    face.dispose();
  });
  test(id + ' hides only the affected mouth choice when a required surface has no native displacement', () => {
    for (const [material, name, blocked, kept] of [
      ['齿', 'ワ1', 'mouth_grin', 'mouth_smirk'],
      [id === 'mem' ? '嘴唇' : '口', 'にやり', 'mouth_smirk', 'mouth_grin'],
    ]) {
      const { face } = fixture(id, ({ meshes }) => {
        const node = meshes[material];
        node.geometry.morphAttributes.position[node.morphTargetDictionary[name]].array.fill(0);
      });
      assert.equal(face.setExpression(blocked), false);
      assert.ok(face.setExpression(kept)); assert.ok(face.setExpression('mouth_open'));
      face.dispose();
    }
  });
  test(id + ' replaces entire mouth/brow groups while native eyes, blink, wink and panel 4 keep their weights', () => {
    const { face, state } = fixture(id), control = fixture(id);
    assert.deepEqual(state().expressions.filter(row => ['brow', 'mouth'].includes(row.layer)),
      id === 'mem' ? FACE_REGION_OPTIONS : CYRENE_FACE_REGION_OPTIONS);
    if (id === 'mem') for (const overlay of ['brow_knitted', 'mouth_clenched'])
      assert.equal(face.setExpression('happy,' + overlay), false);
    assert.ok(control.face.setExpression('happy,wink_left'));
    assert.ok(face.setExpression('happy,wink_left,brow_raised,mouth_open'));
    let peak = 0;
    for (let i = 0; i < 88; i++) {
      face.update(.05, i * .05); control.face.update(.05, i * .05);
      const a = state(), b = control.state();
      assert.deepEqual(a.eyeOpenness, b.eyeOpenness);
      for (const name of [...eyes, '汗颜']) assert.equal(a.morphValues[name], b.morphValues[name]);
      assert.equal(a.blinkWeight, b.blinkWeight);
      peak = Math.max(peak, a.blinkWeight);
    }
    assert.ok(peak > .7);
    face.update(.16, 5);
    const before = state().morphValues;
    assert.deepEqual(['口角上げ', '困る', '上', 'あ'].map(name => before[name]), [0, 0, .88, .58]);
    assert.ok(face.setExpression('happy,mouth_o,brow_worried')); face.update(0, 5);
    assert.deepEqual(state().morphValues, before);
    face.update(.08, 5.08);
    assert.ok(state().morphValues['あ'] > 0 && state().morphValues['あ'] < .58);
    face.update(.16, 5.24);
    assert.ok(face.setExpression('happy')); face.update(.16, 5.40);
    assert.deepEqual(['あ', 'お', '上', '困る', '口角上げ'].map(name => state().morphValues[name]), [0, 0, 0, .4, .55]);
    if (id === 'mini-cyrene') {
      assert.ok(face.setExpression('puff_cheek')); face.update(.16, 6);
      assert.equal(state().morphValues[MINI_CHEEK_PUFF], 1);
      assert.ok(face.setExpression('puff_cheek,mouth_smile')); face.update(.16, 7);
      assert.equal(state().morphValues[MINI_CHEEK_PUFF], 0); assert.equal(state().morphValues['ムッ'], 0);
    } else assert.equal(face.setExpression('puff_cheek,mouth_smile'), false);
  });
}

test('mini disdain keeps both eyelids while existing brow and mouth overlays replace their own regions', () => {
  const { face, state } = fixture('mini-cyrene');
  const sample = expression => {
    assert.ok(face.setExpression(expression));
    face.update(.16, 1);
    return state().morphValues;
  };
  const base = sample('disdain');
  for (const overlay of ['brow_raised', 'mouth_open', 'brow_raised,mouth_open']) {
    const values = sample('disdain,' + overlay);
    for (const name of ['じと目', 'ｷﾘｯ']) assert.equal(values[name], base[name]);
    for (const name of ['怒り', 'やっかい', '下']) assert.equal(values[name], overlay.includes('brow') ? 0 : base[name]);
    for (const name of ['口角下げ', '∧', 'ムッ']) assert.equal(values[name], overlay.includes('mouth') ? 0 : base[name]);
  }
  assert.deepEqual(sample('disdain'), base);
  face.dispose();
});

test('Mini Cyrene can knit brows and clench lips independently without disturbing the gaze or leaving residual weights', () => {
  const { face, state, meshes } = fixture('mini-cyrene', ({ meshes }) => {
    for (const name of ['颜', '颜+', '口']) {
      const node = meshes[name], pos = node.geometry.attributes.position;
      const source = node.geometry.morphAttributes.position[node.morphTargetDictionary['怒った']];
      pos.setX(32, 0); pos.setX(33, .006); pos.setX(34, -.006);
      source.setY(34, source.getY(33));
    }
  });
  for (const name of ['颜', '颜+', '口']) {
    const node = meshes[name], attrs = node.geometry.morphAttributes.position;
    const source = attrs[node.morphTargetDictionary['怒った']], delta = attrs[node.morphTargetDictionary['web:mini-clench']];
    assert.ok(source.getY(32) > 0);
    assert.equal(delta.getY(32), 0);
    assert.ok(delta.getY(33) > 0 && delta.getY(33) < source.getY(33));
    assert.equal(delta.getY(33), delta.getY(34));
  }
  const sample = (expression, intensity = 'normal') => {
    assert.ok(face.setExpression(expression, intensity));
    face.update(.16, 1);
    face.update(.16, 1.16);
    return state().morphValues;
  };
  const base = sample('disdain'), brow = sample('disdain,brow_knitted'), mouth = sample('disdain,mouth_clenched');
  const both = sample('disdain,brow_knitted,mouth_clenched');
  for (const key of ['じと目', 'ｷﾘｯ']) for (const sample of [brow, mouth, both]) assert.equal(sample[key], base[key]);
  for (const key of brows) {
    assert.equal(mouth[key], base[key]); assert.equal(both[key], brow[key]);
  }
  for (const key of [...mouths, 'web:mini-clench']) {
    assert.equal(brow[key], base[key]); assert.equal(both[key], mouth[key]);
  }
  assert.deepEqual(['困る', 'やっかい', '下', '真面目', '怒り', '口角下げ', 'ムッ', '口横広げ', '∧', 'web:mini-clench'].map(key => both[key]),
    [.93, .57, .94, .56, 0, .56, .10, .15, 0, 1]);
  assert.equal(sample('happy,mouth_clenched,wink_left', 'subtle')['web:mini-clench'], .55);
  assert.deepEqual(sample('disdain'), base);
  face.dispose();
});

test('Mini Cyrene hides only the affected overlay if a source displacement is missing', () => {
  for (const [material, source, hidden, kept] of [
    ['眉', '真面目', 'brow_knitted', 'mouth_clenched'],
    ['口', '怒った', 'mouth_clenched', 'brow_knitted'],
    ['颜', '口横広げ', 'mouth_clenched', 'brow_knitted'],
  ]) {
    const { face } = fixture('mini-cyrene', ({ meshes }) => {
      const node = meshes[material];
      node.geometry.morphAttributes.position[node.morphTargetDictionary[source]].array.fill(0);
    });
    assert.equal(face.setExpression(hidden), false);
    assert.ok(face.setExpression('disdain,' + kept));
    face.dispose();
  }
});

test('Mem cocked brow is confined to 13 right brow vertices, outside blink; damaged binding hides only the preset', () => {
  const { meshes } = fixture('mem'), node = meshes['眉睫'];
  const deltas = node.geometry.morphAttributes.position;
  const split = deltas[node.morphTargetDictionary['web:mem-raised-brow']];
  const native = deltas[node.morphTargetDictionary['上']];
  for (let i = 0; i < split.count; i++) {
    assert.equal(split.getY(i), (i % 2 ? native.getY(i) : 0));
    if (split.getY(i)) assert.equal(deltas[node.morphTargetDictionary['まばたき']].getY(i), 0);
  }
  const bad = fixture('mem', ({ meshes }) => {
    const m = meshes['眉睫']; m.geometry.morphAttributes.position[m.morphTargetDictionary['まばたき']].setY(0, .1);
  });
  assert.equal(bad.face.setExpression('brow_cocked'), false);
  assert.ok(bad.face.setExpression('brow_raised,mouth_o'));
});

test('unknown asset or motion library and mismatched facial topology do not publish local IDs', () => {
  for (const edit of [({ manifest }) => { manifest.modelSha256 = 'other'; },
    ({ manifest }) => { manifest.motionLibrary.sha256 = 'other'; }]) {
    for (const character of ['mem', 'mini-cyrene']) {
      const { face } = fixture(character, edit);
      assert.ok(face.setExpression('happy'));
      for (const { id } of CYRENE_FACE_REGION_OPTIONS) assert.equal(face.setExpression(id), false);
      face.dispose();
    }
  }
  const bad = fixture('mini-cyrene', ({ meshes }) => { meshes['口'].material.name = 'other'; });
  assert.ok(bad.face.setExpression('brow_cocked')); assert.equal(bad.face.setExpression('mouth_open'), false);
});
