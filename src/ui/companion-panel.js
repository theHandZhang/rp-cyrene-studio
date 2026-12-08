import { COMPANION_IDS, COMPANION_CATALOG, initialCompanions } from '../characters/companion-catalog.js';
import { COMPANION_RENDER_LABELS, COMPANION_RENDER_DEFAULTS, companionRenderEnabled } from '../rendering/companion-render-policy.js';

/** The companion panel never routes through the adult Cyrene expression/posture UI. */
export function createCompanionPanel({ container, getViewer, onEvent = () => {}, onFrame = () => {} }) {
  const rows = new Map();
  for (const id of COMPANION_IDS) {
    const card = document.createElement('article'); card.className = 'companion-card'; card.dataset.companion = id;
    const heading = document.createElement('div'); heading.className = 'companion-heading';
    const label = document.createElement('label'); label.className = 'companion-toggle';
    const enabled = document.createElement('input'); enabled.type = 'checkbox'; enabled.id = `companion-${id}-enabled`; enabled.disabled = true;
    const title = document.createElement('strong'); title.textContent = COMPANION_CATALOG[id].label;
    label.append(enabled, title);
    const badge = document.createElement('span'); badge.className = 'badge subtle'; badge.textContent = '未加载';
    heading.append(label, badge);
    const fields = document.createElement('div'); fields.className = 'companion-fields';
    const inputs = {};
    for (const [key, text] of [['expression', '表情'], ['action', '动作']]) {
      const field = document.createElement('label'); field.textContent = text;
      const select = document.createElement('select'); select.id = `companion-${id}-${key}`; select.disabled = true;
      select.setAttribute('aria-label', `${COMPANION_CATALOG[id].label}${text}`);
      field.append(select); fields.append(field); inputs[key] = select;
    }
    const effects = document.createElement('fieldset'); effects.className = 'companion-effects';
    const legend = document.createElement('legend'); legend.textContent = '画面增强'; effects.append(legend);
    const effectInputs = new Map();
    for (const [key, text] of Object.entries(COMPANION_RENDER_LABELS)) {
      const control = document.createElement('label'); const input = document.createElement('input');
      input.type = 'checkbox'; input.disabled = true; input.id = `companion-${id}-${key}`;
      input.addEventListener('change', () => { const viewer = getViewer(); if (viewer?.setCompanionRenderFeatures(id, { [key]: input.checked })) onEvent(`${COMPANION_CATALOG[id].label}：${text}${input.checked ? '开启' : '关闭'}`); if (viewer) paint(viewer.getDebugState()); });
      control.append(input, document.createTextNode(text)); effects.append(control); effectInputs.set(key, { input, control });
    }
    const compare = document.createElement('button'); compare.type = 'button'; compare.className = 'companion-compare'; compare.textContent = '查看原色'; compare.disabled = true;
    compare.id = `companion-${id}-compare`;
    compare.addEventListener('click', () => { const viewer = getViewer(), render = viewer?.getDebugState().companions?.[id]?.render; if (!render) return;
      const enabled = companionRenderEnabled(render.features); const patch = Object.fromEntries(Object.entries(render.available).map(([key, available]) => [key, enabled ? false : available && COMPANION_RENDER_DEFAULTS[key]]));
      if (viewer.setCompanionRenderFeatures(id, patch)) onEvent(`${COMPANION_CATALOG[id].label}：${enabled ? '原色对比' : '恢复画面增强'}`); paint(viewer.getDebugState()); });
    const renderNote = document.createElement('p'); renderNote.className = 'helper companion-render-note'; renderNote.setAttribute('role', 'status');
    effects.append(compare, renderNote);
    const focus = document.createElement('button'); focus.type = 'button'; focus.textContent = '看近些'; focus.disabled = true; focus.id = `companion-${id}-focus`;
    const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '重试加载'; retry.hidden = true;
    const note = document.createElement('p'); note.className = 'helper companion-status'; note.id = `companion-${id}-status`; note.setAttribute('role', 'status'); note.textContent = '等待主角色就绪。';
    enabled.setAttribute('aria-describedby', note.id);
    card.append(heading, fields, effects, focus, retry, note); container.append(card);
    const row = { card, enabled, badge, ...inputs, focus, retry, note, effectInputs, compare, renderNote, fingerprint: '' }; rows.set(id, row);
    focus.addEventListener('click', () => { const viewer = getViewer(); if (viewer?.setView(id)) onFrame(); });
    enabled.addEventListener('change', async () => {
      const viewer = getViewer(); if (!viewer?.ready) return;
      const requested = enabled.checked;
      const result = await viewer.setCompanionEnabled(id, requested);
      if (result) onEvent(`${COMPANION_CATALOG[id].label}：${requested ? '加入场景' : '已关闭并释放资源'}`);
      paint(viewer.getDebugState());
    });
    retry.addEventListener('click', async () => { const viewer = getViewer(); if (viewer?.ready) { await viewer.setCompanionEnabled(id, true); paint(viewer.getDebugState()); } });
    inputs.expression.addEventListener('change', () => { const viewer = getViewer(); if (viewer?.setCompanionExpression(id, inputs.expression.value)) onEvent(`${COMPANION_CATALOG[id].label}表情：${inputs.expression.selectedOptions[0].textContent}`); if (viewer) paint(viewer.getDebugState()); });
    inputs.action.addEventListener('change', () => { const viewer = getViewer(); if (viewer?.setCompanionAction(id, inputs.action.value)) onEvent(`${COMPANION_CATALOG[id].label}动作：${inputs.action.selectedOptions[0].textContent}`); if (viewer) paint(viewer.getDebugState()); });
  }
  function choices(select, values) {
    select.replaceChildren(...values.map(({ id, label }) => { const option = document.createElement('option'); option.value = id; option.textContent = label; return option; }));
  }
  function paint(state = {}) {
    for (const [id, row] of rows) {
      const slot = state.companions?.[id] ?? { status: 'off', enabled: false };
      row.enabled.disabled = !state.ready;
      row.enabled.checked = slot.enabled;
      row.badge.textContent = ({ off: '已关闭', loading: '加载中', ready: '已加入', error: '加载失败' })[slot.status];
      row.card.dataset.status = slot.status;
      const ready = state.ready && slot.status === 'ready';
      const fingerprint = JSON.stringify([slot.expressions ?? [], slot.actions ?? []]);
      if (row.fingerprint !== fingerprint) { choices(row.expression, slot.expressions ?? []); choices(row.action, slot.actions ?? []); row.fingerprint = fingerprint; }
      row.expression.disabled = !ready; row.action.disabled = !ready; row.focus.disabled = !ready;
      row.expression.value = slot.expression ?? ''; row.action.value = slot.action ?? '';
      const render = slot.render;
      for (const [key, { input, control }] of row.effectInputs) {
        input.disabled = !ready || render?.status !== 'enhanced' || !render?.available?.[key];
        input.checked = Boolean(render?.status === 'enhanced' && render.features[key]);
        control.hidden = Boolean(render && !render.available[key]);
      }
      const enhanced = render?.status === 'enhanced' && companionRenderEnabled(render.features);
      row.compare.disabled = !ready || render?.status !== 'enhanced'; row.compare.textContent = enhanced ? '查看原色' : '恢复画面增强';
      row.renderNote.textContent = !ready ? '原PMX描边 · 独立画面效果' : render?.status !== 'enhanced' ? `已保留原色：${render?.reason ?? '渲染依据不可用'}` : '原PMX边宽＋Web明暗/边缘高亮；不修改原贴图，不泛光整片皮肤或衣服。';
      row.retry.hidden = slot.status !== 'error'; row.retry.disabled = !state.ready;
      row.note.textContent = slot.status === 'error' ? `${slot.error}；主角色不受影响。`
        : slot.status === 'loading' ? '正在校验模型与动作来源，可随时取消。'
        : slot.status === 'ready' ? `${state.paused ? '已随主播放暂停。' : '独立表情与动作。'}一次动作播完回待机；同框镜头查看三位角色。`
        : '勾选加入场景；表情和动作只影响这位伙伴。';
    }
  }
  return {
    paint,
    async start(search) {
      const viewer = getViewer();
      const selected = initialCompanions(search);
      if (!viewer?.ready || !selected.length) return;
      // Frame immediately, not after network completion: don't overwrite a user's
      // later manual camera choice when the last companion finally finishes.
      viewer.setView('group'); onFrame();
      await Promise.all(selected.map(id => viewer.setCompanionEnabled(id, true)));
      paint(viewer.getDebugState());
    },
  };
}
