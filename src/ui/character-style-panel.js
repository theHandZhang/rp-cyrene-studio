import { CHARACTER_STYLE_PRESETS, DEFAULT_CHARACTER_STYLE, characterStyleState } from '../rendering/character-style.js';

/** Cards are built once; periodic painting never replaces a focused control. */
export function createCharacterStylePanel({ getViewer, onEvent = () => {}, onChange = () => {}, documentObject = document }) {
  const get = id => documentObject.getElementById(id);
  const grid = get('style-presets'), reset = get('style-reset'), current = get('style-current'), note = get('style-status'), stage = get('stage-style');
  const listeners = [], buttons = []; let disposed = false;
  const listen = (node, type, fn) => { node.addEventListener(type, fn); listeners.push(() => node.removeEventListener(type, fn)); };
  const text = (node, value) => { if (node && node.textContent !== value) node.textContent = value; };
  function select(id) {
    const viewer = getViewer();
    if (disposed || !viewer?.ready || !characterStyleState(viewer.getViewState?.() ?? viewer.getDebugState()).available) return;
    try {
      if (viewer.setStylePreset(id)) onEvent(`配色与光照：${CHARACTER_STYLE_PRESETS.find(p => p.id === id).name}`);
      else onEvent('预设暂未切换，原设置已保留。', 'error');
    } catch (error) { onEvent(String(error.message ?? error), 'error'); }
    onChange();
  }
  for (const choice of CHARACTER_STYLE_PRESETS) {
    const button = documentObject.createElement('button'); button.type = 'button'; button.className = 'style-card';
    button.dataset.stylePreset = choice.id; button.disabled = true; button.setAttribute('aria-pressed', 'false');
    const swatch = documentObject.createElement('span'); swatch.className = 'style-swatch'; swatch.setAttribute('aria-hidden', 'true');
    choice.swatches.forEach((color, i) => swatch.style.setProperty(`--swatch-${i}`, color));
    const heading = documentObject.createElement('span'); heading.className = 'style-card-heading';
    const name = documentObject.createElement('strong'); name.textContent = choice.name; heading.append(name);
    if (choice.id === DEFAULT_CHARACTER_STYLE) { const badge = documentObject.createElement('span'); badge.className = 'style-default-tag'; badge.textContent = '默认'; heading.append(badge); }
    const description = documentObject.createElement('small'); description.className = 'style-card-description'; description.textContent = choice.description;
    button.append(swatch, heading, description); grid.append(button); buttons.push(button);
    listen(button, 'click', () => { if (!button.disabled) select(choice.id); });
    // Arrow keys move focus only; Enter/Space retain native button activation.
    listen(button, 'keydown', event => {
      const visible = buttons.filter(b => !b.hidden);
      const index = visible.indexOf(button), target = ({ ArrowRight: index + 1, ArrowDown: index + 2,
        ArrowLeft: index - 1, ArrowUp: index - 2, Home: 0, End: visible.length - 1 })[event.key];
      if (target === undefined || button.disabled || button.hidden || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault(); event.stopPropagation(); visible[(target + visible.length) % visible.length].focus();
    });
  }
  listen(reset, 'click', () => { if (!reset.disabled) select(DEFAULT_CHARACTER_STYLE); });
  return {
    paint(state, ready) {
      const style = characterStyleState({ ...state, ready: ready === true });
      for (const [index, button] of buttons.entries()) {
        button.hidden = !CHARACTER_STYLE_PRESETS[index].characters.includes(state.characterId);
        button.disabled = !style.available || button.hidden;
        button.setAttribute('aria-pressed', String(!button.hidden && button.dataset.stylePreset === style.id));
      }
      reset.disabled = !style.available || style.id === DEFAULT_CHARACTER_STYLE;
      text(current, style.name); text(stage, `配色与光照 · ${style.name}`);
      text(note, style.reason ?? `${style.description}。仅本页保留，切换角色各自记忆。`);
      note.dataset.state = style.available ? style.id ? 'preset' : 'custom' : 'unavailable';
    },
    dispose() { disposed = true; for (const remove of listeners) remove(); for (const button of buttons) button.disabled = true; reset.disabled = true; },
  };
}
