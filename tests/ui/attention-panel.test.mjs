import test from 'node:test';
import assert from 'node:assert/strict';
import { createAttentionPanel } from '../../src/ui/attention-panel.js';

class Element {
  listeners = new Map();
  attributes = new Map();
  dataset = {};
  disabled = true;
  textContent = '';
  constructor(text = '', dataset = {}) {
    this.textContent = text;
    this.dataset = { ...dataset };
  }
  addEventListener(type, fn) {
    this.listeners.set(type, fn);
  }
  removeEventListener(type, fn) {
    if (this.listeners.get(type) === fn) this.listeners.delete(type);
  }
  setAttribute(key, value) {
    this.attributes.set(key, value);
  }
  querySelector() {
    return null;
  }
  click() {
    this.listeners.get('click')?.();
  }
}

function setup() {
  const gazeButtons = [
    new Element('原生视线', { gaze: 'off' }),
    new Element('看向镜头', { gaze: 'camera' }),
    new Element('看向左侧', { gaze: 'left' }),
    new Element('看向右侧', { gaze: 'right' }),
    new Element('向上看', { gaze: 'up' }),
    new Element('轻轻垂眸', { gaze: 'down' }),
  ];
  const attitudeButtons = [
    new Element('恢复正位', { headAttitude: 'off' }),
    new Element('向左歪头', { headAttitude: 'tilt_left' }),
    new Element('向右歪头', { headAttitude: 'tilt_right' }),
    new Element('微微低头', { headAttitude: 'chin_down' }),
    new Element('微抬下巴', { headAttitude: 'chin_up' }),
    new Element('向左偏头', { headAttitude: 'turn_left' }),
    new Element('向右偏头', { headAttitude: 'turn_right' }),
  ];
  const statuses = {
    'attention-status': new Element(),
    'gaze-override-badge': new Element(),
    'head-attitude-status': new Element(),
  };
  const containers = {
    'panel-attention': {
      querySelectorAll: (sel) => (sel === '[data-gaze]' ? gazeButtons : []),
    },
    'head-attitude-group': {
      querySelectorAll: (sel) => (sel === '[data-head-attitude]' ? attitudeButtons : []),
    },
    ...statuses,
  };
  const state = {
    paused: false,
    attention: {
      available: true,
      reason: null,
      gaze: 'off',
      headAllowed: true,
      blockedReason: null,
      headAttitude: 'off',
      effectiveHeadAttitude: 'off',
      headAttitudeTransitioning: false,
      headAttitudeSuppressed: false,
    },
  };
  const events = [];
  const viewer = {
    ready: true,
    getViewState: () => state,
    setGaze(value) {
      state.attention.gaze = value;
      return true;
    },
    setHeadAttitude(value) {
      if (value !== 'off' && (!state.attention.headAllowed)) return false;
      state.attention.headAttitude = value;
      state.attention.effectiveHeadAttitude = state.attention.headAllowed ? value : 'off';
      state.attention.headAttitudeSuppressed = value !== 'off' && !state.attention.headAllowed;
      return true;
    },
  };
  const panel = createAttentionPanel({
    getViewer: () => viewer,
    documentObject: { getElementById: (id) => containers[id] },
    onEvent: (msg, type) => events.push({ msg, type }),
    onChange: () => panel.paint(state, viewer.ready),
  });
  const paint = () => panel.paint(state, viewer.ready);
  paint();
  return {
    panel,
    state,
    viewer,
    events,
    gazeButtons,
    attitudeButtons,
    statuses,
    paint,
    byAttitude: (id) => attitudeButtons.find((b) => b.dataset.headAttitude === id),
  };
}

test('upward gaze is selectable with chin down and clearing it keeps the head pose', () => {
  const f = setup();
  f.byAttitude('chin_down').click();
  const up = f.gazeButtons.find(button => button.dataset.gaze === 'up');
  up.click();
  assert.equal(f.state.attention.gaze, 'up');
  assert.equal(up.attributes.get('aria-pressed'), 'true');
  assert.equal(f.gazeButtons[0].attributes.get('aria-pressed'), 'false');
  f.gazeButtons[0].click();
  assert.equal(up.attributes.get('aria-pressed'), 'false');
  assert.equal(f.state.attention.gaze, 'off');
  assert.equal(f.state.attention.headAttitude, 'chin_down');
  f.panel.dispose();
});

test('head attitude buttons toggle orthogonal axes and replace same-axis choices', () => {
  const f = setup();
  assert.equal(f.byAttitude('off').attributes.get('aria-pressed'), 'true');

  f.byAttitude('tilt_left').click();
  assert.equal(f.state.attention.headAttitude, 'tilt_left');
  assert.equal(f.byAttitude('tilt_left').attributes.get('aria-pressed'), 'true');
  assert.equal(f.byAttitude('off').attributes.get('aria-pressed'), 'false');

  // Combining pitch with roll preserves roll.
  f.byAttitude('chin_down').click();
  assert.equal(f.state.attention.headAttitude, 'tilt_left,chin_down');
  assert.equal(f.byAttitude('tilt_left').attributes.get('aria-pressed'), 'true');
  assert.equal(f.byAttitude('chin_down').attributes.get('aria-pressed'), 'true');
  assert.match(f.statuses['head-attitude-status'].textContent, /--head tilt_left,chin_down/);

  // Clicking opposite roll replaces roll while keeping pitch.
  f.byAttitude('tilt_right').click();
  assert.equal(f.state.attention.headAttitude, 'tilt_right,chin_down');
  assert.equal(f.byAttitude('tilt_left').attributes.get('aria-pressed'), 'false');
  assert.equal(f.byAttitude('tilt_right').attributes.get('aria-pressed'), 'true');

  // Clicking an active chip toggles it off; reset clears all.
  f.byAttitude('tilt_right').click();
  assert.equal(f.state.attention.headAttitude, 'chin_down');
  f.byAttitude('off').click();
  assert.equal(f.state.attention.headAttitude, 'off');
  f.panel.dispose();
});

test('contact postures disable attitude edits honestly while keeping reset operable', () => {
  const f = setup();
  f.byAttitude('turn_right').click();
  f.state.attention.headAllowed = false;
  f.state.attention.headAttitudeSuppressed = true;
  f.state.attention.blockedReason = '当前动作涉及手脸接触、祈愿或身体动作过渡，头部姿态暂不可用。';
  f.paint();
  assert.equal(f.byAttitude('tilt_left').disabled, true);
  assert.equal(f.byAttitude('off').disabled, false);
  assert.match(f.statuses['head-attitude-status'].textContent, /暂缓静态头部姿态/);

  // User can clear remembered attitude while blocked.
  f.byAttitude('off').click();
  assert.equal(f.state.attention.headAttitude, 'off');

  f.state.attention.headAllowed = true;
  f.state.attention.blockedReason = null;
  // Paused transitioning state is reported honestly.
  f.state.paused = true;
  f.state.attention.headAttitude = 'chin_down';
  f.state.attention.headAttitudeTransitioning = true;
  f.paint();
  assert.match(f.statuses['head-attitude-status'].textContent, /已暂停，头部姿态过渡将在继续播放后恢复/);

  f.panel.dispose();
  assert.equal(f.byAttitude('off').disabled, true);
});

test('a companion blends out a held head pose without claiming hand contact or blocking gaze', () => {
  const f = setup();
  f.byAttitude('tilt_left').click();
  Object.assign(f.state.attention, {
    headAllowed: false, headAttitudeSuppressed: true, blockedReason: '身体姿态过渡中，请稍后再调整头部。',
  });
  f.paint();
  assert.equal(f.byAttitude('tilt_right').disabled, true);
  assert.equal(f.byAttitude('off').disabled, false);
  assert.ok(f.gazeButtons.every(button => !button.disabled));
  const message = f.statuses['head-attitude-status'].textContent;
  assert.match(message, /过渡.*恢复/);
  assert.doesNotMatch(message, /手脸接触|祈愿/);
  f.panel.dispose();
});

test('gaze suppression follows sampled side weights and preserves the requested gaze', () => {
  const f = setup();
  const badge = f.statuses['gaze-override-badge'];
  const right = f.gazeButtons.find(button => button.dataset.gaze === 'right');
  f.state.characterId = 'mem';
  assert.equal(badge.hidden, true);

  right.click();
  f.state.attention.eyeWeights = { left: 0, right: 1 };
  f.paint();
  assert.equal(badge.hidden, false);
  assert.equal(badge.textContent, '左眼闭合 · 仅右眼跟随视线');
  assert.equal(badge.dataset.tone, 'info');

  f.state.attention.eyeWeights.right = 0;
  f.paint();
  assert.match(badge.textContent, /眼部被表情占用 · 视线暂隐/u);
  assert.equal(badge.dataset.tone, 'warning');
  assert.equal(right.attributes.get('aria-pressed'), 'true');
  assert.equal(right.disabled, false);

  f.gazeButtons[0].click();
  assert.equal(badge.dataset.tone, 'muted');
  f.state.attention.eyeWeights = { left: 1, right: 1 };
  f.paint();
  assert.equal(badge.hidden, true);

  f.state.characterId = 'cyrene';
  f.state.expressionLayers = { eye: 'wink' };
  f.state.attention.eyeWeight = 1;
  right.click();
  assert.match(badge.textContent, /单眼闭合 · 仅睁开侧/u);
  f.state.attention.eyeWeight = 0;
  f.paint();
  assert.match(badge.textContent, /闭眼\/动作中 · 视线暂隐/u);
  f.viewer.ready = false;
  f.paint();
  assert.equal(badge.hidden, true);
  f.panel.dispose();
});

test('automatic blinks keep the rendered gaze badge steady for open and held eyes', () => {
  const f = setup();
  const badge = f.statuses['gaze-override-badge'];
  const right = f.gazeButtons.find((button) => button.dataset.gaze === 'right');
  right.click();

  for (const [characterId, eye, label] of [
    ['cyrene', 'wink_left', '左眼闭合 · 仅右眼可见视线'],
    ['mini-cyrene', 'wink_right', '右眼闭合 · 仅左眼跟随视线'],
    ['mem', 'wink_left', '左眼闭合 · 仅右眼跟随视线'],
  ]) {
    f.state.characterId = characterId;
    for (const blinkWeight of [0, .999985, 1, 0]) {
      f.state.blinkWeight = blinkWeight;
      const open = 1 - blinkWeight;
      f.state.expressionLayers = { base: 'neutral' };
      f.state.attention.eyeWeight = open;
      f.state.attention.eyeWeights = { left: open, right: open };
      f.paint();
      assert.equal(badge.hidden, true, `${characterId} at ${blinkWeight}`);

      f.state.expressionLayers.eye = eye;
      f.state.attention.eyeWeights[eye === 'wink_left' ? 'left' : 'right'] = 0;
      f.paint();
      assert.equal(badge.hidden, false);
      assert.equal(badge.textContent, label);
      assert.equal(badge.dataset.tone, 'info');
      assert.equal(right.attributes.get('aria-pressed'), 'true');
    }
  }
  f.state.characterId = 'cyrene';
  f.state.expressionLayers.eye = 'wink_right';
  f.gazeButtons[0].click();
  assert.equal(badge.textContent, '右眼闭合 · 仅左眼可见视线');
  assert.equal(badge.dataset.tone, 'muted');
  f.panel.dispose();
});
