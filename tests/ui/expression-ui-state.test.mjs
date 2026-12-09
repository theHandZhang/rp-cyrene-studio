import test from 'node:test';
import assert from 'node:assert/strict';
import { CYRENE_FACE_REGION_OPTIONS, ADULT_OVERLAYS, FACE_REGION_OPTIONS, resolveExpression } from '../../src/animation/expression-selection.js';
import { evaluateExpressionUiState, expressionCardMetadata } from '../../src/ui/expression-ui-state.js';

const faces = {
  neutral: '默认', shy: '害羞', aggrieved: '委屈', closed_smile: '闭眼微笑', calm_closed: '平静闭眼', closed: '闭眼',
  wink: '单眼笑', flustered: '慌乱', squeeze_eyes: '紧闭挤眼', cozy: '惬意眯眼', laugh: '开怀大笑', hold_tears: '忍住眼泪', teary: '泪汪汪', starry: '亮晶晶',
};
const occupied = ['wink', 'flustered', 'squeeze_eyes', 'cozy', 'laugh'];
const face = (id) => ({ id, label: faces[id], ...(occupied.includes(id) ? { blocksEyeOverlay: true } : {}) });
const closedFaces = {
  cyrene: ['closed_smile', 'calm_closed'],
  'mini-cyrene': ['closed_smile', 'closed', 'wink', 'flustered', 'squeeze_eyes', 'cozy'],
  mem: ['closed_smile', 'closed', 'wink', 'laugh'],
};

function viewState(characterId, expression = 'neutral', patch = {}) {
  const adult = characterId === 'cyrene';
  const effects = adult ? ['hold_tears'] : characterId === 'mem' ? ['teary', 'starry'] : ['teary'];
  const expressionOptions = ['neutral', 'shy', 'aggrieved', ...closedFaces[characterId], ...effects].map(face);
  if (adult) expressionOptions.push(...ADULT_OVERLAYS);
  else expressionOptions.push(...ADULT_OVERLAYS.filter(row => row.layer === 'eye' && !row.dynamic),
    ...characterId === 'mem' ? FACE_REGION_OPTIONS : CYRENE_FACE_REGION_OPTIONS);
  return {
    characterId, expression, expressionOptions, expressionLayers: resolveExpression(expression, expressionOptions),
    ...(adult ? { earTwitch: { available: true, active: false } } : {}),
    ...patch,
  };
}

test('card tags distinguish semantic closures, occupied eyes, and automatic effects', () => {
  for (const [id, tag] of Object.entries({
    closed_smile: '闭眼', calm_closed: '闭眼', closed: '闭眼', wink: '占眼', flustered: '占眼',
    hold_tears: '含泪光', teary: '含泪眼', starry: '含星眼',
  })) assert.equal(expressionCardMetadata(face(id)).tag, tag, id);
  assert.deepEqual(expressionCardMetadata({ ...face('shy'), category: 'joy' }), { category: 'joy', tag: undefined });
  assert.equal(expressionCardMetadata(face('closed')).category, 'rest');
});

for (const [character, blockedFaces] of Object.entries(closedFaces)) {
  test(`${character}: all occupied faces and single-eye overlays reject combinations in both orders`, () => {
    const adult = character === 'cyrene';
    const overlays = adult ? ['wink_left', 'wink_right', 'wink'] : ['wink_left', 'wink_right'];
    for (const id of blockedFaces) {
      const state = viewState(character, id);
      const ui = evaluateExpressionUiState(state);
      assert.equal(ui.slots.base.label, faces[id]);
      assert.equal(ui.slots.ears.available, adult);
      const reason = occupied.includes(id)
        ? '已占用眼部，切回其他未占眼表情后可叠加单眼'
        : '已闭眼，切回睁眼表情后可叠加单眼';
      assert.equal(ui.eyeLayerLockReason, `当前「${faces[id]}」${reason}`);
      assert.deepEqual(ui.eyeItems.map(row => row.id), overlays);
      for (const row of ui.eyeItems) {
        assert.equal(row.lockReason, ui.eyeLayerLockReason);
        assert.throws(() => resolveExpression(`${id},${row.id}`, state.expressionOptions), { code: 'INCOMPATIBLE_OPTIONS' });
      }
      assert.ok(ui.earItems.every(row => !row.lockReason));
    }
    for (const eye of overlays) {
      const state = viewState(character, `shy,${eye}`);
      const ui = evaluateExpressionUiState(state);
      assert.match(ui.baseEyeConflict, adult
        ? /已叠加单眼，闭眼表情暂不可选。.*当前组合中的 ×.*取消$/u
        : /已叠加单眼，闭眼或占眼表情暂不可选。.*当前组合中的 ×.*取消 Wink$/u);
      for (const row of ui.baseItems) {
        assert.equal(Boolean(row.lockReason), blockedFaces.includes(row.id), row.id);
        if (row.lockReason) assert.throws(() => resolveExpression(`${eye},${row.id}`, state.expressionOptions), { code: 'INCOMPATIBLE_OPTIONS' });
      }
      assert.equal(ui.eyeLayerLockReason, '');
      assert.equal(ui.eyeItems.find(row => row.id === eye).selected, true);
      assert.ok(ui.eyeItems.filter(row => row.id !== eye).every(row => row.replaces === ui.slots.eye.label));
    }
  });
}

test('adult slots follow loaded capabilities and replacement hints stay within the chosen layer', () => {
  const state = viewState('cyrene');
  const empty = evaluateExpressionUiState(state);
  assert.deepEqual(empty.slots, {
    base: { id: 'neutral', label: '默认', available: true },
    brow: { id: null, label: null, available: true },
    mouth: { id: null, label: null, available: true },
    eye: { id: null, label: null, available: true },
    tears: { id: null, label: '关闭', available: false, enabled: false, selected: false, resetValue: 'auto', resetLabel: '恢复泪水跟随表情' },
    darkEyes: { id: null, label: '关闭', available: false, selected: false, resetLabel: '恢复默认暗眸' },
    sweat: { id: null, label: '关闭', available: false, resetLabel: '恢复汗滴跟随表情' },
    ears: { id: null, label: null, available: true },
  });
  assert.ok([...empty.eyeItems, ...empty.earItems].every(row => !row.selected && !row.replaces));

  for (const ears of ['ear_up', 'ear_down', 'ear_twitch']) {
    const ui = evaluateExpressionUiState(viewState('cyrene', `shy,wink,${ears}`));
    assert.equal(ui.slots.eye.label, '定格 Wink');
    assert.equal(ui.eyeItems.find(row => row.selected).sampleTime, .235);
    assert.ok(ui.earItems.filter(row => row.id !== ears).every(row => row.replaces === ui.slots.ears.label && !row.lockReason));
    assert.equal(ui.earItems.find(row => row.selected).replaces, null);
    assert.equal(ui.earItems.find(row => row.id === 'ear_twitch').sampleTime, .15);
    assert.ok(ui.baseItems.every(row => !row.replaces));
  }
  const reduced = evaluateExpressionUiState({ ...state, expressionOptions: state.expressionOptions.filter(row => !row.layer), earTwitch: { available: false } });
  assert.equal(reduced.slots.eye.available, false);
  assert.equal(reduced.slots.ears.available, false);
  assert.deepEqual([...reduced.eyeItems, ...reduced.earItems], []);
});

test('brows and mouths stay selectable under eye locks and only replace their own slot', () => {
  for (const character of Object.keys(closedFaces)) {
    const state = viewState(character, 'closed_smile,mouth_tight,brow_raised');
    const ui = evaluateExpressionUiState(state);
    const options = character === 'mem' ? FACE_REGION_OPTIONS : CYRENE_FACE_REGION_OPTIONS;
    for (const layer of ['brow', 'mouth']) {
      const items = ui[layer + 'Items'];
      assert.deepEqual(items.map(row => row.id), options.filter(row => row.layer === layer).map(row => row.id));
      assert.equal(items.find(row => row.selected).id, ui.slots[layer].id);
      assert.ok(items.every(row => !row.lockReason && row.replaces === (row.selected ? null : ui.slots[layer].label)));
      const missing = evaluateExpressionUiState({ ...state, expressionOptions: state.expressionOptions.filter(row => row.layer !== layer) });
      assert.equal(missing.slots[layer].available, false);
      assert.deepEqual(missing[layer + 'Items'], []);
    }
    assert.ok(ui.eyeLayerLockReason);
  }
});

test('subtle explains unavailable base faces and every prerequisite alongside a held wink', () => {
  for (const id of Object.keys(closedFaces)) {
    const cases = [['neutral', {}, null], ['wink_left', {}, id === 'cyrene' ? '取消单眼闭合' : '取消 Wink']];
    for (const [selection, patch, release] of cases) {
      const ui = evaluateExpressionUiState(viewState(id, selection, { expressionIntensity: 'subtle', ...patch }));
      const hint = '切回标准强度' + (release ? '并' + release : '');
      assert.match(ui.baseEyeConflict, /已启用柔和强度，闭眼.*暂不可选/u);
      assert.ok(ui.baseEyeConflict.endsWith(hint));
      for (const row of ui.baseItems) {
        if (closedFaces[id].includes(row.id)) {
          assert.equal(row.lockReason, ui.baseEyeConflict); assert.equal(row.lockHint, hint);
        } else assert.equal(row.lockReason, '');
      }
    }
  }
  const openOnly = viewState('mem', 'neutral', { expressionIntensity: 'subtle', expressionOptions: [face('neutral')] });
  assert.equal(evaluateExpressionUiState(openOnly).baseEyeConflict, '');
});

const effect = (requested, weight, sides = {}) => ({ requested, weight, left: weight, right: weight, ...sides });

test('tear badges name automatic recipes and distinguish manual zero from suppression of applied weight', () => {
  for (const [character, base] of [['cyrene', 'hold_tears'], ['mini-cyrene', 'teary'], ['mem', 'teary']]) {
    const describe = (tears, expression = base) => evaluateExpressionUiState(viewState(character, expression, { eyeEffects: { tears } })).eyeEffectBadges.tears;
    assert.equal(describe(effect('auto', 0), 'neutral').source.label, '自动 · 跟随表情');
    assert.equal(describe(effect('auto', .8)).source.label, `自动 · 来自「${faces[base]}」`);
    assert.equal(describe(effect(1, 1)).source.label, '手动开启');
    assert.deepEqual(describe(effect(0, 0)), { source: { label: '手动关闭 · 已覆盖表情默认', tone: 'info' }, visibility: null });
    assert.equal(describe(effect(0, 0), 'shy').source.label, '手动关闭');
    const adult = character === 'cyrene';
    const side = describe(effect(.6, .6, { right: 0, closedRight: .6 }), 'shy,wink_right').visibility;
    assert.equal(side.label, adult ? '右眼闭合 · 睁眼水线 + 闭眼泪水' : '右眼闭合 · 双侧原生泪眼');
    const closed = describe(effect(.6, .6, { left: 0, right: 0, closedLeft: .6, closedRight: .6 }), 'closed_smile').visibility;
    assert.deepEqual(closed, { label: adult ? '闭眼 · 双侧睫缝泪水' : '闭眼 · 原生泪眼', tone: 'info' });
  }
});

test('iris badges report starry defaults, manual replacement or off, and sampled visibility', () => {
  const describe = (stars, hearts, expression = 'starry') => evaluateExpressionUiState(viewState('mem', expression, { eyeEffects: { stars, hearts } })).eyeEffectBadges.iris;
  const auto = describe(effect('auto', 1), effect('auto', 0));
  assert.equal(auto.source.label, '自动 · 来自「亮晶晶」');
  assert.equal(auto.active.id, 'stars');
  assert.equal(auto.mode, 'auto');

  const overridden = describe(effect('auto', 0), effect(1, 1, { left: 0 }), 'starry,wink_left');
  assert.equal(overridden.source.label, '手动爱心眼 · 已覆盖自动星星眼');
  assert.equal(overridden.mode, 'hearts');
  assert.equal(overridden.active.label, '爱心眼');
  assert.equal(overridden.visibility.label, '左眼闭合 · 仅右眼显示图案');
  assert.equal(describe(effect(0, 0), effect(0, 0)).source.label, '手动关闭 · 已覆盖自动星星眼');
  assert.equal(describe(effect(0, 0), effect('auto', 0)).source.label, '手动关闭 · 已覆盖自动星星眼');
  assert.equal(describe(effect(1, 1), effect(0, 0)).mode, 'stars');
  assert.equal(describe(effect(0, 0), effect(1, 1, { left: 0, right: 0 }), 'closed').visibility.tone, 'warning');
  assert.deepEqual(evaluateExpressionUiState(viewState('mini-cyrene')).eyeEffectBadges, { tears: null, iris: null, darkEyes: null, sweat: null });
});

test('gaze badges use per-eye weights for companions and the shared adult weight with its held eye', () => {
  for (const character of ['mini-cyrene', 'mem']) {
    const describe = (expression, eyeWeights, gaze = 'right') => evaluateExpressionUiState(viewState(character, expression, { attention: { available: true, gaze, eyeWeights } })).gazeSuppression;
    assert.equal(describe('wink_left', { left: 1e-5, right: 1 }).label, '左眼闭合 · 仅右眼跟随视线');
    assert.equal(describe('wink_right', { left: 1, right: 0 }).label, '右眼闭合 · 仅左眼跟随视线');
    assert.equal(describe('wink_left', { left: .1, right: 1 }), null);
    for (const base of closedFaces[character]) assert.deepEqual(describe(base, { left: 0, right: 0 }), { label: '眼部被表情占用 · 视线暂隐', tone: 'warning' });
    assert.equal(describe('closed', { left: 0, right: 0 }, 'off').tone, 'muted');
  }
  const adult = (expression, eyeWeight, gaze = 'camera') => evaluateExpressionUiState(viewState('cyrene', expression, { attention: { available: true, eyeWeight, gaze } })).gazeSuppression;
  assert.equal(adult('closed_smile', 1e-5).label, '闭眼/动作中 · 视线暂隐');
  assert.equal(adult('neutral', 0).tone, 'warning');
  assert.equal(adult('neutral', 1), null);
  assert.equal(adult('closed_smile', .5), null);
  for (const [eye, label] of Object.entries({
    wink_left: '左眼闭合 · 仅右眼可见视线',
    wink_right: '右眼闭合 · 仅左眼可见视线',
    wink: '单眼闭合 · 仅睁开侧可见视线',
  })) {
    assert.deepEqual(adult(eye, 1), { label, tone: 'info' });
    assert.deepEqual(adult(eye, 1, 'off'), { label, tone: 'muted' });
  }
  assert.equal(evaluateExpressionUiState(viewState('cyrene', 'wink_left', { attention: { available: false, eyeWeight: 0 } })).gazeSuppression, null);
});

const blinkCases = {
  cyrene: ['neutral', 'hold_tears', 'shy,wink_left', 'hold_tears,wink_right', 'hold_tears,wink'],
  'mini-cyrene': ['neutral', 'teary', 'aggrieved,wink_right'],
  mem: ['neutral', 'teary', 'starry', 'starry,wink_left'],
};

for (const [characterId, expressions] of Object.entries(blinkCases)) {
  test(`${characterId}: normal and one-sided gaze and effect badges survive partial and full automatic blinks`, () => {
    const adult = characterId === 'cyrene';
    for (const expression of expressions) {
      const state = viewState(characterId, expression);
      const { base, eye } = state.expressionLayers;
      const leftOpen = eye === 'wink_left' || eye === 'wink' ? 0 : 1;
      const rightOpen = eye === 'wink_right' ? 0 : 1;
      const sample = (blinkWeight) => {
        const scale = 1 - blinkWeight;
        const channel = (requested, weight) => effect(requested, weight, {
          left: weight * leftOpen * scale, right: weight * rightOpen * scale, closedLeft: weight * (1 - leftOpen), closedRight: weight * (1 - rightOpen),
        });
        const tearsFollowFace = base === 'hold_tears' || base === 'teary';
        const tearsWeight = tearsFollowFace || eye ? .62 : 0;
        const eyeEffects = { tears: channel(tearsFollowFace ? 'auto' : tearsWeight, tearsWeight) };
        if (!adult) {
          eyeEffects.stars = channel('auto', Number(base === 'starry'));
          eyeEffects.hearts = characterId === 'mini-cyrene' ? channel(.53, .53) : channel('auto', 0);
        }
        const attention = { available: true, gaze: 'right', eyeWeight: scale };
        if (!adult) attention.eyeWeights = { left: leftOpen * scale, right: rightOpen * scale };
        const { gazeSuppression, eyeEffectBadges } = evaluateExpressionUiState({ ...state, blinkWeight, attention, eyeEffects });
        return { gazeSuppression, eyeEffectBadges };
      };
      const open = sample(0);
      assert.equal(open.gazeSuppression?.tone ?? null, eye ? 'info' : null);
      assert.equal(open.eyeEffectBadges.tears.visibility?.tone ?? null, eye ? 'info' : null);
      assert.equal(open.eyeEffectBadges.iris?.visibility?.tone ?? null, !adult && eye ? 'info' : null);
      for (const blinkWeight of [.4, .999985, 1 - 1e-5, 1]) {
        assert.deepEqual(sample(blinkWeight), open, `${expression} at blink weight ${blinkWeight}`);
      }
    }
  });
}

test('automatic blink handling preserves true suppression by closed, occupied, or dynamic faces', () => {
  const gaze = { available: true, gaze: 'right', eyeWeight: 0 };
  for (const [characterId, expression] of [
    ['cyrene', 'closed_smile'], ['mini-cyrene', 'flustered'], ['mem', 'wink'], ['mem', 'closed'],
  ]) {
    const adult = characterId === 'cyrene';
    const occupied = expression === 'flustered', wink = expression === 'wink';
    const tears = effect(.7, .7, { left: 0, right: wink ? .7 : 0, closedLeft: occupied ? 0 : .7, closedRight: occupied || wink ? 0 : .7 });
    const eyes = { ...gaze, eyeWeights: { left: 0, right: 0 } };
    for (const blinkWeight of [0, .4, 1]) {
      const ui = evaluateExpressionUiState(viewState(characterId, expression, {
        blinkWeight, attention: eyes, eyeEffects: { tears, ...(!adult && { hearts: effect(.7, .7, { left: 0, right: 0 }) }) },
      }));
      assert.equal(ui.gazeSuppression.tone, 'warning', expression);
      assert.equal(ui.eyeEffectBadges.tears.visibility.tone, occupied ? 'warning' : 'info', expression);
      if (adult) assert.equal(ui.eyeEffectBadges.tears.visibility.label, '闭眼 · 双侧睫缝泪水');
      else assert.equal(ui.eyeEffectBadges.iris.visibility.tone, 'warning', expression);
    }
  }
  for (const patch of [{ postureFaceLocked: true }]) {
    const ui = evaluateExpressionUiState(viewState('cyrene', 'neutral', { ...patch, blinkWeight: 1, attention: gaze }));
    assert.equal(ui.gazeSuppression.tone, 'warning');
  }
});

test('partial blinks preserve sampled eye visibility during a change of overlay', () => {
  const blinkWeight = .999985;
  const left = .5 * (1 - blinkWeight);
  const right = 1 - blinkWeight;
  const ui = evaluateExpressionUiState(viewState('mem', 'starry,wink_left', {
    blinkWeight,
    attention: { available: true, gaze: 'right', eyeWeights: { left, right } },
    eyeEffects: { stars: effect('auto', 1, { left, right }) },
  }));
  assert.equal(ui.gazeSuppression, null);
  assert.equal(ui.eyeEffectBadges.iris.visibility, null);
});

test('the adult blink peak preserves the sampled waterline while a held eye releases', () => {
  const state = viewState('cyrene', 'shy', {
    baseWeights: { shy: 1 }, heldEyeWeights: { left: 1 },
  });
  const describe = (blinkWeight) => evaluateExpressionUiState({
    ...state, blinkWeight,
    eyeEffects: { tears: effect(.7, .7, { left: 0, right: .7 * (1 - blinkWeight), closedLeft: .7 }) },
  }).eyeEffectBadges.tears.visibility;
  assert.equal(describe(0).label, '左眼闭合 · 睁眼水线 + 闭眼泪水');
  assert.deepEqual(describe(1), describe(0));
});

test('tear slots reset manual, automatic and frozen states independently of eye locks and CLI defaults', () => {
  const view = (expression, tears, extra) => evaluateExpressionUiState(viewState('cyrene', expression, { eyeEffects: { tears }, ...extra }));
  const held = view('closed_smile', effect(.9, .9, { left: 0, right: 0, closedLeft: .9, closedRight: .9 }), { tearTrail: 'stream' });
  assert.ok(held.eyeLayerLockReason && held.slots.tears.selected);
  assert.equal(held.slots.tears.label, '开启 · 双颊泪流定格');
  assert.equal(held.selectionCli, '--expression closed_smile --tears 1 --tear-trail stream');
  const auto = view('hold_tears', effect('auto', 1), { tearTrail: 'off' });
  assert.equal(auto.slots.tears.id, null);
  assert.equal(auto.slots.tears.label, '开启');
  assert.equal(auto.selectionCli, '--expression hold_tears');
  const off = view('hold_tears', effect(0, 0));
  assert.equal(off.slots.tears.resetValue, 'auto'); assert.ok(off.slots.tears.id);
  assert.equal(off.slots.tears.label, '关闭');
  assert.equal(off.selectionCli, '--expression hold_tears --tears 0');
});

test('composer CLI keeps requested iris strengths and explicit overrides, omitting automatic or unsupported effects', () => {
  const summary = (id, stars, hearts, supported = ['stars', 'hearts']) => {
    const base = id === 'mem' ? 'starry' : 'neutral';
    return evaluateExpressionUiState(viewState(id, base, {
      capabilities: { eyeEffects: supported },
      eyeEffects: { stars: effect(stars, 0), hearts: effect(hearts, 0) },
    })).selectionCli;
  };
  assert.equal(summary('mini-cyrene', .65, 0), '--expression neutral --stars 0.65 --hearts 0');
  assert.equal(summary('mem', 0, .42), '--expression starry --stars 0 --hearts 0.42');
  assert.equal(summary('mem', 0, 0), '--expression starry --stars 0 --hearts 0');
  assert.equal(summary('mem', 0, 'auto'), '--expression starry --stars 0');
  assert.equal(summary('mem', 'auto', 'auto'), '--expression starry');
  assert.equal(summary('cyrene', 1, 0, []), '--expression neutral');
});

test('dark eyes and sweat expose only supported manual requests in composer slots and CLI', () => {
  const describe = (id, darkEyes, sweat, supported) => evaluateExpressionUiState(viewState(id, 'shy', {
    capabilities: { eyeEffects: supported },
    eyeEffects: { darkEyes: effect(darkEyes, Number(darkEyes) || 0), sweat: { requested: sweat, weight: Number(sweat !== 0) } },
  }));
  const manual = describe('mini-cyrene', .6, .13, ['darkEyes', 'sweat']);
  assert.equal(manual.selectionCli, '--expression shy --dark-eyes 1 --sweat 0.13');
  assert.equal(manual.slots.darkEyes.label, '开启');
  assert.equal(manual.slots.sweat.label, '开启');
  assert.equal(manual.eyeEffectBadges.sweat.label, '手动开启');
  const automatic = describe('mem', 'auto', 'auto', ['darkEyes', 'sweat']);
  assert.equal(automatic.selectionCli, '--expression shy');
  assert.ok(automatic.slots.darkEyes.available && !automatic.slots.sweat.available);
  assert.equal(automatic.eyeEffectBadges.sweat.label, '自动 · 来自「害羞」');
  const pending = evaluateExpressionUiState(viewState('mem', 'aggrieved', {
    paused: true, effectiveExpression: 'shy', capabilities: { eyeEffects: ['sweat'] },
    eyeEffects: { sweat: { requested: 'auto', weight: 1 } },
  }));
  assert.equal(pending.eyeEffectBadges.sweat.label, '自动 · 来自「害羞」');
  assert.equal(pending.selectionCli, '--expression aggrieved');
  assert.equal(describe('mem', 0, 0, ['darkEyes', 'sweat']).selectionCli, '--expression shy --dark-eyes 0 --sweat 0');
  for (const [id, capabilities, cli] of [
    ['cyrene', ['darkEyes'], '--expression shy --dark-eyes 1'], ['mem', [], '--expression shy'],
  ]) {
    const ui = describe(id, 1, 1, capabilities);
    assert.equal(ui.selectionCli, cli);
    assert.ok(!ui.slots.sweat.available && !ui.eyeEffectBadges.sweat);
    assert.equal(Boolean(ui.eyeEffectBadges.darkEyes), capabilities.includes('darkEyes'));
  }
});

test('one iris tone slot reports the selected side, CLI switch and natural reset', () => {
  function tone(dark, bright) {
    return evaluateExpressionUiState(viewState('cyrene', 'shy,wink_left', {
      capabilities: { eyeEffects: ['darkEyes', 'brightEyes'] },
      eyeEffects: { darkEyes: effect(dark, Number(dark) || 0),
        brightEyes: effect(bright, Number(bright) || 0, { left: 0, right: Number(bright) || 0 }) },
    }));
  }
  const lit = tone('auto', 1);
  assert.equal(lit.slots.darkEyes.label, '亮眸微光');
  assert.equal(lit.selectionCli, '--expression shy,wink_left --bright-eyes 1');
  assert.equal(lit.eyeEffectBadges.darkEyes.visibility.label, '左眼闭合 · 仅右眼显示亮眸微光');
  assert.equal(tone(1, 'auto').slots.darkEyes.label, '暗眸');
  assert.equal(tone('auto', 'auto').slots.darkEyes.id, null);
  assert.equal(tone(0, 0).slots.darkEyes.label, '自然');
});

test('dark-eye visibility follows sampled lids through a blink, including one-sided and closed poses', () => {
  for (const id of Object.keys(closedFaces)) {
    for (const [expression, left, right, badgeText] of [
      ['shy', 1, 1, null], ['shy,wink_left', 0, 1, '左眼闭合 · 仅右眼显示暗眸'],
      ['shy,wink_right', 1, 0, '右眼闭合 · 仅左眼显示暗眸'], ['closed_smile', 0, 0, '双眼闭合或被占用 · 暗眸暂隐'],
      ['shy,wink_right', 1, .5, null],
    ]) {
      for (const blinkWeight of [0, .4, .999999, 1]) {
        const scale = 1 - blinkWeight;
        const eyeOpenness = { left: left * scale, right: right * scale, unblinkedLeft: left, unblinkedRight: right };
        const pose = id === 'cyrene' ? { baseWeights: { closed_smile: Number(!left && !right) },
          heldEyeWeights: { left: 1 - left, right: 1 - right } } : { eyeOpenness };
        const { eyeEffectBadges } = evaluateExpressionUiState(viewState(id, expression, {
          ...pose, blinkWeight, capabilities: { eyeEffects: ['darkEyes'] },
          eyeEffects: { darkEyes: effect(.6, .6, { left: scale < 1e-5 ? 0 : .6 * left * scale, right: scale < 1e-5 ? 0 : .6 * right * scale }) },
        }));
        assert.equal(eyeEffectBadges.darkEyes.visibility?.label ?? null, badgeText, `${id} ${expression} ${blinkWeight}`);
      }
    }
  }
});
