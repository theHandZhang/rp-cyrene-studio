import { LIGHTING_PRESETS } from '../rendering/lighting-controls.js';

const fields = ['azimuth', 'elevation', 'intensity', 'color', 'shadowBrightness', 'softness'];
const format = (key, value) => key === 'color' ? value.toUpperCase()
  : key === 'azimuth' || key === 'elevation' ? `${Number(value.toFixed(1))}°` : `${Math.round(value * 100)}%`;

/** Paint only the selected actor's controls. Materials own all persistent state. */
export function createLightingPanel({ getViewer, onEvent = () => {}, onChange = () => {}, documentObject = document }) {
  const get = id => documentObject.getElementById(id);
  const inputs = fields.map(key => ({ key, input: get(`lighting-${key}`), output: get(`lighting-${key}-value`) }));
  const presets = [...get('lighting-presets').querySelectorAll('[data-lighting-preset]')];
  const reset = get('lighting-reset'), note = get('lighting-status'), fieldset = get('lighting-fields');
  const listeners = [];
  function listen(element, type, callback) { element.addEventListener(type, callback); listeners.push(() => element.removeEventListener(type, callback)); }
  const currentViewer = () => { const viewer = getViewer(); return viewer?.ready && viewer.getDebugState().lighting?.active ? viewer : null; };
  for (const { key, input } of inputs) {
    listen(input, 'input', () => {
      const viewer = currentViewer();
      if (viewer) viewer.setLighting({ [key]: key === 'color' ? input.value : Number(input.value) });
      onChange();
    });
  }
  for (const button of presets) listen(button, 'click', () => {
    const viewer = currentViewer();
    if (viewer?.setLighting(LIGHTING_PRESETS[button.dataset.lightingPreset])) onEvent(`角色光照：${button.textContent}`);
    onChange();
  });
  listen(reset, 'click', () => {
    if (currentViewer()?.resetLighting()) onEvent('已恢复当前角色默认光照');
    onChange();
  });
  return {
    paint(state, ready) {
      const lighting = state.lighting, enabled = ready && lighting?.active === true;
      fieldset.disabled = !enabled;
      reset.disabled = !enabled || !lighting.customized;
      for (const { key, input, output } of inputs) {
        input.disabled = !enabled;
        const value = lighting?.settings?.[key];
        if (value === undefined) { output.value = '—'; continue; }
        // Do not reconstruct inputs or move focus during periodic state updates.
        const display = key === 'color' ? value : String(Number(value.toFixed(key === 'azimuth' || key === 'elevation' ? 1 : 2)));
        if (input.value !== display) input.value = display;
        output.value = format(key, value);
        if (key !== 'color') input.setAttribute('aria-valuetext', output.value);
      }
      for (const button of presets) {
        button.disabled = !enabled;
        const preset = LIGHTING_PRESETS[button.dataset.lightingPreset];
        button.setAttribute('aria-pressed', String(Boolean(lighting?.directionOverridden && Object.entries(preset).every(([key, value]) => lighting.settings[key] === value))));
      }
      const text = !ready ? '等待当前角色资源就绪。' : !enabled ? lighting?.reason ?? '当前角色光照调节不可用。'
        : `${lighting.customized ? '自定义光照' : '默认光照'} · ${lighting.profile === 'reference' ? '实机参考色调' : '原明暗配方'} · 仅本页保留，切换角色各自记忆。`;
      if (note.textContent !== text) note.textContent = text;
    },
    dispose() { for (const remove of listeners) remove(); },
  };
}
