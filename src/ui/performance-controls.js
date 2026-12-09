import { toggleExpression } from '../animation/expression-selection.js';
import { demoMode } from '../resources/build-profile.js';
import { evaluateExpressionUiState, expressionOptionLabel } from './expression-ui-state.js';
const blushPresets = { warm50: [0.5, 0.5], shy80: [0.8, 0.65], ears75: [0, 0.75], off: [0, 0] };
const manual = (value) => ({ mode: 'manual', value });
const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const text = (id, value) => {
  if ($(id).textContent !== value) $(id).textContent = value;
};
const pressed = (button, on) => button.setAttribute('aria-pressed', String(on));
const pct = (value) => `${Math.round((value ?? 0) * 100)}%`;
const expressionId = (button) => button.dataset.expression ?? button.dataset.sample;

function paintNote(id, message) {
  $(id).hidden = !message;
  text(id, message);
}

function paintBadge(id, badge) {
  paintNote(id, badge?.label ?? '');
  $(id).dataset.tone = badge?.tone ?? 'muted';
}

function paintChoice(button, item, ready) {
  const conflict = ready && Boolean(item?.lockReason);
  button.disabled = !ready || !item || conflict;
  button.dataset.conflict = String(conflict);
  pressed(button, ready && Boolean(item?.selected));
  return conflict;
}

function paintOverlay(prefix, name, slot, items, lock, ready) {
  const section = prefix === 'eye' ? $('expression-wink-group') : $(`expression-${prefix}-layer`);
  const conflict = ready && Boolean(lock);
  section.hidden = !slot.available;
  section.dataset.conflict = String(conflict);
  paintBadge(`expression-${prefix}-status`, {
    label: conflict ? '暂不可用' : slot.id ? '已叠加' : '可组合',
    tone: conflict ? 'warning' : slot.id ? 'info' : 'muted',
  });
  if (prefix === 'eye' || prefix === 'ear') paintNote(`expression-${prefix}-lock`, conflict ? `${lock}。` : '');
  for (const button of $(`expression-${prefix}-options`).children) {
    const id = expressionId(button);
    const item = items.find(row => row.id === id);
    paintChoice(button, item, ready);
    const replacement = !button.disabled && item.replaces;
    if (replacement) button.dataset.replaces = replacement;
    else delete button.dataset.replaces;
    const note = button.querySelector('.expression-replacement');
    note.hidden = !replacement;
    const caption = replacement ? `替换：${replacement}` : '';
    if (note.textContent !== caption) note.textContent = caption;
    if (!ready || !item) button.title = '当前资源不可用';
    else if (item.lockReason) button.title = item.lockReason;
    else if (demoMode) button.title = replacement
      ? `替换当前${name}叠加「${replacement}」` : item.selected ? '再次点击取消叠加' : item.label;
    else if (replacement) button.title = `替换当前${name}叠加：${replacement}（--expression ${id}）`;
    else button.title = `--expression ${id}${item.selected ? ' · 再点取消' : ''}`;
  }
}

export function createPerformanceControls({ viewer, guard, log }) {
  let character = null,
    filter = 'all';
  const expressionGrid = $('expression-grid'),
    postureGrid = $('posture-grid'),
    postureSamples = $('posture-sample-grid');
  const tearControls = $('eye-effects-controls');
  const irisControls = $('iris-effect-controls'), irisEffect = $('iris-effect');
  const irisStrength = $('iris-strength-value');
  const tearPresets = all('[data-tears]'), trailPresets = all('[data-tear-trail]');
  const darkPresets = all('[data-dark-eyes]'), brightPreset = document.querySelector('[data-bright-eyes]');
  const toneLabel = document.querySelector('[data-expression-slot="darkEyes"] .slot-name');
  const sweatPresets = all('[data-sweat]');
  const filters = all('[data-exp-filter]');
  const overlayGroup = $('expression-overlays');
  const intensityButtons = all('[data-expression-intensity]');
  const slotViews = all('[data-expression-slot]').map(node => ({
    node, layer: node.dataset.expressionSlot, value: node.querySelector('.slot-value'), remove: node.querySelector('.slot-remove'),
  }));
  function applyFilters() {
    const cards = [...expressionGrid.children];
    for (const b of filters) {
      b.hidden =
        b.dataset.expFilter !== 'all' && !cards.some((c) => c.dataset.category === b.dataset.expFilter);
      pressed(b, b.dataset.expFilter === filter);
    }
    for (const b of cards) b.hidden = filter !== 'all' && b.dataset.category !== filter;
  }
  for (const b of filters)
    b.onclick = () => {
      filter = b.dataset.expFilter;
      applyFilters();
    };
  function setExpression(value) {
    if (!viewer().setExpression(value))
      throw new Error(`未应用表情 ${value}：请检查角色能力、强度或同层冲突。`);
    log(`表情：${value}`);
    return true;
  }
  function choose(id) {
    const state = viewer().getViewState();
    const { baseItems, browItems, eyeItems, mouthItems, earItems } = evaluateExpressionUiState(state);
    const item = [...baseItems, ...browItems, ...eyeItems, ...mouthItems, ...earItems].find(row => row.id === id);
    if (!item || item.lockReason) {
      log(item?.lockReason ?? '当前角色不支持该表情。');
      return false;
    }
    return setExpression(toggleExpression(state.expression, id, state.expressionOptions));
  }
  function setPosture(id) {
    if (!viewer().setPosture(id)) throw new Error(`当前角色不支持该动作：${id}`);
    log(`身体目标：${id}`);
    return true;
  }
  function setPostureSample(id) {
    if (!viewer().setPostureSample(id)) throw new Error(`当前资源没有 ${id} 的定格帧。`);
    log(`动作定格：${id}`);
    return true;
  }
  function setBlush(patch) {
    const result = viewer().setBlush(patch);
    if (!result) log('泛红设置未应用。', 'error');
    return result;
  }
  function setEyeEffect(id, value) {
    if (!viewer().setEyeEffects({ [id]: value })) throw new Error(`当前角色无法使用该特效（${id}）。`);
  }
  function setIrisTone(mode) {
    const active = viewer();
    const patch = { darkEyes: mode === 'auto' || mode === 'bright' ? 'auto' : Number(mode === 'dark') };
    if (active.getViewState().capabilities.eyeEffects.includes('brightEyes')) {
      patch.brightEyes = mode === 'bright' ? 1 : 'auto';
    }
    if (!active.setEyeEffects(patch)) throw new Error('眼神设置未应用。');
  }
  brightPreset.onclick = guard(() => setIrisTone('bright'));
  for (const b of darkPresets) b.onclick = guard(() => setIrisTone(b.dataset.darkEyes === '1' ? 'dark' : 'natural'));
  for (const [id, buttons] of [['tears', tearPresets], ['sweat', sweatPresets]]) {
    for (const button of buttons) button.onclick = guard(() => {
      const value = button.dataset[id];
      setEyeEffect(id, value === 'auto' ? 'auto' : Number(value));
    });
  }
  for (const button of trailPresets) button.onclick = guard(() => {
    if (!viewer().setTearTrail(button.dataset.tearTrail)) throw new Error('当前角色无法定格脸颊泪痕。');
  });
  irisStrength.oninput = guard(() => setEyeEffect(irisEffect.value, Number(irisStrength.value) / 100));
  irisEffect.onchange = guard(() => {
    const state = viewer().getViewState();
    const patch = Object.fromEntries(['stars', 'hearts'].filter(id => state.eyeEffects?.[id]).map(id => [
      id, irisEffect.value === 'auto' ? 'auto' : Number(irisEffect.value === id),
    ]));
    if (!viewer().setEyeEffects(patch)) throw new Error('眼中图案未应用。');
  });
  for (const [grid, key, select] of [
    [expressionGrid, 'expression', choose],
    [postureGrid, 'posture', setPosture],
    [postureSamples, 'postureSample', setPostureSample],
  ]) {
    grid.onclick = guard((event) => {
      const b = event.target.closest('button');
      if (b && !b.disabled && b.dataset[key]) select(b.dataset[key]);
    });
  }
  $('reset-expression').onclick = guard(() => setExpression('neutral'));
  overlayGroup.onclick = guard((event) => {
    const button = event.target.closest('button');
    if (button && !button.disabled && expressionId(button)) choose(expressionId(button));
  });
  const removeOverlay = guard((layer) => {
    const id = viewer().getViewState().expressionLayers?.[layer];
    return id && choose(id) ? id : null;
  });
  for (const { remove, layer } of slotViews) if (remove) {
    if (layer === 'tears') {
      remove.onclick = guard(() => {
        const active = viewer(), state = active.getViewState();
        if (state.capabilities.tearTrail) active.setTearTrail('off');
        setEyeEffect('tears', 'auto');
        const { enabled } = evaluateExpressionUiState(active.getViewState()).slots.tears;
        tearPresets.find(b => Number(b.dataset.tears) === Number(enabled))?.focus({ preventScroll: true });
      });
      continue;
    }
    if (layer === 'darkEyes' || layer === 'sweat') {
      remove.onclick = guard(() => {
        if (layer === 'darkEyes') setIrisTone('auto');
        else setEyeEffect(layer, 'auto');
        (layer === 'darkEyes' ? darkPresets.find(b => b.dataset.darkEyes === '0') : sweatPresets[0])?.focus({ preventScroll: true });
      });
      continue;
    }
    remove.onclick = () => {
      const id = removeOverlay(layer);
      if (id) [...overlayGroup.querySelectorAll('button')].find(button => expressionId(button) === id)?.focus({ preventScroll: true });
    };
  }
  for (const b of intensityButtons) b.onclick = guard(() => {
    const mode = b.dataset.expressionIntensity;
    if (!viewer().setExpressionIntensity(mode)) throw new Error('当前组合无法使用该表情强度。');
    log(`表情强度：${mode === 'subtle' ? '柔和' : '标准'}`);
  });
  for (const [key, prefix] of [
    ['face', 'face-blush'],
    ['ears', 'ear-blush'],
  ]) {
    $(`${prefix}-value`).oninput = guard((e) => setBlush({ [key]: manual(Number(e.target.value) / 100) }));
  }
  for (const b of all('[data-blush-preset]'))
    b.onclick = guard(() => {
      const [face, ears] = blushPresets[b.dataset.blushPreset];
      setBlush({ face: manual(face), ears: manual(ears) });
    });
  function paint(s, ready) {
    if (character !== s.characterId) {
      character = s.characterId;
      filter = 'all';
    }
    const adult = character === 'cyrene';
    const options = s.expressionOptions ?? [],
      actions = s.actionOptions ?? [];
    const ui = evaluateExpressionUiState(s);
    $('expression-intensity').hidden = !s.capabilities?.intensity;
    paintNote('expression-intensity-lock', ready && s.capabilities.intensity ? ui.subtleLockReason : '');
    for (const b of intensityButtons) {
      const mode = b.dataset.expressionIntensity;
      const reason = mode === 'subtle' ? ui.subtleLockReason : '';
      b.disabled = !ready || !s.capabilities?.intensity || Boolean(reason);
      b.title = reason || (demoMode ? b.textContent : `--intensity ${mode}`);
      pressed(b, mode === s.expressionIntensity);
    }
    const selected = s.expressionLayers?.ids ?? [s.expression];
    const formatIds = ids => ids.map(id => expressionOptionLabel(options.find(row => row.id === id)) ?? id).join(' + ');
    const expression = formatIds(selected);
    const shownExpression = !adult && s.transitioning
      ? (s.effectiveExpression ? formatIds(s.effectiveExpression.split(',')) : s.paused ? '过渡已暂停' : '过渡中')
      : expression;
    const action = actions.find((r) => r.id === s.posture)?.label ?? '—';
    const actual = actions.find((r) => r.id === s.activePosture)?.label ?? action;
    const stage =
      {
        idle: adult ? '自然待机' : `${actual} · 定格`,
        enter: `进入${actual}`,
        hold: s.actionSample ? `${actual} · 定格` : `${actual}保持`,
        exit: `退出${actual}`,
      }[s.bodyStage] ?? '等待资源';
    for (const b of expressionGrid.children) {
      const id = b.dataset.expression;
      const item = ui.baseItems.find(row => row.id === id);
      const conflict = paintChoice(b, item, ready);
      b.title = !ready || !item ? '当前资源不可用' : item.lockReason ||
        (demoMode ? item.description || item.label : `Skill: --expression ${id}`);
      const note = b.querySelector('.expression-conflict-note');
      if (note) {
        note.hidden = !conflict;
        const caption = conflict ? item.lockHint : '';
        if (note.textContent !== caption) note.textContent = caption;
      }
    }
    for (const { node, layer, value, remove } of slotViews) {
      const slot = ui.slots[layer];
      node.hidden = !slot.available;
      node.dataset.selected = String(slot.selected ?? Boolean(slot.id));
      const label = slot.label ?? '未叠加';
      if (value.textContent !== label) value.textContent = label;
      if (!remove) continue;
      remove.hidden = !slot.id;
      const layerLock = layer === 'eye' && ui.eyeLayerLockReason;
      remove.disabled = !ready || !slot.id || Boolean(layerLock);
      if (slot.id) remove.setAttribute('aria-label', slot.resetLabel ?? `取消${slot.label}`);
    }
    paintBadge('expression-base-conflict', ready && ui.baseEyeConflict ? {
      label: `${ui.baseEyeConflict}。`,
      tone: 'info',
    } : null);
    const eyeAvailable = ui.slots.eye.available || ui.slots.tears.available || Object.values(ui.eyeEffectBadges).some(Boolean);
    $('expression-eye-layer').hidden = !eyeAvailable;
    overlayGroup.hidden = !eyeAvailable && ![ui.slots.brow, ui.slots.mouth, ui.slots.ears].some(slot => slot.available);
    paintOverlay('brow', '眉部', ui.slots.brow, ui.browItems, '', ready);
    paintOverlay('eye', '眼部', ui.slots.eye, ui.eyeItems, ui.eyeLayerLockReason, ready);
    paintOverlay('mouth', '嘴部', ui.slots.mouth, ui.mouthItems, '', ready);
    paintOverlay('ear', '耳部', ui.slots.ears, ui.earItems, '', ready);
    for (const b of postureGrid.children) {
      const row = actions.find((r) => r.id === b.dataset.posture);
      b.disabled = !ready || !row;
      pressed(b, s.posture === b.dataset.posture && !s.actionSample);
      if (!demoMode) b.dataset.skill = b.disabled ? '' : 'Skill';
      b.title = row ? (demoMode ? row.label : `--posture ${row.id}`) : '当前资源不可用';
    }
    for (const b of postureSamples.children) {
      const row = actions.find(r => r.id === b.dataset.postureSample);
      b.disabled = !ready || !row;
      pressed(b, Boolean(s.actionSample && s.posture === b.dataset.postureSample));
      if (!demoMode) b.dataset.skill = b.disabled ? '' : 'Skill';
      b.title = row ? `${demoMode ? row.label : `--posture ${row.id}`} · 原动作 ${Number(row.sampleTime.toFixed(3))} s` : '当前资源不可用';
    }
    $('reset-expression').disabled = !ready;
    $('posture-shortcut').hidden = !adult;
    const selectionStatus = s.paused && s.transitioning ? '已选择（继续播放后过渡）'
      : s.transitioning ? '正在过渡至当前组合' : s.paused ? '已暂停' : '已应用';
    text('expression-selection-status', ready ? selectionStatus : '等待角色资源。');
    if (!demoMode) paintNote('expression-selection-cli', ready ? ui.selectionCli : '');
    text('exp-count-all', String(expressionGrid.children.length));
    const { tears: tearBadges, iris: irisBadges, darkEyes: darkBadges, sweat: sweatSource } = ui.eyeEffectBadges;
    paintBadge('tear-source-badge', ready ? tearBadges?.source : null);
    paintBadge('tear-visibility-badge', ready ? tearBadges?.visibility : null);
    paintBadge('iris-source-badge', ready ? irisBadges?.source : null);
    paintBadge('iris-visibility-badge', ready ? irisBadges?.visibility : null);
    paintBadge('dark-eyes-source-badge', ready ? darkBadges?.source : null);
    paintBadge('dark-eyes-visibility-badge', ready ? darkBadges?.visibility : null);
    paintBadge('sweat-source-badge', ready ? sweatSource : null);
    $('dark-eyes-controls').hidden = !darkBadges;
    const hasBright = Boolean(s.capabilities?.eyeEffects?.includes('brightEyes') && darkBadges);
    text('dark-eyes-label', hasBright ? '瞳孔 / 眼神' : '暗眸');
    const title = hasBright ? '眼神' : '暗眸';
    if (toneLabel.textContent !== title) toneLabel.textContent = title;
    brightPreset.hidden = !hasBright;
    brightPreset.disabled = !ready || !hasBright;
    pressed(brightPreset, hasBright && ui.slots.darkEyes.id === 'brightEyes');
    for (const b of darkPresets) {
      b.disabled = !ready || !darkBadges;
      const dark = b.dataset.darkEyes === '1';
      const label = hasBright ? (dark ? '暗眸' : '自然') : (dark ? '开启' : '关闭');
      if (b.textContent !== label) b.textContent = label;
      pressed(b, Boolean(darkBadges) && ui.slots.darkEyes.id !== 'brightEyes' && ui.slots.darkEyes.selected === dark);
    }
    $('sweat-controls').hidden = !sweatSource;
    for (const b of sweatPresets) {
      b.disabled = !ready || !sweatSource;
      const sweat = s.eyeEffects?.sweat?.requested;
      pressed(b, Boolean(sweatSource) && (sweat === 'auto' ? 'auto' : String(Number(sweat > 0))) === b.dataset.sweat);
    }
    const tears = s.eyeEffects?.tears;
    tearControls.hidden = !tears;
    for (const b of tearPresets) {
      b.disabled = !ready || !tears;
      pressed(b, Boolean(tears) && Number(ui.slots.tears.enabled) === Number(b.dataset.tears));
    }
    $('tear-cheek-controls').hidden = !s.capabilities?.tearTrail;
    $('tear-trail-controls').hidden = !s.capabilities?.tearTrail;
    for (const b of trailPresets) {
      b.disabled = !ready || !s.capabilities?.tearTrail;
      pressed(b, s.tearTrail === b.dataset.tearTrail);
    }
    if (tears) {
      const help = tears.requested === 'auto'
          ? `「${adult ? '忍住眼泪' : '泪汪汪'}」默认开启眼眶泪水，可手动关闭。`
          : '点当前组合中泪水旁的 ×，恢复跟随表情。';
      text('tear-help', help);
    }
    irisControls.hidden = !irisBadges;
    irisEffect.disabled = !ready || irisControls.hidden;
    if (irisBadges) {
      for (const choice of irisEffect.options) {
        if (choice.value === 'stars' || choice.value === 'hearts') choice.disabled = !s.eyeEffects[choice.value];
      }
      const { mode, active, visibility } = irisBadges;
      irisEffect.value = mode;
      const manual = mode === 'stars' || mode === 'hearts';
      $('iris-strength').hidden = !manual;
      irisStrength.disabled = !ready || !manual;
      if (manual) {
        irisStrength.value = String(Math.round(s.eyeEffects[mode].requested * 100));
        $('iris-strength-percent').value = pct(s.eyeEffects[mode].requested);
      }
      const hidden = visibility?.tone === 'warning' ? ' · 双眼闭合或被表情占用，暂时隐藏' : '';
      const strength = typeof active?.requested === 'number' ? pct(active.requested) : '跟随表情';
      text('iris-effect-status', active
        ? `${active.label} · ${demoMode ? strength : `--${active.id} ${active.requested}`}${hidden}` : '');
    }
    text('quick-expression-count', String(expressionGrid.children.length));
    text('quick-posture-count', ready ? String(postureGrid.children.length + postureSamples.children.length) : '—');
    text('posture-helper', postureSamples.children.length
      ? (demoMode ? '选择动作定格可查看代表帧，切换姿态保留当前表情。' : '动作定格与 Skill 使用相同的代表帧，切换姿态保留当前表情。')
      : '身体姿态与表情独立。');
    text(
      'posture-note',
      adult ? 'P 切换祈愿 / 待机；动作不锁脸。' : '选择待机可恢复默认姿态。',
    );
    text('current-expression', ready ? shownExpression : '—');
    text('current-posture', action);
    text('body-stage', stage);
    text(
      'preview-status',
      !ready
        ? '等待资源就绪'
        : s.paused
          ? '已暂停'
          : s.staticPreview === false
            ? '实时播放'
            : s.previewSettled
              ? (demoMode ? '已定格' : '已定格 · 对齐 Skill 截图')
              : '正在对齐截图帧',
    );
    text('stage-posture-pill', `动作 · ${actual}`);
    text('quick-summary-expression', ready ? shownExpression : '—');
    text('quick-summary-posture', action);
    if (!demoMode) {
      text('body-stage-time', ready ? `${s.stageTime.toFixed(2)} s` : '—');
      text(
        'body-transition-status',
        !ready ? '等待资源' : s.paused ? '已暂停' : s.actionSample ? '已定格' : s.bodyTransitioning ? '阶段过渡中' : '保持姿态',
      );
      $('body-transition-status').dataset.transitioning = String(Boolean(s.bodyTransitioning));
      text('blush-weight', Number(s.faceBlushWeight ?? 0).toFixed(3));
    }
    const blushText = ready ? `脸 ${pct(s.faceBlushWeight)}${adult ? ` · 耳 ${pct(s.earBlushWeight)}` : ''}` : '—';
    text('quick-summary-blush', blushText);
    text('stage-blush-pill', `泛红 · ${blushText}`);
    $('stage-blush-pill').dataset.active = String(Boolean(s.faceBlushWeight || s.earBlushWeight));
    $('ear-blush-value').closest('.blush-channel').hidden = !adult;
    $('panel-blush').querySelector('.blush-presets-bar').hidden = !adult;
    text('blush-heading', adult ? '脸颊 / 耳朵泛红' : '脸颊泛红');
    text(
      'blush-availability',
      !ready ? '等待角色资源' : s.capabilities.blush ? (demoMode ? '拖动滑块调节泛红程度' : '手动泛红 · Skill 可用') : '当前材质不支持泛红',
    );
    for (const [key, prefix] of [
      ['face', 'face-blush'],
      ['ears', 'ear-blush'],
    ]) {
      const data = s.blush?.[key],
        available = ready && (key === 'face' ? s.capabilities.blush : s.capabilities.earBlush);
      const slider = $(`${prefix}-value`);
      slider.disabled = !available;
      slider.value = String(Math.round((data?.value ?? 0) * 100));
      $(`${prefix}-manual-value`).value = pct(data?.value);
      $(`${prefix}-effective`).value = available ? pct(data?.effective) : '—';
      $(`${prefix}-meter`).style.width = pct(data?.effective);
      text(`${prefix}-status`, available ? `手动 · ${pct(data?.value)}` : '不可用');
    }
    for (const b of all('[data-blush-preset]')) b.disabled = !adult || !ready || !s.capabilities.blush;
    applyFilters();
  }
  return {
    paint,
    choose,
    setExpression,
    setPosture,
    setPostureSample,
    setBlush,
    resetFilter() {
      filter = 'all';
    },
  };
}
