import '../ui/style.css';
import { createCommandPreview } from '../ui/command-preview.js';
import { createCharacterViewer } from '../viewer/character-viewer.js';
import { CHARACTER_IDS, initialCharacter, characterLabel } from '../characters/character-catalog.js';
import { resolveDemoStartup } from './demo-startup.js';
import { createCharacterPanel } from '../ui/character-panel.js';
import { createCharacterStylePanel } from '../ui/character-style-panel.js';
import { RUNTIME_ASSETS } from '../resources/runtime-assets.js';
import { demoMode } from '../resources/build-profile.js';
import { createAttentionPanel } from '../ui/attention-panel.js';
import { createPerformanceControls } from '../ui/performance-controls.js';

const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const text = (id, value) => {
  if ($(id).textContent !== value) $(id).textContent = value;
};
const canvas = $('avatar-canvas'),
  tabs = all('[data-character]'),
  readyControls = all('[data-requires-ready]');
const startup = resolveDemoStartup(location.search),
  startupCharacter = initialCharacter(location.search);
let viewer = null,
  disposed = false,
  latestStatus = {},
  lastPaint = -Infinity;
function logEvent(message, type = 'info') {
  message = `${characterLabel(viewer?.getViewState().characterId ?? startupCharacter)} · ${message}`;
  text('character-feedback', message);
  $('character-feedback').dataset.type = type;
}
function requireViewer() {
  if (!viewer?.ready || disposed) throw new Error('角色资源尚未就绪或渲染暂不可用。');
  return viewer;
}
function guard(fn) {
  return (...args) => {
    const fail = (e) => {
      const message = e.message ?? String(e);
      logEvent(message, 'error');
    };
    try {
      const result = fn(...args);
      paintState(true);
      return result?.then ? result.catch(fail) : result;
    } catch (e) {
      fail(e);
    }
  };
}
const hooks = { getViewer: () => viewer, onEvent: logEvent, onChange: () => paintState(true) };
const characterPanel = createCharacterPanel(hooks),
  stylePanel = createCharacterStylePanel(hooks),
  attentionPanel = createAttentionPanel(hooks);
const preview = demoMode ? null : createCommandPreview(requireViewer);
const controls = createPerformanceControls({ viewer: requireViewer, guard, log: logEvent });

let progressOwner = null;
function renderProgress(data = {}) {
  const id = data.characterId ?? startupCharacter;
  if (id !== viewer?.getViewState().characterId) return;
  progressOwner = id;
  const name = characterLabel(id), detail = data.message || data.stage || '准备角色资源…';
  text('loading-message', detail.includes(name) ? detail : `${name} · ${detail}`);
  if (data.total > 0 && Number.isFinite(data.loaded))
    $('load-progress').value = Math.min(1, data.loaded / data.total);
  else $('load-progress').removeAttribute('value');
}
async function selectCharacter(id) {
  if (disposed || !viewer || !CHARACTER_IDS.includes(id)) return false;
  const pending = viewer.selectCharacter(id),
    address = new URL(location.href);
  address.searchParams.set('character', id);
  history.replaceState(null, '', address);
  paintState(true);
  const ok = await pending;
  if (!disposed) {
    paintState(true);
    if (ok && viewer.getViewState().characterId === id) logEvent('独立角色已就绪 · 设置与镜头按角色保存');
  }
  return ok;
}
async function resetCharacter() {
  const pending = requireViewer().resetCharacter();
  controls.resetFilter();
  paintState(true);
  const ok = await pending;
  if (!disposed) {
    paintState(true);
    if (ok) logEvent('已恢复当前角色默认；其他角色保持原设置');
  }
  return ok;
}
function paintState(force = false, snapshot = null) {
  if (disposed || (!force && performance.now() - lastPaint < 160)) return;
  lastPaint = performance.now();
  const s = snapshot ?? viewer?.getViewState() ?? latestStatus,
    ready = Boolean(s.ready && viewer?.ready);
  const id = s.characterId ?? startupCharacter,
    name = characterLabel(id),
    adult = id === 'cyrene';
  if (bridge) bridge.ready = ready;
  document.body.dataset.character = id;
  document.title = `${name} · RP Cyrene Studio`;
  $('character-workspace').setAttribute('aria-labelledby', `tab-${id}`);
  $('character-workspace').setAttribute('aria-busy', String(s.characterStatus === 'loading'));
  for (const tab of tabs) {
    const selected = tab.dataset.character === id,
      status = s.characters?.[tab.dataset.character]?.status;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    tab.querySelector('.character-tab-status').textContent =
      status === 'error'
        ? '加载失败'
        : status === 'loading'
          ? '加载中'
          : status === 'ready'
            ? selected
              ? '当前角色'
              : '已保留'
            : '未加载';
  }
  text('stage-character-name', name);
  text('stage-state-owner', `${name} · 当前表现`);
  text('quick-summary-owner', `${name} · 表情`);
  text('loading-title', `正在准备${name}`);
  if (s.characterStatus !== 'loading') progressOwner = null;
  else if (progressOwner !== id) renderProgress({ characterId: id });
  text('error-title', `${name}暂未就绪`);
  text(
    'character-shortcuts',
    adult ? '当前角色快捷键：1–7 / 0 / P / Space' : '当前角色快捷键：1–7 表情 / 0 默认 / Space 暂停',
  );
  canvas.setAttribute('aria-label', `${name}独立实时3D画面，可旋转、缩放和上下左右平移镜头`);
  for (const b of readyControls) b.disabled = !ready;
  characterPanel.paint(s, ready);
  controls.paint(s, ready);
  stylePanel.paint(s, ready);
  attentionPanel.paint(s, ready);
  preview?.paint(s, ready);
  $('quality').value = s.quality ?? 'high';
  const failed = s.characterStatus === 'error' || Boolean(s.error) || s.contextLost;
  $('loading-panel').hidden = ready || failed;
  $('error-panel').hidden = !failed;
  if (failed)
    text(
      'error-message',
      s.contextLost
        ? '图形上下文暂不可用，正在等待恢复。'
        : (s.error ?? '当前角色加载失败，可重试或选择其他角色。'),
    );
  const needsPageReload = !viewer || s.rendererInitFailed;
  text('retry-load', needsPageReload ? '刷新页面重试' : '重新加载');
  $('retry-load').disabled = Boolean(s.contextLost || s.disposed);
  const zoom = s.camera?.zoom ?? 1;
  $('zoom-level').value = `${Math.round(zoom * 100)}%`;
  $('zoom-in').disabled = !ready || zoom >= (s.camera?.maxZoom ?? 4) - 1e-6;
  $('zoom-out').disabled = !ready || zoom <= (s.camera?.minZoom ?? 0.5) + 1e-6;
  for (const b of all('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === s.view));
  $('projection-toggle').setAttribute('aria-pressed', String(s.camera?.projection === 'perspective'));
  const freezeOn = s.staticPreview !== false;
  $('static-preview-toggle').setAttribute('aria-pressed', String(freezeOn));
  text('static-preview-toggle', freezeOn ? '截图定格 · 开' : '截图定格 · 关');
  $('static-preview-toggle').title = demoMode
    ? (freezeOn ? '点击播放动作与眨眼' : '点击将动作定格在代表帧')
    : freezeOn
      ? '当前开启：自动对齐并定格到 Skill 截图帧；点击切回实时播放'
      : '当前关闭：实时播放动作与眨眼；点击对齐并定格到 Skill 截图帧';
  $('live-dot').dataset.state = ready ? (s.paused ? 'paused' : 'live') : 'loading';
  $('pause-button').setAttribute('aria-pressed', String(Boolean(s.paused)));
  $('pause-button').firstChild.textContent = s.paused ? '继续 ' : '暂停 ';
  text(
    'asset-status',
    `${name} · ${ready ? (s.paused ? '已暂停' : '已就绪') : failed ? '暂不可用' : '加载中'}`,
  );
  $('asset-status').dataset.state = ready ? 'ready' : failed ? 'error' : 'loading';
  text(
    'render-mode',
    ready
      ? `WebGL · ${s.quality === 'economy' ? '节能' : '标准'}预算`
      : failed
        ? (s.contextLost ? '等待图形上下文恢复' : needsPageReload ? '请刷新页面重试' : '可切换其他角色或重试')
        : '独立加载当前角色',
  );
  if (!demoMode) {
    text('fps', ready && s.fps > 0 ? String(Math.round(s.fps)) : '—');
    text('body-time', ready ? `${s.bodyTime.toFixed(2)} s` : '—');
    text('draw-calls', ready ? s.drawCalls.toLocaleString() : '—');
    text('triangles', ready ? s.triangles.toLocaleString() : '—');
  }
}
const bridge = demoMode ? null : (window.__CYRENE_DEMO__ = {
  ready: false,
  viewer: null,
  errors: [],
  getState: () => viewer?.getDebugState() ?? latestStatus,
  getViewState: () => viewer?.getViewState() ?? latestStatus,
  selectCharacter,
  resetCharacter,
  setExpression: controls.setExpression,
  setExpressionIntensity: value => requireViewer().setExpressionIntensity(value),
  setPosture: controls.setPosture,
  setPostureSample: controls.setPostureSample,
  setCyreneForm: (id) => requireViewer().setCyreneForm(id),
  setBlush: controls.setBlush,
  setEyeEffects: (patch) => requireViewer().setEyeEffects(patch),
  setTearTrail: (value) => requireViewer().setTearTrail(value),
  setGaze: (v) => requireViewer().setGaze(v),
  setHeadAttitude: (v) => requireViewer().setHeadAttitude(v),
  resetAttention: () => requireViewer().resetAttention(),
  setStylePreset: (id) => requireViewer().setStylePreset(id),
  setLighting: (patch) => requireViewer().setLighting(patch),
  resetLighting: () => requireViewer().resetLighting(),
  setStaticPreview: (value) => requireViewer().setStaticPreview(value),
});
for (const [i, tab] of tabs.entries()) {
  tab.onclick = guard(() => selectCharacter(tab.dataset.character));
  tab.onkeydown = guard((e) => {
    const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const next = tabs[(j + tabs.length) % tabs.length];
    next.focus();
    return selectCharacter(next.dataset.character);
  });
}
for (const b of all('[data-scroll-target]'))
  b.onclick = () =>
    document.querySelector(b.dataset.scrollTarget)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
for (const b of all('[data-view]')) b.onclick = guard(() => requireViewer().setView(b.dataset.view));
const zoomBy = (factor) => requireViewer().setZoom(viewer.getViewState().camera.zoom * factor);
const pan = (x, y) => requireViewer().panView(x * 0.1, y * 0.1);
const rotate = (x, y = 0) => requireViewer().rotateView((x * Math.PI) / 12, (y * Math.PI) / 18);
const togglePause = () => requireViewer().setPaused(!viewer.getViewState().paused);
const toggleStaticPreview = () => {
  const active = requireViewer();
  const state = active.getViewState();
  const next = !state.staticPreview;
  if (state.paused) active.setPaused(false);
  if (!active.setStaticPreview(next)) throw new Error('当前无法切换定格模式。');
  logEvent(next ? (demoMode ? '已开启截图定格' : '已开启截图定格 · 画面对齐 Skill 导出帧') : '已关闭截图定格 · 恢复实时播放与眨眼');
  return true;
};
for (const [id, fn] of Object.entries({
  'retry-load': () => {
    const state = viewer?.getViewState();
    if (disposed || state?.disposed || state?.contextLost) return false;
    if (!viewer || state.rendererInitFailed) return location.reload();
    return selectCharacter(state.characterId ?? startupCharacter);
  },
  'reset-character': resetCharacter,
  'reset-view': () => requireViewer().resetView(),
  'pause-button': togglePause,
  'static-preview-toggle': toggleStaticPreview,
  'projection-toggle': () =>
    requireViewer().setProjection(
      viewer.getViewState().camera.projection === 'perspective' ? 'orthographic' : 'perspective',
    ),
  'pan-left': () => pan(-1, 0),
  'pan-right': () => pan(1, 0),
  'pan-up': () => pan(0, 1),
  'pan-down': () => pan(0, -1),
  'rotate-left': () => rotate(-1),
  'rotate-right': () => rotate(1),
  'zoom-in': () => zoomBy(1.25),
  'zoom-out': () => zoomBy(0.8),
}))
  $(id).onclick = guard(fn);
$('quality').onchange = guard((e) => requireViewer().setQuality(e.target.value));
canvas.onkeydown = guard((e) => {
  if (!viewer?.ready || e.ctrlKey || e.metaKey || e.altKey) return;
  const fn = {
    ArrowLeft: () => (e.shiftKey ? pan(-1, 0) : rotate(-1)),
    ArrowRight: () => (e.shiftKey ? pan(1, 0) : rotate(1)),
    ArrowUp: () => (e.shiftKey ? pan(0, 1) : rotate(0, 1)),
    ArrowDown: () => (e.shiftKey ? pan(0, -1) : rotate(0, -1)),
    '+': () => zoomBy(1.25),
    '=': () => zoomBy(1.25),
    '-': () => zoomBy(0.8),
    _: () => zoomBy(0.8),
    Home: () => viewer.resetView(),
  };
  if (Object.hasOwn(fn, e.key)) {
    e.preventDefault();
    e.stopPropagation();
    fn[e.key]();
  }
});
const keyHandler = guard((e) => {
  if (
    !viewer?.ready ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.repeat ||
    e.target.closest('input,textarea,select,[contenteditable=true]')
  )
    return;
  const s = viewer.getViewState();
  if (e.code === 'Space' && !e.target.closest('button,summary,a')) {
    e.preventDefault();
    togglePause();
  } else if (e.key === '0') controls.setExpression('neutral');
  else if (/^[1-7]$/u.test(e.key)) {
    const row = s.expressionOptions.filter((r) => !r.layer && r.id !== 'neutral')[Number(e.key) - 1];
    if (row) controls.choose(row.id);
  } else if (s.characterId === 'cyrene' && e.key.toLowerCase() === 'p')
    controls.setPosture(s.posture === 'pray' ? 'idle' : 'pray');
});
document.addEventListener('keydown', keyHandler);
try {
  if (demoMode && (!window.isSecureContext || !window.crypto?.subtle))
    throw new Error('浏览器无法安全校验角色资源。请使用 HTTPS 打开此页面，本机预览可使用 localhost 或 127.0.0.1。');
  viewer = createCharacterViewer({
    canvas,
    manifestUrl: new URL(RUNTIME_ASSETS.adult, location.href).href,
    hairOutlineUrl: new URL(RUNTIME_ASSETS.hair, location.href).href,
    staticPreview: true,
    initialProjection: startup.projection,
    initialView: startup.view,
    initialZoom: startup.zoom,
    onProgress: renderProgress,
    onStatus: (s) => {
      const changed = ['characterId', 'characterStatus', 'ready', 'contextLost', 'cyreneForm', 'cyreneFormLoading', 'cyreneFormError', 'staticPreview', 'previewSettled'].some(
        (k) => latestStatus[k] !== s[k],
      );
      latestStatus = s;
      if (viewer) paintState(changed, s);
    },
  });
  if (bridge) bridge.viewer = viewer;
  await selectCharacter(startupCharacter);
} catch (error) {
  const message = error.message || String(error);
  bridge?.errors.push(error.stack || message);
  latestStatus = { ...latestStatus, characterId: latestStatus.characterId ?? startupCharacter,
    ready: false, characterStatus: 'error', error: message };
  paintState(true, latestStatus);
  logEvent(`展示器初始化失败：${message}`, 'error');
}
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    disposed = true;
    document.removeEventListener('keydown', keyHandler);
    characterPanel.dispose();
    attentionPanel.dispose();
    stylePanel.dispose();
    viewer?.dispose();
    if (bridge) bridge.ready = false;
    for (const b of readyControls) b.disabled = true;
  });
