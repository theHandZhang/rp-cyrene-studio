import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAND_GESTURE_IDS } from '../../src/animation/posture-controller.js';
import { createCharacterPanel } from '../../src/ui/character-panel.js';
import { COMPANION_EXPRESSION_PROFILES } from '../../src/animation/companion-expressions.js';

class Element {
  children = []; listeners = new Map(); attributes = new Map(); dataset = {}; value = ''; disabled = false; hidden = false; checked = false;
  setAttribute(key, value) { this.attributes.set(key, value); }
  append(...items) { this.children.push(...items); }
  querySelector(selector) { return this.children.find(child => '.' + child.className === selector); }
  get lastElementChild() { return this.children.at(-1); }
  get childNodes() { return this.children; }
  replaceChildren(...items) { this.children = items; }
  addEventListener(event, callback) { this.listeners.set(event, callback); }
  removeEventListener(event, callback) { if (this.listeners.get(event) === callback) this.listeners.delete(event); }
  fire(event) { return this.listeners.get(event)?.(); }
  get selectedOptions() { return this.children.filter(child => child.value === this.value); }
}
function setup(optionalPostures = [], adultFace = 'proud') {
  const elements = Object.fromEntries(['expression-grid', 'expression-brow-options', 'expression-eye-options', 'expression-mouth-options', 'expression-ear-options', 'posture-grid', 'posture-samples', 'posture-sample-grid'].map(id => [id, new Element()]));
  elements['cyrene-form-controls'] = new Element();
  elements['cyrene-form-status'] = new Element();
  for (const id of ['normal', 'technique']) {
    const button = new Element();
    button.dataset.cyreneForm = id;
    elements[`cyrene-form-${id}`] = button;
  }
  const adultExpression = new Element(), adultPosture = new Element(), adultEye = new Element(), adultEar = new Element();
  adultExpression.dataset.expression = adultFace; adultPosture.dataset.posture = 'pray';
  const label = new Element(); label.className = 'expression-label';
  label.append({ textContent: '基础脸' }); adultExpression.append(label);
  adultEye.dataset.sample = 'wink'; adultEar.dataset.sample = 'ear_twitch';
  for (const node of [adultExpression, adultEye, adultEar]) {
    const badge = new Element(); badge.className = 'expression-index'; badge.textContent = node === adultExpression ? '02' : '';
    node.append(badge);
  }
  elements['expression-grid'].append(adultExpression); elements['posture-grid'].append(adultPosture);
  for (const id of optionalPostures) {
    const button = new Element();
    button.dataset.posture = id;
    button.dataset.verifiedPosture = '';
    button.hidden = true;
    elements['posture-grid'].append(button);
  }
  elements['expression-eye-options'].append(adultEye); elements['expression-ear-options'].append(adultEar);
  const prior = globalThis.document;
  globalThis.document = { getElementById: id => elements[id], createElement: () => new Element(), createTextNode: text => ({ textContent: text }) };
  let state;
  const calls = [], events = [];
  const viewer = { ready: true, getViewState: () => state, getDebugState: () => state,
    setExpression(id) { calls.push([state.characterId, 'expression', id]); state.expression = id; return true; },
    setPosture(id) { calls.push([state.characterId, 'action', id]); state.action = id; return true; },
    setRenderFeatures(patch) { calls.push([state.characterId, 'features', patch]); Object.assign(state.characterRender.features, patch); return true; } };
  const panel = createCharacterPanel({ getViewer: () => viewer, onEvent: (text, type = 'info') => events.push([text, type]) });
  const set = (id, overrides = {}) => { state = { characterId: id, expression: 'neutral', action: 'idle',
    expressionOptions: [{ id: 'neutral', label: '默认' }, { id: 'happy', label: `${id}开心` }],
    actionOptions: [{ id: 'idle', label: `${id}待机`, loop: true }, { id: 'talk', label: '交谈', loop: false }],
    characterRender: { status: 'enhanced', available: { toon: true, rim: true, hairBlend: id === 'mini-cyrene', emission: false }, features: { toon: true, rim: false, hairBlend: id === 'mini-cyrene', emission: false } }, ...overrides };
    panel.paint(state, viewer.ready); return state; };
  return { elements, panel, viewer, set, calls, events, finish() { globalThis.document = prior; } };
}
test('the adult form controls reflect the displayed form, allow retry and stay hidden for companions', async () => {
  const x = setup();
  const controls = x.elements['cyrene-form-controls'], status = x.elements['cyrene-form-status'];
  const normal = x.elements['cyrene-form-normal'], technique = x.elements['cyrene-form-technique'];
  const capabilities = { cyreneForm: true };
  try {
    x.viewer.setCyreneForm = async value => { x.calls.push(value); return true; };
    x.set('cyrene', { capabilities });
    assert.equal(normal.attributes.get('aria-pressed'), 'true');
    await technique.fire('click');
    assert.deepEqual(x.calls, ['technique']);
    x.set('cyrene', { capabilities, cyreneForm: 'normal', cyreneFormLoading: true });
    assert.equal(normal.attributes.get('aria-pressed'), 'true');
    assert.equal(technique.disabled, true);
    assert.equal(normal.disabled, false);
    await normal.fire('click');
    assert.match(status.textContent, /正在加载/);
    x.set('cyrene', { capabilities, cyreneForm: 'normal', cyreneFormError: '加载失败' });
    assert.equal(technique.disabled, false);
    assert.equal(status.textContent, '加载失败');
    await technique.fire('click');
    for (const id of ['mem', 'mini-cyrene']) {
      x.set(id);
      assert.equal(controls.hidden, true);
      await technique.fire('click');
    }
    x.set('cyrene', { capabilities, cyreneForm: 'technique' });
    assert.equal(controls.hidden, false);
    assert.equal(technique.attributes.get('aria-pressed'), 'true');
    assert.equal(status.textContent, '');
    await normal.fire('click');
    assert.deepEqual(x.calls, ['technique', 'normal', 'technique', 'normal']);
  } finally { x.finish(); }
});
test('form events report successful changes, failures and a superseding normal selection once', async () => {
  const x = setup();
  const technique = x.elements['cyrene-form-technique'], normal = x.elements['cyrene-form-normal'];
  const capabilities = { cyreneForm: true };
  try {
    x.set('cyrene', { capabilities, cyreneForm: 'normal' });
    x.viewer.setCyreneForm = async () => true;
    await technique.fire('click');
    x.set('cyrene', { capabilities, cyreneFormError: '纹理校验失败' });
    x.viewer.setCyreneForm = async () => false;
    await technique.fire('click');
    const late = Promise.withResolvers();
    x.viewer.setCyreneForm = id => id === 'technique' ? late.promise : Promise.resolve(true);
    const pending = technique.fire('click');
    x.set('cyrene', { capabilities, cyreneForm: 'normal', cyreneFormLoading: true });
    await normal.fire('click');
    late.resolve(false);
    await pending;
    assert.deepEqual(x.events, [['已切换到秘技形态', 'info'], ['纹理校验失败', 'error'], ['已取消秘技形态加载', 'info']]);
  } finally { x.finish(); }
});

test('disposal restores static cards and labels, detaches listeners and ignores late form results', async () => {
  const x = setup(['wave'], 'closed_smile');
  try {
    const grids = ['expression-grid', 'expression-eye-options', 'expression-ear-options', 'posture-grid'];
    const templates = grids.map(id => [...x.elements[id].children]);
    const label = templates[0][0].querySelector('.expression-label');
    assert.ok(label.children.length > 1);
    const late = Promise.withResolvers();
    x.viewer.setCyreneForm = () => late.promise;
    x.set('cyrene', { capabilities: { cyreneForm: true } });
    const pending = x.elements['cyrene-form-technique'].fire('click');
    x.set('mini-cyrene', { actionOptions: [{ id: 'talk', sampleTime: 1 }] });
    x.panel.dispose(); x.panel.dispose();
    for (const [i, id] of grids.entries()) assert.deepEqual(x.elements[id].children, templates[i]);
    assert.equal(label.children.length, 1);
    for (const id of ['posture-sample-grid', 'expression-brow-options', 'expression-mouth-options']) {
      assert.equal(x.elements[id].children.length, 0);
    }
    for (const node of [x.elements['cyrene-form-normal'], x.elements['cyrene-form-technique']]) {
      assert.equal(node.listeners.size, 0);
    }
    late.resolve(false);
    await pending;
    assert.deepEqual(x.events, []);
  } finally { x.finish(); }
});
test('shared grids restore the exact adult controls and never rebuild cards on periodic paints', () => {
  const x = setup(); try {
    const grids = ['expression-grid', 'expression-eye-options', 'expression-ear-options', 'posture-grid'];
    const adultControls = grids.map(id => [...x.elements[id].children]);
    const expressionOptions = [{ id: 'happy', label: '开心' }, { id: 'wink_left', label: '左眼闭合', layer: 'eye' }];
    x.set('mini-cyrene', { expressionOptions });
    const happy = x.elements['expression-grid'].children[0];
    const eye = x.elements['expression-eye-options'].children[0];
    assert.equal(happy.dataset.expression, 'happy');
    assert.equal(eye.dataset.expression, 'wink_left');
    x.set('mini-cyrene', { expressionOptions, expression: 'happy,wink_left', transitioning: true });
    assert.equal(x.elements['expression-grid'].children[0], happy);
    assert.equal(x.elements['expression-eye-options'].children[0], eye);
    x.set('mem'); x.set('cyrene', { actionOptions: [{ id: 'pray', loop: true }], expressionOptions: [{ id: 'wink', layer: 'eye' }, { id: 'ear_twitch', layer: 'ears' }] });
    for (const [index, id] of grids.entries()) {
      assert.deepEqual(x.elements[id].children, adultControls[index]);
      assert.equal(x.elements[id].children[0], adultControls[index][0]);
    }
    assert.equal(x.calls.length, 0);
  } finally { x.finish(); }
});

test('overlay badges follow displayed layers and skip missing capabilities regardless of catalog order', () => {
  const x = setup();
  try {
    const options = [{ id: 'ear_down', layer: 'ears' }, { id: 'neutral' }, { id: 'wink_left', layer: 'eye' },
      { id: 'happy' }, { id: 'mouth_o', layer: 'mouth' }, { id: 'brow_soft', layer: 'brow' }];
    const numbers = () => ['brow', 'eye', 'mouth', 'ear'].flatMap(layer =>
      x.elements['expression-' + layer + '-options'].children.map(card => [card.dataset.expression, card.querySelector('.expression-index').textContent]));
    x.set('mem', { expressionOptions: options });
    assert.deepEqual(numbers(), [['brow_soft', '02'], ['wink_left', '03'], ['mouth_o', '04'], ['ear_down', '05']]);
    x.set('mem', { expressionOptions: options.filter(row => row.layer !== 'brow') });
    assert.deepEqual(numbers(), [['wink_left', '02'], ['mouth_o', '03'], ['ear_down', '04']]);
  } finally { x.finish(); }
});
test('native wink is a persistent expression card and action completion restores idle selection', () => {
  const x = setup(); try {
    x.set('mini-cyrene', { expressionOptions: [{ id: 'neutral', label: '默认' }, { id: 'wink', label: '单眼笑', blocksEyeOverlay: true }], expression: 'wink', action: 'talk' });
    const wink = x.elements['expression-grid'].children[1];
    assert.equal(wink.dataset.expression, 'wink');
    assert.equal(wink.dataset.gesture, undefined);
    assert.equal(wink.dataset.category, 'joy');
    assert.match(wink.children[1].children[0].textContent, /持续/);
    assert.equal(wink.children[1].children[1].textContent, '占眼');
    x.set('mini-cyrene', { action: 'idle' });
    assert.equal(x.elements['posture-grid'].children[0].attributes.get('aria-pressed'), 'true');
    assert.equal(x.elements['posture-grid'].children.length, 1, 'Uncapturable one-shots are excluded');
  } finally { x.finish(); }
});
test('new companion recipes carry distinct labels/categories without stealing legacy keyboard shortcuts', () => {
  const x = setup(); try {
    const legacy = ['neutral', 'smile', 'happy', 'closed_smile', 'wink', 'surprise', 'concerned', 'closed'].map(id => ({ id, label: id }));
    for (const id of ['mini-cyrene', 'mem']) {
      const extra = COMPANION_EXPRESSION_PROFILES[id].expressions;
      x.set(id, { expressionOptions: [...legacy, ...extra], expression: 'sleepy' });
      const buttons = x.elements['expression-grid'].children; assert.equal(buttons.length, legacy.length + extra.length);
      assert.deepEqual(buttons.slice(0, 8).map(b => b.children.at(-1).textContent), ['0', '1', '2', '3', '4', '5', '6', '7']);
      for (const [index, row] of extra.entries()) {
        const card = buttons[index + 8]; assert.equal(card.children.length, 2, 'No new 8/Wink shortcut');
        assert.equal(card.children[1].textContent, row.label); assert.equal(card.dataset.category, row.category);
        assert.equal(card.title, row.description); assert.equal(card.children[1].children[0].textContent, row.description);
        const tag = { teary: '含泪眼', starry: '含星眼', flustered: '占眼', squeeze_eyes: '占眼', cozy: '占眼', laugh: '占眼' }[row.id];
        if (tag) assert.equal(card.children[1].children[1].textContent, tag);
      }
      x.panel.paint({ characterId: id, expressionOptions: [...legacy, ...extra], actionOptions: [{ id: 'idle', label: `${id}待机`, loop: true }, { id: 'talk', label: '交谈', loop: false }], expression: 'proud' }, true);
      assert.equal(x.elements['expression-grid'].children[13], buttons[13], 'Periodic paints must preserve card focus');
    }
  } finally { x.finish(); }
});

test('the inspector groups sampled postures and labels static poses and eye overlays', () => {
  const x = setup(); try {
    x.set('mem', {
      actionOptions: [
        { id: 'idle', label: '待机', loop: true },
        { id: 'observe', label: '好奇观察', loop: false, sampleTime: 2.5 },
        { id: 'lean_in', label: '前倾凑近', loop: true, pose: true, sourceSampleTime: .55 },
      ],
      expressionOptions: [{ id: 'neutral', label: '默认' }, { id: 'wink_left', label: '左眼闭合', layer: 'eye', category: 'local' }],
    });
    const [sample] = x.elements['posture-sample-grid'].children;
    assert.equal(x.elements['posture-samples'].hidden, false);
    assert.equal(x.elements['posture-sample-grid'].children.length, 1);
    assert.equal(sample.dataset.postureSample, 'observe');
    assert.equal(sample.children[0].textContent, '好奇观察定格');
    assert.equal(sample.children[1].textContent, '截图代表帧 · 2.5 s');
    assert.equal(x.elements['posture-grid'].children[1].children[1].textContent, '持续保持');
    assert.deepEqual(x.elements['expression-grid'].children.map(button => button.dataset.expression), ['neutral']);
    const [eye] = x.elements['expression-eye-options'].children;
    assert.equal(eye.dataset.expression, 'wink_left');
    assert.equal(eye.children[1].textContent, '左眼闭合');
    assert.ok(eye.children[1].children[0].hidden, 'The replacement caption appears only on available alternatives');
    assert.equal(x.elements['expression-ear-options'].children.length, 0);
    const talk = { id: 'talk', label: '交谈', loop: false, sampleTime: 1.2 };
    x.set('cyrene', { actionOptions: [talk] });
    const [adultSample] = x.elements['posture-sample-grid'].children;
    assert.equal(x.elements['posture-samples'].hidden, false);
    assert.equal(adultSample.dataset.postureSample, 'talk');
    assert.equal(adultSample.children[0].textContent, '交谈定格');
    assert.equal(adultSample.children[1].textContent, '截图代表帧 · 1.2 s');
    x.set('cyrene');
    assert.equal(x.elements['posture-samples'].hidden, true);
    assert.equal(x.elements['posture-sample-grid'].children.length, 0);
  } finally { x.finish(); }
});

test('adult gesture cards follow each loaded binding and stay separate from one-shot samples', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const buttons = html.match(/<button\b[^>]*\bdata-verified-posture\b[^>]*>/gu);
  const ids = buttons.map(tag => tag.match(/\bdata-posture="([^"]+)"/u)[1]);
  assert.deepEqual(ids, HAND_GESTURE_IDS);
  for (const tag of buttons) {
    assert.match(tag, /\bhidden\b/u);
    assert.match(tag, /\bdisabled\b/u);
  }
  const x = setup(ids);
  const gestures = ids.map(id => ({ id, loop: true }));
  const cards = () => x.elements['posture-grid'].children;
  try {
    for (const available of [gestures, [], ...gestures.map(gesture => [gesture]), gestures.slice(0, 5), gestures.slice(-2)]) {
      x.set('cyrene', { actionOptions: available });
      const optional = cards().filter(button => button.dataset.verifiedPosture !== undefined);
      assert.deepEqual(optional.map(button => button.dataset.posture), available.map(row => row.id));
      assert.ok(optional.every(button => !button.hidden));
      assert.equal(x.elements['posture-sample-grid'].children.length, 0);
    }
    for (const character of ['mem', 'mini-cyrene']) {
      x.set(character, { actionOptions: [{ id: 'idle', label: '待机', loop: true }] });
      assert.deepEqual(cards().map(button => button.dataset.posture), ['idle']);
      x.set('cyrene', { actionOptions: [...gestures, { id: 'talk', label: '交谈一次', loop: false, sampleTime: .5 }] });
      assert.deepEqual(cards().map(button => button.dataset.posture), ids);
      assert.deepEqual(x.elements['posture-sample-grid'].children.map(button => button.dataset.postureSample), ['talk']);
    }
  } finally { x.finish(); }
});
