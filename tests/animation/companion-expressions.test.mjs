import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { COMPANION_EXPRESSION_IDS as ids, COMPANION_EXPRESSION_PROFILES as profiles, COMPANION_EYE_MORPHS, MINI_CHEEK_PUFF, resolveCompanionExpressions } from '../../src/animation/companion-expressions.js';
import { createCompanionAnimator, bindCompanionMotions } from '../../src/animation/companion-animation.js';
import { darkEyesAdapter } from '../../src/animation/eye-effect-layer.js';
import { loadedRenderCatalog } from '../../src/app/render-contract.js';
import { hasVerifiedMemAkimbo, MEM_AKIMBO_SHA256 } from '../../src/animation/companion-postures.js';

// Portable fixtures use the real names/legacy recipes, not ignored local assets.
const legacy = () => [
  { id: 'neutral', label: '默认', weights: {} },
  { id: 'smile', label: '微笑', weights: { '口角上げ': .45, '笑い': .12 } },
  { id: 'happy', label: '开心', weights: { '笑い': .55, '口角上げ': .55 } },
  { id: 'closed_smile', label: '闭眼笑', weights: { '笑い': 1, '口角上げ': .55 }, suppressBlink: true },
  { id: 'wink', label: '单眼笑', weights: { 'ウィンク２': 1, '口角上げ': .25 }, suppressBlink: true },
  { id: 'surprise', label: '惊讶', weights: { 'びっくり': .55, 'お': .4 } },
  { id: 'concerned', label: '担心', weights: { '困る': .45, '口角下げ': .2 } },
  { id: 'closed', label: '轻闭眼', weights: { 'まばたき': 1 }, suppressBlink: true },
];
const miniMotionHash = '3af74f462c8f4c03e5563dc147fc28284e695723cd2e49cae6a30752d9cd9f42';
const manifest = id => ({ id, modelSha256: profiles[id].modelSha256, expressions: legacy(),
  ...(id === 'mini-cyrene' ? { motionLibrary: { sha256: miniMotionHash } } : {}),
  blink: { morph: 'まばたき', duration: .2, eyeMorphs: ['まばたき', '笑い', 'ウィンク２', 'びっくり'] },
  actions: [{ id: 'idle', label: '待机', clip: 'idle', loop: true }, { id: 'talk', label: '动作', clip: 'talk', loop: false }] });
const additions = {
  'mini-cyrene': ['shy', 'playful', 'teary', 'flustered', 'puff_cheek', 'squeeze_eyes', 'cozy', 'smug', 'disdain'],
  mem: ['yawn', 'starry', 'shy', 'teary', 'smug', 'laugh'],
};
const recipeIds = id => [...ids, ...additions[id]];
const effectMorphNames = Object.values(COMPANION_EYE_MORPHS);
const namesFor = id => [...new Set([
  ...[...legacy(), ...profiles[id].expressions].flatMap(e => Object.keys(e.weights)),
  ...effectMorphNames, '汗颜', 'ｳｨﾝｸ２右',
])];
const advance = (a, duration, dt = .05) => { for (let i = 0; i < Math.round(duration / dt); i++) a.update(dt); };
const near = (a, b, epsilon = 1e-7) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);
const morphWeight = (mesh, name) => mesh.morphTargetInfluences[mesh.morphTargetDictionary[name]];
const cheekPositions = [.05, 1.207, .06, -.05, 1.207, .06, 0, 1.203, .07, .05, 1.25, .06];
function miniCheekSurfaces(root, head) {
  const neck = new THREE.Bone(); neck.name = '首'; root.add(neck); neck.add(head);
  const skeleton = new THREE.Skeleton([neck, head]);
  return Object.entries({ '颜': 1405, '颜+': 1405, '口': 203, '舌': 94, '齿': 112 }).map(([name, count]) => {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    positions.set(cheekPositions);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3)];
    const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial({ name }));
    mesh.skeleton = skeleton;
    root.add(mesh);
    return mesh;
  });
}
function rig(id, mutate = () => {}, missing = [], customize = () => {}, darkEyes) {
  const root = new THREE.Group(), bone = new THREE.Bone(); bone.name = '頭'; root.add(bone);
  const cheekMeshes = id === 'mini-cyrene' ? miniCheekSurfaces(root, bone) : [];
  const names = [...namesFor(id), 'utility'].filter(n => n !== MINI_CHEEK_PUFF && !missing.includes(n));
  const geometry = new THREE.BufferGeometry();
  geometry.morphTargetsRelative = true;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([.05, 0, 0, -.05, 0, 0], 3));
  geometry.morphAttributes.position = names.map(name => new THREE.Float32BufferAttribute([
    0, name === 'ｳｨﾝｸ２右' ? 0 : 1, 0, 0, name === 'ウィンク２' ? 0 : 1, 0,
  ], 3));
  const face = new THREE.Mesh(geometry);
  face.morphTargetDictionary = Object.fromEntries(names.map((n, i) => [n, i]));
  face.morphTargetInfluences = names.map(n => n === 'utility' ? .23 : 0); root.add(face);
  const m = manifest(id); mutate(m);
  const library = { schemaVersion: 1, modelSha256: m.modelSha256, clips: [
    { name: 'idle', duration: 1, tracks: [{ bone: '頭', property: 'position', times: [0, .5, 1], values: [0, 0, 0, 0, .02, 0, 0, 0, 0] }] },
    { name: 'talk', duration: 4.5, tracks: [{ bone: '頭', property: 'position', times: [0, 1.5, 3, 4.5], values: [0, 0, 0, .03, .05, 0, 0, 0, 0, .02, .045, 0] }] },
  ] };
  customize({ root, library, face, cheekMeshes });
  const animator = createCompanionAnimator(root, bindCompanionMotions(root, library, m.modelSha256), m, darkEyes);
  return { root, bone, face, cheekMeshes, animator, manifest: m, utility: () => morphWeight(face, 'utility') };
}

test('immutable per-character recipes separate eye weights from mouth and eyebrows', () => {
  assert.deepEqual(ids, ['doubt', 'expectant', 'aggrieved', 'angry', 'sleepy', 'proud']);
  for (const [id, profile] of Object.entries(profiles)) {
    assert.ok(Object.isFrozen(profile)); assert.ok(Object.isFrozen(profile.expressions));
    assert.deepEqual(profile.expressions.map(e => e.id), recipeIds(id));
    assert.equal(new Set(profile.expressions.map(e => JSON.stringify(e.weights))).size, recipeIds(id).length);
    for (const p of profile.expressions) {
      assert.ok(Object.isFrozen(p.weights) && Object.isFrozen(p.eyeMorphs));
      assert.ok(Object.values(p.weights).every(v => Number.isFinite(v) && v > 0 && v <= 1));
      assert.ok(p.eyeMorphs.every(n => Object.hasOwn(p.weights, n)));
      assert.ok(p.eyeMorphs.reduce((sum, n) => sum + p.weights[n], 0) <= 1);
      assert.ok(p.eyeMorphs.every(n => !['困る', '怒り', '上', '下', '口角下げ', 'お', 'にやり３'].includes(n)));
      assert.ok(p.authored);
      assert.equal(p.suppressBlink, ['flustered', 'squeeze_eyes', 'cozy', 'laugh'].includes(p.id));
      assert.equal(p.blocksEyeOverlay === true, p.suppressBlink);
      assert.equal(p.blinkDurationScale > 1, ['sleepy', 'yawn'].includes(p.id));
      const other = profiles[id === 'mem' ? 'mini-cyrene' : 'mem'].expressions.find(e => e.id === p.id);
      if (other) assert.notDeepEqual(p.weights, other.weights);
    }
  }
});

test('resolver appends only supported recipes and leaves legacy manifests byte-for-byte intact', () => {
  for (const id of Object.keys(profiles)) {
    const m = manifest(id), before = JSON.stringify(m), r = resolveCompanionExpressions(m, namesFor(id), effectMorphNames);
    assert.equal(JSON.stringify(m), before); assert.equal(r.expressions.length, 8 + recipeIds(id).length);
    assert.deepEqual(r.expressions.slice(0, 8), m.expressions); assert.deepEqual(r.diagnostics.enabled, recipeIds(id));
    assert.deepEqual(r.diagnostics.unavailable, []);
    assert.ok(r.eyeMorphs.includes('じと目2')); assert.ok(r.eyeMorphs.includes('慈愛2'));
    assert.ok(!r.eyeMorphs.includes('ムッ'));
  }
});

test('mini disdain requires the verified model, motion library and every native morph and defers to the manifest', () => {
  const m = manifest('mini-cyrene'), names = namesFor(m.id);
  const resolve = (patch, available = names) => resolveCompanionExpressions({ ...m, ...patch }, available, effectMorphNames);
  const row = resolve({}).expressions.at(-1);
  assert.equal(row.id, 'disdain');
  assert.deepEqual(row.weights, { 'じと目': .59, 'ｷﾘｯ': .23, '怒り': .61, 'やっかい': .29, '下': .15, '口角下げ': .83, '∧': .20, 'ムッ': .09 });
  assert.deepEqual(row.eyeMorphs, ['じと目', 'ｷﾘｯ']);
  assert.deepEqual(resolve({ modelSha256: '0'.repeat(64) }).expressions, m.expressions);
  for (const motionLibrary of [undefined, { sha256: '0'.repeat(64) }]) {
    const result = resolve({ motionLibrary });
    assert.deepEqual(result.diagnostics.enabled, recipeIds(m.id).slice(0, -1));
    assert.deepEqual(result.diagnostics.unavailable, [{ id: 'disdain', reason: 'motion-library-mismatch', missing: [] }]);
    assert.ok(!result.eyeMorphs.includes('ｷﾘｯ'));
  }
  for (const name of Object.keys(row.weights)) {
    const result = resolve({}, names.filter(n => n !== name));
    assert.ok(!result.expressions.some(e => e.id === 'disdain'));
    assert.deepEqual(result.diagnostics.unavailable.at(-1), { id: 'disdain', reason: 'missing-morphs', missing: [name] });
  }
  const native = { id: 'disdain', label: '自带嫌弃', weights: {} };
  const collision = resolve({ expressions: [...m.expressions, native] });
  assert.deepEqual(collision.expressions.filter(e => e.id === native.id), [native]);
  assert.deepEqual(collision.diagnostics.unavailable, [{ id: 'disdain', reason: 'manifest-owns-id', missing: [] }]);
});

test('mini disdain is an open base with subtle intensity, gaze, wink and independent eye effects', () => {
  const { animator: a, face } = rig('mini-cyrene', undefined, [], undefined, darkEyesAdapter(() => {}));
  const state = a.getState();
  const { expressions } = loadedRenderCatalog({ ready: true, characterStyle: { available: true }, characterId: 'mini-cyrene',
    expressionOptions: state.expressions, actionOptions: state.actions, capabilities: { intensity: true, eyeEffects: state.eyeEffectIds } });
  assert.deepEqual(expressions.filter(e => e.layer === 'base').at(-1), {
    id: 'disdain', label: '嫌弃', layer: 'base', category: 'mood', description: '半眯冷眼，眉心微拧，嘴角下撇。',
    authored: true, occupiesEyes: false, suppressesGaze: false, allowsSubtle: true, autoEffects: [],
  });
  a.setAutoBlink(false);
  assert.ok(a.setExpression('disdain,wink_right', 'subtle'));
  assert.ok(a.setEyeEffects({ darkEyes: 1, sweat: .5 }));
  advance(a, 3);
  near(morphWeight(face, '口角下げ'), .83 * .55);
  near(a.getState().eyeEffects.darkEyes.left, 1);
  near(a.getState().eyeEffects.darkEyes.right, 0);
  near(morphWeight(face, '汗颜'), 1);
  a.dispose();
});

test('wrong identity, missing components and duplicate IDs cannot advertise or replace expressions', () => {
  const m = manifest('mem'), names = namesFor('mem');
  for (const patch of [{ id: 'cyrene' }, { id: '__proto__' }, { modelSha256: 'a'.repeat(64) }, { id: 'mem', modelSha256: profiles['mini-cyrene'].modelSha256 }]) {
    const r = resolveCompanionExpressions({ ...m, ...patch }, names, effectMorphNames);
    assert.equal(r.diagnostics.matched, false); assert.deepEqual(r.expressions, m.expressions);
  }
  const r = resolveCompanionExpressions(m, names.filter(n => n !== 'じと目2'), effectMorphNames);
  assert.deepEqual(r.diagnostics.unavailable, ['sleepy', 'yawn', 'teary'].map(id => ({ id, reason: 'missing-morphs', missing: ['じと目2'] })));
  assert.equal(r.expressions.length, 17); assert.ok(!r.eyeMorphs.includes('じと目2'));
  const custom = { id: 'proud', label: '来源自带', weights: { '口角上げ': .2 } };
  const collision = resolveCompanionExpressions({ ...m, expressions: [...m.expressions, custom] }, names, effectMorphNames);
  assert.equal(collision.expressions.find(e => e.id === 'proud'), custom);
  assert.ok(!collision.diagnostics.enabled.includes('proud'));
});

for (const id of Object.keys(profiles)) {
  test(`${id}: occupied eyes reject wink and subtle, suppress blinking and gaze, and handle native tears independently`, () => {
    const { animator: a, face } = rig(id, m => {
      m.motionLibrary = { sha256: id === 'mem' ? memMotionHash : miniMotionHash };
    }, [], undefined, darkEyesAdapter(() => {}));
    const state = a.getState();
    const { expressions } = loadedRenderCatalog({ ready: true, characterStyle: { available: true }, characterId: id,
      expressionOptions: state.expressions, actionOptions: state.actions, capabilities: { intensity: true, eyeEffects: state.eyeEffectIds } });
    assert.ok(a.setEyeEffects({ tears: 1, stars: 1, darkEyes: 1 }));
    const blocked = id === 'mem' ? ['laugh'] : ['squeeze_eyes', 'cozy', 'flustered'];
    for (const base of blocked) {
      const row = expressions.find(e => e.id === base);
      assert.ok(row.occupiesEyes && row.suppressesGaze && !row.allowsSubtle);
      assert.ok(a.setExpression(base));
      assert.equal(a.setExpression(base + ',wink_left'), false);
      assert.equal(a.setExpression(base + ',wink_right'), false);
      assert.equal(a.setExpressionIntensity('subtle'), false);
      for (let frame = 0; frame < 400; frame++) {
        a.update(.01);
        assert.equal(a.getState({ diagnostics: false }).blinkWeight, 0);
      }
      const { eyeEffects } = a.getState();
      for (const channel of ['stars', 'darkEyes', 'tears']) {
        near(eyeEffects[channel].left, 0); near(eyeEffects[channel].right, 0);
      }
      assert.equal(eyeEffects.tears.requested, 1);
      near(morphWeight(face, '涙'), Number(base === 'cozy' || base === 'laugh'));
    }
    const smug = expressions.find(e => e.id === 'smug');
    assert.ok(smug.allowsSubtle && !smug.occupiesEyes && !smug.suppressesGaze);
    assert.ok(a.setExpression('smug,wink_right', 'subtle'));
    advance(a, 3);
    near(morphWeight(face, 'にやり'), .55);
    near(a.getState().eyeEffects.stars.left, 1); near(a.getState().eyeEffects.stars.right, 0);
    a.dispose();
  });
  test(`${id}: catalogued gaze suppression and automatic effects match each settled face`, () => {
    const { animator } = rig(id);
    animator.setAutoBlink(false);
    const state = animator.getState();
    const catalog = loadedRenderCatalog({ ready: true, characterStyle: { available: true }, characterId: id,
      expressionOptions: state.expressions, actionOptions: state.actions, capabilities: { eyeEffects: state.eyeEffectIds } });
    for (const row of catalog.expressions) {
      assert.equal(animator.setExpression(row.id), true);
      advance(animator, 4);
      const { eyeEffects, eyeOpenness } = animator.getState();
      const active = Object.keys(eyeEffects).filter(effect => eyeEffects[effect].weight > .001);
      assert.deepEqual(row.autoEffects, active, row.id);
      assert.equal(row.suppressesGaze, Math.max(eyeOpenness.left, eyeOpenness.right) < 1e-5, row.id);
    }
    animator.dispose();
  });
  test(`${id}: facial targets reach the recipe weights and neutral preserves utility morphs`, () => {
    const { animator: a, utility } = rig(id); a.setAutoBlink(false);
    for (const p of profiles[id].expressions) {
      assert.equal(a.setExpression(p.id), true); advance(a, 4);
      for (const [name, value] of Object.entries(a.getState().morphValues))
        near(value, name === '汗颜' ? Number(id === 'mem' && p.id === 'shy') : p.weights[name] ?? 0);
      assert.equal(utility(), .23);
      assert.equal(a.setExpression('neutral'), true); advance(a, 4);
      for (const value of Object.values(a.getState().morphValues)) near(value, 0);
      near(a.getState().blinkTimeScale, 1);
    }
    const snapshot = a.getState(); snapshot.expressionProfile.enabled.length = 0;
    assert.deepEqual(a.getState().expressionProfile.enabled, recipeIds(id));
    assert.equal(a.setExpression('missing'), false); a.dispose(); assert.equal(a.setExpression('sleepy'), false);
  });
  test(`${id}: a paused request does not become the displayed expression until the morphs actually settle`, () => {
    const { animator: a } = rig(id);
    a.setAutoBlink(false);
    a.setExpression('smile'); a.update(0);
    const pending = a.getState();
    assert.equal(pending.expression, 'smile'); assert.equal(pending.effectiveExpression, 'neutral');
    assert.equal(pending.transitioning, true); assert.equal(pending.morphValues['笑い'], 0);
    a.setExpression('neutral'); // cancel the pending request without moving the frozen face
    assert.equal(a.getState({ diagnostics: false }).transitioning, false);
    a.setExpression('smile'); a.update(.04);
    const mixed = a.getState();
    assert.equal(mixed.effectiveExpression, null); assert.equal(mixed.transitioning, true);
    assert.ok(mixed.morphValues['笑い'] > 0 && mixed.morphValues['笑い'] < .12);
    a.setExpression('happy'); a.update(0);
    assert.equal(a.getState().effectiveExpression, null); assert.deepEqual(a.getState().morphValues, mixed.morphValues);
    advance(a, 3);
    const settled = a.getState({ diagnostics: false });
    assert.equal(settled.expression, 'happy'); assert.equal(settled.effectiveExpression, 'happy'); assert.equal(settled.transitioning, false);
    near(a.getState().morphValues['笑い'], .55);
    a.dispose();
  });
  test(`${id}: zero-step refresh applies eye effects using the last sampled face`, () => {
    const { animator: a, face } = rig(id);
    const automatic = id === 'mem' ? 'starry' : 'teary';
    a.setAutoBlink(false);
    a.setAction('talk');
    a.setExpression(`${automatic},wink_left`);
    advance(a, 3.25);
    a.setExpression('happy');
    const frozen = a.getState();
    assert.equal(frozen.effectiveExpression, `${automatic},wink_left`);
    assert.equal(frozen.transitioning, true);

    function refresh(patch, expected) {
      assert.equal(a.setEyeEffects(patch), true);
      a.update(0);
      const { eyeEffects, ...state } = a.getState();
      assert.deepEqual({ ...state, eyeEffects: frozen.eyeEffects }, frozen);
      for (const [id, weight] of Object.entries(expected)) {
        const morph = COMPANION_EYE_MORPHS[id];
        near(eyeEffects[id].weight, weight);
        near(eyeEffects[id].left, 0);
        near(eyeEffects[id].right, weight);
        near(morphWeight(face, morph), id === 'tears' ? weight : 0);
        near(morphWeight(face, `web:${morph}:right`), id === 'tears' ? 0 : weight);
      }
    }
    refresh({ tears: .47, stars: .65 }, { tears: 1, stars: .65 });
    refresh({ stars: 0, hearts: .82 }, { tears: 1, stars: 0, hearts: .82 });
    refresh({ tears: 'auto', stars: 'auto', hearts: 'auto' }, {
      tears: Number(automatic === 'teary'), stars: Number(automatic === 'starry'), hearts: 0,
    });
    a.dispose();
  });
  test(`${id}: expression requests never change action phase/bones; pause freezes even a pending rapid switch`, () => {
    const f = rig(id), control = rig(id), a = f.animator, b = control.animator;
    a.setAutoBlink(false); b.setAutoBlink(false); a.setAction('talk'); b.setAction('talk');
    for (const expression of [...recipeIds(id), ...recipeIds(id).toReversed()]) {
      const before = a.getState(); a.setExpression(expression);
      assert.equal(a.getState().action, before.action); assert.equal(a.getState().actionTime, before.actionTime);
      const frozen = a.getState(); a.update(0); assert.deepEqual(a.getState(), frozen);
      for (let i = 0; i < 4; i++) { a.update(.04); b.update(.04); }
      assert.deepEqual(f.bone.position.toArray(), control.bone.position.toArray());
      assert.equal(a.getState().actionTime, b.getState().actionTime);
      assert.ok(Object.values(a.getState().morphValues).every(v => Number.isFinite(v) && v >= 0 && v <= 1));
    }
    a.dispose(); b.dispose();
  });
  test(`${id}: new eyelid poses yield to full automatic blinks without changing eyebrows/mouth`, () => {
    for (const p of profiles[id].expressions.filter(row => !row.suppressBlink)) {
      const { animator: a } = rig(id); a.setExpression(p.id); let peak = 0;
      for (let i = 0; i < 2600; i++) {
        a.update(.005); const s = a.getState();
        if (s.blinkWeight > .98) {
          peak = Math.max(peak, s.blinkWeight);
          for (const [name, weight] of Object.entries(p.weights)) {
            if (p.eyeMorphs.includes(name)) near(s.morphValues[name], weight * (1 - s.blinkWeight), 1e-6);
            else near(s.morphValues[name], weight, 1e-6);
          }
          assert.ok(p.eyeMorphs.reduce((sum, n) => sum + s.morphValues[n], s.morphValues['まばたき']) <= 1.000001);
        }
      }
      assert.ok(peak > .98, `${p.id}: never blinked`); a.dispose();
    }
  });
  test(`${id}: sleepy slows the blink smoothly, restores normal speed and remains actor-local`, () => {
    const { animator: a } = rig(id), { animator: other } = rig(id);
    a.setExpression('sleepy'); advance(a, 2);
    const scale = profiles[id].expressions.find(e => e.id === 'sleepy').blinkDurationScale;
    near(a.getState().blinkTimeScale, 1 / scale, 1e-6); assert.equal(other.getState().blinkTimeScale, 1);
    let start, stop;
    for (let i = 0; i < 3000; i++) {
      a.update(.005); const s = a.getState();
      if (s.blinkWeight > 0 && start === undefined) start = s.elapsed;
      if (start !== undefined && s.blinkWeight === 0) { stop = s.elapsed; break; }
    }
    assert.ok(start !== undefined && stop !== undefined); near(stop - start, .2 * scale, .012);
    const speed = a.getState().blinkTimeScale; a.setExpression('neutral'); a.update(0); assert.equal(a.getState().blinkTimeScale, speed);
    a.update(.01); assert.ok(a.getState().blinkTimeScale > speed && a.getState().blinkTimeScale < 1);
    advance(a, 4); near(a.getState().blinkTimeScale, 1); a.dispose(); other.dispose();
  });
  test(`${id}: legacy expressions and blink samples remain exact on an unextended control rig`, () => {
    for (const p of legacy()) {
      const { animator: a } = rig(id), { animator: old } = rig(id, m => { m.modelSha256 = 'b'.repeat(64); });
      a.setExpression(p.id); old.setExpression(p.id);
      for (let i = 0; i < 500; i++) {
        a.update(.01); old.update(.01);
        const s = a.getState(), b = old.getState();
        assert.equal(s.blinkWeight, b.blinkWeight); assert.equal(s.blinkTimeScale, 1);
        for (const [name, value] of Object.entries(b.morphValues)) assert.equal(s.morphValues[name], value);
        assert.equal(s.actionTime, b.actionTime);
      }
      a.dispose(); old.dispose();
    }
  });
}

test('missing new morphs degrade individual choices; missing original morphs still fail closed', () => {
  const { animator: a } = rig('mem', () => {}, ['じと目2']);
  assert.equal(a.setExpression('sleepy'), false); assert.equal(a.setExpression('expectant'), true);
  const snapshot = a.getState();
  assert.deepEqual(snapshot.expressionProfile.enabled, recipeIds('mem').filter(id => !['sleepy', 'yawn', 'teary'].includes(id)));
  snapshot.expressionProfile.unavailable[0].missing.length = 0;
  assert.deepEqual(a.getState().expressionProfile.unavailable[0].missing, ['じと目2']); a.dispose();
  assert.throws(() => rig('mem', () => {}, ['口角上げ']), /表情缺失/);
});

test('held wink preserves native tears on both eyes and masks iris patterns on the closed eye', () => {
  const { animator: a, face } = rig('mini-cyrene');
  const weight = name => morphWeight(face, name);
  a.setAutoBlink(false);
  assert.equal(a.setEyeEffects({ tears: 1, stars: 1 }), true);
  assert.equal(a.setEyeEffects({ tears: 0, hearts: 1 }), false);
  assert.equal(a.setExpression('happy,wink_left'), true);
  assert.equal(a.setExpression('closed,wink_left'), false);
  assert.equal(a.setExpression('wink_left,wink_right'), false);
  assert.equal(a.setExpression('wink,wink_right'), false);
  assert.equal(a.setExpression('flustered,wink_left'), false);
  advance(a, 4);
  let state = a.getState();
  assert.equal(state.effectiveExpression, 'happy,wink_left');
  near(state.eyeOpenness.left, 0); near(state.eyeOpenness.right, 1);
  near(weight('ウィンク２'), 1); near(weight('口角上げ'), .55); near(weight('web:笑い:right'), .55);
  near(state.eyeEffects.tears.left, 0); near(state.eyeEffects.stars.right, 1);
  near(state.eyeEffects.tears.closedLeft, 1); near(state.eyeEffects.tears.closedRight, 0);
  near(weight('涙'), 1); near(weight('web:涙:right'), 0); assert.equal(state.eyeEffects.hearts.requested, 'auto');
  assert.equal(a.setEyeEffects({ stars: 0, hearts: 1 }), true);
  assert.equal(a.setExpression('happy,wink_right'), true);
  advance(a, 4);
  state = a.getState();
  near(state.eyeOpenness.right, 0); near(state.eyeOpenness.left, 1);
  near(weight('ｳｨﾝｸ２右'), 1); near(weight('web:はぁと:left'), 1);
  a.dispose();
});

for (const [side, otherSide, winkMorph] of [['left', 'right', 'ウィンク２'], ['right', 'left', 'ｳｨﾝｸ２右']]) {
  test(`the ${side} held Wink keeps its lid shape through full and partial holds at the blink peak`, () => {
    for (const settled of [true, false]) {
      const { animator: a, face } = rig('mini-cyrene');
      a.setExpression(settled ? `smile,wink_${side}` : 'smile');
      advance(a, 3.125, .0625);
      if (!settled) a.setExpression(`smile,wink_${side}`);
      a.update(.1);
      assert.equal(a.getState().blinkWeight, 1);
      const blinkFor = eye => morphWeight(face, 'まばたき') + morphWeight(face, `web:まばたき:${eye}`);
      const held = morphWeight(face, winkMorph);
      near(held, settled ? 1 : .1 / .16);
      const openness = a.getState().eyeOpenness;
      assert.deepEqual([openness.left, openness.right], [0, 0]);
      near(openness.unblinkedLeft, side === 'left' ? 1 - held : 1);
      near(openness.unblinkedRight, side === 'right' ? 1 - held : 1);
      near(blinkFor(otherSide), 1);
      near(blinkFor(side), 1 - held);
      near(held + blinkFor(side), 1);
      a.dispose();
    }
  });
}

test('a recipe with a named but unbindable eye effect is unavailable independently', () => {
  for (const [id, recipe] of [['tears', 'teary'], ['stars', 'starry']]) {
    const name = COMPANION_EYE_MORPHS[id];
    const { animator: a } = rig('mem', undefined, [], ({ face }) => {
      face.geometry.morphAttributes.position[face.morphTargetDictionary[name]] = new THREE.Float32BufferAttribute([0, 1, 0], 3);
    });
    const state = a.getState();
    assert.equal(state.eyeEffectIds.includes(id), false);
    assert.equal(a.setEyeEffects({ [id]: 1 }), false);
    assert.equal(state.expressions.some(row => row.id === recipe), false);
    assert.deepEqual(state.expressionProfile.unavailable, [{ id: recipe, reason: 'missing-morphs', missing: [name] }]);
    assert.equal(a.setExpression(id === 'tears' ? 'starry' : 'teary'), true);
    assert.equal(a.setExpression('wink'), true);
    a.dispose();
  }
});

test('cheek puff displaces the left cheek and lips across the verified face surfaces', () => {
  const { animator: a, cheekMeshes } = rig('mini-cyrene');
  assert.equal(a.setExpression('puff_cheek'), true);
  advance(a, 4);
  for (const [surface, mesh] of cheekMeshes.entries()) {
    const index = mesh.morphTargetDictionary[MINI_CHEEK_PUFF];
    const delta = mesh.geometry.morphAttributes.position[index];
    assert.equal(delta.count, mesh.geometry.attributes.position.count);
    assert.deepEqual(mesh.geometry.attributes.position.array.slice(0, cheekPositions.length), Float32Array.from(cheekPositions));
    near(delta.getX(0), surface < 2 ? .0102 : 0);
    near(delta.getZ(0), surface < 2 ? .0036 : 0);
    assert.deepEqual([...delta.array.slice(3, 6), ...delta.array.slice(9, 12)], [0, 0, 0, 0, 0, 0]);
    near(delta.getX(2), -.0017);
    near(morphWeight(mesh, MINI_CHEEK_PUFF), 1);
  }
  a.dispose();
});

test('cheek puff requires matching face geometry and skinned surfaces', () => {
  for (const invalidate of [
    mesh => { mesh.geometry.attributes.position.setX(0, .048); },
    mesh => { mesh.material = null; },
    mesh => { mesh.skeleton = null; },
  ]) {
    const { animator: a, cheekMeshes } = rig('mini-cyrene', undefined, [], ({ cheekMeshes }) => invalidate(cheekMeshes[1]));
    assert.equal(a.setExpression('puff_cheek'), false);
    assert.equal(a.setExpression('smile'), true);
    assert.ok(cheekMeshes.every(mesh => !Object.hasOwn(mesh.morphTargetDictionary, MINI_CHEEK_PUFF)));
    a.dispose();
  }
});

test('verified representative poses hold the sampled bones independently of one-shot playback', () => {
  const { animator: a, bone } = rig('mini-cyrene');
  const { animator: older } = rig('mini-cyrene', m => { delete m.motionLibrary; });
  assert.equal(older.setAction('talk', true), false);
  assert.equal(a.setAction('talk', true), true);
  a.setExpression('shy');
  advance(a, 1);
  near(bone.position.y, .05 * (3 - 2.45) / 1.5);
  const heldPose = bone.position.toArray();
  advance(a, 6);
  assert.deepEqual(bone.position.toArray(), heldPose);
  assert.equal(a.getState().actionSampleTime, 2.45);
  assert.equal(a.getState().effectiveExpression, 'shy');
  assert.equal(a.setAction('talk'), true);
  advance(a, 6);
  assert.equal(a.getState().action, 'idle');
  assert.equal(a.getState().actionSampleTime, null);
  assert.equal(a.getState().effectiveExpression, 'shy');
  assert.equal(a.setAction('talk_low'), true);
  advance(a, 1);
  near(bone.position.y, .045 * (3.65 - 3) / 1.5);
  const lowTalk = bone.position.toArray();
  advance(a, 2.5);
  assert.deepEqual(bone.position.toArray(), lowTalk);
  assert.equal(a.getState().actionTime, 3.65);
  assert.equal(a.getState().actionSample, false);
  a.dispose(); older.dispose();
});

const memMotionHash = '20e01956b9d6f86b11087cd4eb5efa170da33866933d794bf5d9fa669b02908a';

for (const id of Object.keys(profiles)) {
  test(id + ' restores the initial mixer, split eyelids, blink, intensity and all eye effects before capture', () => {
    let iris;
    const { animator, face, utility } = rig(id, m => {
      m.motionLibrary = { sha256: id === 'mem' ? memMotionHash : miniMotionHash };
    }, [], undefined, darkEyesAdapter((...weights) => { iris = weights; }));
    animator.setAutoBlink(false);
    animator.update(0);
    const initial = animator.getState(), rest = [...face.morphTargetInfluences];
    for (const blendTime of [.05, .4]) {
      assert.ok(animator.setAction('talk', id === 'mini-cyrene'));
      assert.ok(animator.setExpression('sleepy,wink_left', 'subtle'));
      assert.ok(animator.setEyeEffects({ stars: .8, tears: 1, darkEyes: 1, sweat: 1 }));
      advance(animator, blendTime);
      assert.equal(animator.getState().actionTransitioning, blendTime < .2);
      assert.notDeepEqual(face.morphTargetInfluences, rest);
      assert.ok(animator.resetForCapture());
      assert.deepEqual(animator.getState(), initial);
      assert.deepEqual(iris, [0, 0]);
      assert.deepEqual(face.morphTargetInfluences, rest);
      assert.equal(utility(), .23);
      assert.ok(animator.setExpression('closed_smile'));
      assert.ok(animator.setEyeEffects({ hearts: 1 }));
      advance(animator, .25);
      assert.ok(animator.resetForCapture());
      assert.deepEqual(animator.getState(), initial);
    }
    animator.dispose();
    assert.equal(animator.resetForCapture(), false);
  });
}

test('Mem shy softens brows, lids and mouth while the forehead sweat reaches its visible and hidden endpoints', () => {
  const { animator, face } = rig('mem', m => { m.motionLibrary = { sha256: memMotionHash }; });
  animator.setAutoBlink(false);
  assert.ok(animator.setExpression('shy', 'subtle'));
  advance(animator, 4);
  for (const [name, normal] of Object.entries({ '困る': .26, '慈愛2': .42, 'ワ2': .25 }))
    near(morphWeight(face, name), normal * .55);
  assert.equal(morphWeight(face, '汗颜'), 1);
  const visible = animator.getState().morphValues;
  assert.ok(animator.setEyeEffects({ sweat: 0 }));
  animator.update(0);
  assert.deepEqual(animator.getState().morphValues, { ...visible, '汗颜': 0 });
  assert.ok(animator.setEyeEffects({ sweat: 'auto' }));
  animator.update(0);
  assert.deepEqual(animator.getState().morphValues, visible);
  assert.ok(animator.setExpression('neutral'));
  animator.update(0);
  assert.equal(morphWeight(face, '汗颜'), 1);
  animator.update(.05);
  assert.equal(morphWeight(face, '汗颜'), 0);
  advance(animator, 4);
  assert.equal(morphWeight(face, '汗颜'), 0);
  animator.dispose();
});

for (const id of ['mini-cyrene', 'mem']) {
  test(`${id}: dark iris samples follow each lid, sweat stays binary through closure and paused redraws`, () => {
    let uniforms;
    const { animator, face } = rig(id, undefined, [], undefined, darkEyesAdapter((left, right) => { uniforms = [left, right]; }));
    const { eyeEffectIds, eyeEffects } = animator.getState();
    assert.deepEqual(eyeEffectIds, ['tears', 'stars', 'hearts', 'darkEyes', 'sweat']);
    assert.deepEqual(eyeEffects.sweat, { requested: 'auto', weight: 0 });
    assert.ok(animator.setEyeEffects({ darkEyes: .6, sweat: .01 }));
    animator.setAutoBlink(false);
    for (const [expression, expected] of [['neutral', [1, 1]], ['wink_left', [0, 1]], ['wink_right', [1, 0]], ['closed_smile', [0, 0]]]) {
      assert.ok(animator.setExpression(expression));
      advance(animator, 4);
      const state = animator.getState();
      assert.deepEqual(uniforms, expected);
      assert.deepEqual([state.eyeEffects.darkEyes.left, state.eyeEffects.darkEyes.right], expected);
      assert.equal(state.eyeEffects.sweat.weight, 1);
      assert.equal(morphWeight(face, '汗颜'), 1);
      animator.update(0);
      assert.deepEqual(state.eyeEffects, animator.getState().eyeEffects);
      assert.deepEqual(uniforms, expected);
    }
    animator.setExpression('neutral');
    advance(animator, 4);
    animator.setAutoBlink(true);
    let partialBlink = false;
    for (let frame = 0; frame < 350; frame++) {
      animator.update(.01);
      const state = animator.getState({ diagnostics: false });
      if (state.blinkWeight > .25 && state.blinkWeight < .95) {
        partialBlink = true;
        assert.deepEqual(uniforms, [1, 1]);
        assert.equal(state.eyeEffects.sweat.weight, 1);
      }
    }
    assert.ok(partialBlink);
    animator.dispose();
  });
}

test('missing native sweat or an unverified identity cannot expose the symbol', () => {
  const missing = rig('mem', undefined, ['汗颜']).animator;
  const unknown = rig('mem', m => { m.modelSha256 = '0'.repeat(64); }, [], undefined, darkEyesAdapter(() => {})).animator;
  for (const actor of [missing, unknown]) {
    assert.ok(!actor.getState().eyeEffectIds.includes('sweat'));
    assert.equal(actor.setEyeEffects({ sweat: 'auto' }), false);
    assert.equal(actor.setExpression('shy'), false);
    assert.ok(!Object.hasOwn(actor.getState().eyeEffects, 'darkEyes'));
    actor.dispose();
  }
});

function addMemIdleTracks({ root, library }) {
  const parent = new THREE.Bone(), center = new THREE.Bone();
  parent.name = '全ての親'; center.name = 'センター';
  center.position.set(0, .0817505792, 0);
  parent.add(center); root.add(parent);
  const waist = new THREE.Bone(), torso = new THREE.Bone();
  waist.name = '腰'; torso.name = '上半身';
  torso.position.set(0, .0259010866, .0145661552);
  waist.add(torso); parent.add(waist);
  const idle = library.clips.find(clip => clip.name === 'idle');
  idle.tracks.push(
    { bone: center.name, property: 'position', times: [0, 1], values: [0, center.position.y, 0, .02, center.position.y + .04, 0] },
    { bone: torso.name, property: 'quaternion', times: [0], values: [0, 0, 0, 1] },
  );
}

test('Mem floating poses apply their offsets to the sampled idle and report a fixed time', () => {
  const { animator: a, root } = rig('mem', m => { m.motionLibrary = { sha256: memMotionHash }; }, [], addMemIdleTracks);
  const center = root.getObjectByName('センター'), torso = root.getObjectByName('上半身');
  for (const [id, rotation, shift] of [
    ['lean_in', [16, 0, 0], [0, .005, .018]],
    ['happy_lean', [4, 3, -14], [.012, .012, 0]],
    ['recoil', [-17, 0, 5], [0, .018, -.015]],
  ]) {
    assert.equal(a.setAction(id), true);
    advance(a, .4);
    const expectedRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation.map(THREE.MathUtils.degToRad)));
    near(torso.quaternion.angleTo(expectedRotation), 0, .001);
    near(center.position.x, .02 * .55 + shift[0]);
    near(center.position.y, .0817505792 + .04 * .55 + shift[1]);
    near(center.position.z, shift[2]);
    const pose = a.getState();
    assert.equal(pose.actions.find(action => action.id === id).pose, true);
    assert.equal(pose.actionTime, .55);
    assert.equal(pose.actionSample, false);
    advance(a, 2.35);
    assert.equal(a.getState().actionTime, .55);
    assert.deepEqual(a.getState().boneSample, pose.boneSample);
  }
  a.dispose();
});

test('Mem Akimbo is available only with a verified sidecar identity and bound clip', () => {
  const configure = m => {
    m.motionLibrary = { sha256: memMotionHash };
    m.akimboMotionLibrary = { file: 'akimbo.json', sha256: MEM_AKIMBO_SHA256 };
  };
  const missing = rig('mem', configure);
  assert.equal(hasVerifiedMemAkimbo(missing.manifest), true);
  assert.equal(hasVerifiedMemAkimbo({ ...missing.manifest, akimboMotionLibrary: undefined }), false);
  assert.equal(hasVerifiedMemAkimbo({ ...missing.manifest, akimboMotionLibrary: { file: 'other.json', sha256: MEM_AKIMBO_SHA256 } }), false);
  assert.equal(hasVerifiedMemAkimbo({ ...missing.manifest, akimboMotionLibrary: { file: 'akimbo.json', sha256: '0'.repeat(64) } }), false);
  assert.equal(missing.animator.getState().actions.some(action => action.id === 'akimbo'), false);
  assert.equal(missing.animator.setAction('akimbo'), false);
  assert.equal(missing.animator.setAction('idle'), true);
  missing.animator.dispose();

  const { animator: a } = rig('mem', configure, [], ({ library }) => {
    library.clips.push({ ...library.clips.find(clip => clip.name === 'talk'), name: 'akimbo' });
  });
  assert.deepEqual(a.getState().actions.find(action => action.id === 'akimbo'), { id: 'akimbo', label: '叉腰', loop: false, sampleTime: 3.2 });
  assert.equal(a.setAction('akimbo', true), true);
  advance(a, 1.5);
  assert.equal(a.getState().action, 'akimbo');
  assert.equal(a.getState().actionTime, 3.2);
  assert.equal(a.getState().actionSample, true);
  assert.equal(a.setAction('akimbo'), true);
  advance(a, 5);
  assert.equal(a.getState().action, 'idle');
  a.dispose();
});

test('untrusted manifest metadata cannot set the verified sleepy clock', () => {
  const { animator: a } = rig('mem', m => { m.expressions[0].authored = true; m.expressions[0].blinkDurationScale = NaN; });
  a.update(.05); assert.equal(a.getState().blinkTimeScale, 1); assert.ok(Number.isFinite(a.getState().blinkWeight)); a.dispose();
});
