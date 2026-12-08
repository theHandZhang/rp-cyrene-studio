import { expressionCardMetadata } from './expression-ui-state.js';

/** Shared card grids retain Cyrene's rich controls and show only the active actor's choices. */
export function createCharacterPanel({ getViewer, onEvent = () => {}, onChange = () => {} }) {
  const expression = document.getElementById('expression-grid');
  const eye = document.getElementById('expression-eye-options');
  const brow = document.getElementById('expression-brow-options');
  const mouth = document.getElementById('expression-mouth-options');
  const ears = document.getElementById('expression-ear-options');
  const action = document.getElementById('posture-grid');
  const samples = document.getElementById('posture-sample-grid');
  const sampleSection = document.getElementById('posture-samples');
  const adultExpressions = [...expression.children], adultActions = [...action.children];
  const overlayGrids = [
    ['brow', brow], ['eye', eye, [...eye.children]], ['mouth', mouth], ['ears', ears, [...ears.children]],
  ];
  const formControls = document.getElementById('cyrene-form-controls');
  const formStatus = document.getElementById('cyrene-form-status');
  const formButtons = ['normal', 'technique'].map(id => document.getElementById(`cyrene-form-${id}`));
  const listeners = [];
  let disposed = false, formRequest = 0;
  function listen(node, type, handler) {
    node.addEventListener(type, handler);
    listeners.push(() => node.removeEventListener(type, handler));
  }
  for (const button of formButtons) {
    listen(button, 'click', async () => {
      const viewer = getViewer();
      if (button.disabled || formControls.hidden || !viewer?.ready) return;
      const request = ++formRequest, id = button.dataset.cyreneForm;
      const before = viewer.getViewState();
      const current = () => !disposed && request === formRequest && viewer.getViewState().characterId === 'cyrene';
      try {
        const applied = await viewer.setCyreneForm(id);
        if (!current()) return;
        if (!applied) onEvent(viewer.getViewState().cyreneFormError || '形态切换失败。', 'error');
        else if (id === 'normal' && before.cyreneFormLoading) onEvent('已取消秘技形态加载');
        else if (id !== before.cyreneForm) onEvent(id === 'technique' ? '已切换到秘技形态' : '已切换到普通形态');
      } catch (error) {
        if (current()) onEvent(String(error.message ?? error), 'error');
      } finally {
        if (current()) onChange();
      }
    });
  }
  let fingerprint = '';
  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className; node.textContent = text;
    return node;
  }
  function addExpressionTag(label, tag) {
    if (!tag) return;
    label.append(element('span', 'expression-tag', tag));
    if (tag === '闭眼' || tag === '占眼') {
      const reason = element('small', 'expression-conflict-note', '');
      reason.hidden = true;
      label.append(reason);
    }
  }
  const labelTemplates = new Map();
  for (const button of adultExpressions) {
    const { tag } = expressionCardMetadata({ id: button.dataset.expression });
    if (tag) {
      const label = button.querySelector('.expression-label');
      labelTemplates.set(label, [...label.childNodes]);
      addExpressionTag(label, tag);
    }
  }
  function expressionCards(values) {
    let shortcut = 0;
    return values.filter(row => !row.layer).map((row, index) => {
      const { id, label, description, authored } = row;
      const { category, tag } = expressionCardMetadata(row);
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'expression-button';
      button.disabled = true;
      button.setAttribute('aria-pressed', 'false');
      button.dataset.expression = id;
      button.dataset.category = category;
      if (description) button.title = description;
      const text = element('span', 'expression-label', label);
      text.append(element('small', '', authored ? description : '原生表情 · 持续'));
      addExpressionTag(text, tag);
      button.append(element('span', 'expression-index', String(index).padStart(2, '0')), text);
      const key = id === 'neutral' ? 0 : ++shortcut;
      if (key <= 7) button.append(element('kbd', '', String(key)));
      return button;
    });
  }
  function overlayCard(row) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'expression-overlay-button';
    button.disabled = true;
    button.setAttribute('aria-pressed', 'false');
    button.dataset.expression = row.id;
    const label = element('span', 'expression-overlay-label', row.label);
    const replace = element('small', 'expression-replacement', '');
    replace.hidden = true;
    label.append(replace);
    button.append(element('span', 'expression-index', ''), label);
    return button;
  }
  function actionCards(values, sample = false) {
    return values.map(({ id, label, pose, sampleTime }) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'posture-button';
      button.dataset[sample ? 'postureSample' : 'posture'] = id;
      button.append(element('strong', '', sample ? `${label}定格` : label), element('small', '',
        sample ? `截图代表帧 · ${Number(sampleTime.toFixed(3))} s` : pose ? '持续保持' : '默认姿态'));
      return button;
    });
  }
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const remove of listeners.splice(0)) remove();
      for (const [label, children] of labelTemplates) label.replaceChildren(...children);
      expression.replaceChildren(...adultExpressions);
      action.replaceChildren(...adultActions);
      for (const [, grid, cards] of overlayGrids) grid.replaceChildren(...(cards ?? []));
      samples.replaceChildren();
    },
    paint(state, ready) {
      if (disposed) return;
      const adult = state.characterId === 'cyrene';
      formControls.hidden = !adult;
      for (const button of formButtons) {
        const loadingThisForm = button.dataset.cyreneForm === 'technique' && state.cyreneFormLoading;
        button.disabled = !ready || !adult || !state.capabilities?.cyreneForm || Boolean(loadingThisForm);
        button.setAttribute('aria-pressed', String(adult && button.dataset.cyreneForm === (state.cyreneForm ?? 'normal')));
      }
      const formMessage = state.cyreneFormLoading ? '正在加载秘技形态…' : state.cyreneFormError ||
        (adult && ready && !state.capabilities?.cyreneForm ? '当前模型不支持形态切换。' : '');
      if (formStatus.textContent !== formMessage) formStatus.textContent = formMessage;
      const options = [state.expressionOptions ?? [], state.actionOptions ?? []];
      const next = JSON.stringify([state.characterId, ...options]);
      if (next !== fingerprint) {
        const cards = adult ? adultExpressions.filter(button => button.dataset.verifiedExpression === undefined
          || options[0].some(row => !row.layer && row.id === button.dataset.expression)) : expressionCards(options[0]);
        expression.replaceChildren(...cards);
        let nextIndex = Number(expression.lastElementChild?.querySelector('.expression-index')?.textContent ?? -1) + 1;
        for (const [layer, grid, adultCards] of overlayGrids) {
          const rows = options[0].filter(row => row.layer === layer);
          const buttons = adult && adultCards
            ? adultCards.filter(button => rows.some(row => row.id === (button.dataset.expression ?? button.dataset.sample)))
            : rows.map(overlayCard);
          for (const button of buttons) button.querySelector('.expression-index').textContent = String(nextIndex++).padStart(2, '0');
          grid.replaceChildren(...buttons);
        }
        const holds = options[1].filter(row => row.loop && !Number.isFinite(row.sampleTime));
        const visibleActions = adult ? adultActions.filter(button => {
          button.hidden = !holds.some(row => row.id === button.dataset.posture);
          return !button.hidden;
        }) : actionCards(holds);
        action.replaceChildren(...visibleActions);
        samples.replaceChildren(...actionCards(options[1].filter(row => Number.isFinite(row.sampleTime)), true));
        sampleSection.hidden = !samples.children.length;
        fingerprint = next;
      }
      if (!adult || !ready) {
        for (const button of action.children) {
          button.disabled = !ready;
          button.setAttribute('aria-pressed', String(ready && button.dataset.posture === (state.action ?? state.posture)));
        }
      }
    },
  };
}
