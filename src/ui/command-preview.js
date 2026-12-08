import { renderCameraOptions } from '../app/demo-startup.js';
import {
  RENDER_DEFAULTS, loadedRenderCatalog, normalizeRenderOptions, validateCatalogRender,
} from '../app/render-contract.js';

const RUN_HINT = '请在 rp-character-studio 项目根目录运行。';

// Use requested values, not interpolated weights. Omit remembered head/gaze
// settings while the selected posture/face suppresses them in the Skill.
export function previewCommand(state, outputScale = 1) {
  const catalog = loadedRenderCatalog(state);
  const base = catalog.expressions.find(row => row.id === state.baseExpression);
  const posture = catalog.postures.find(row => row.id === state.posture);
  const selected = {
    character: state.characterId, form: state.cyreneForm, expression: state.expression,
    intensity: state.expressionIntensity, posture: state.posture,
    faceBlush: state.blush?.face.value, earBlush: state.blush?.ears?.value,
    ...Object.fromEntries(catalog.capabilities.eyeEffects.map(id => [id, state.eyeEffects[id].requested])),
    tearTrail: state.tearTrail, gaze: base?.suppressesGaze ? undefined : state.attention?.gaze,
    head: posture?.headAllowed ? state.attention?.headAttitude : undefined,
    style: state.characterStyle.id, ...renderCameraOptions(state),
    width: RENDER_DEFAULTS.width * outputScale, height: RENDER_DEFAULTS.height * outputScale,
  };
  const overrides = Object.fromEntries(Object.keys(RENDER_DEFAULTS)
    .filter(key => selected[key] !== undefined && selected[key] !== RENDER_DEFAULTS[key])
    .map(key => [key, selected[key]]));
  const options = normalizeRenderOptions(overrides);
  validateCatalogRender(options, catalog);
  const flags = Object.keys(overrides).map(key => {
    const flag = key.replace(/[A-Z]/gu, letter => '-' + letter.toLowerCase());
    return `--${flag} ${options[key]}`;
  });
  return ['node scripts/render-character.mjs render', ...flags].join(' ');
}

export function createCommandPreview(getViewer) {
  const output = document.getElementById('cli-command');
  const scale = document.getElementById('cli-output-scale');
  const button = document.getElementById('copy-command');
  const feedback = document.getElementById('cli-feedback');
  function paint(state, ready) {
    let command = '', hint = '等待角色资源就绪。';
    if (ready && !state.cyreneFormLoading) {
      try {
        command = previewCommand(state, Number(scale.value));
        hint = RUN_HINT + '默认参数已省略。';
      } catch {
        hint = '当前画面无法由 Skill 复现，请恢复可用的配色与姿态。';
      }
    }
    button.disabled = !command;
    if (!command || output.textContent !== command) {
      output.textContent = command;
      feedback.textContent = hint;
      feedback.dataset.copied = 'false';
    }
    return command;
  }
  function refresh() {
    // A drag or wheel change may precede the next periodic status notification.
    const viewer = getViewer();
    return paint(viewer.getViewState(), viewer.ready);
  }
  scale.onchange = refresh;
  button.onclick = async () => {
    const command = refresh();
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      if (output.textContent !== command) return;
      feedback.dataset.copied = 'true';
      feedback.textContent = '已复制命令。' + RUN_HINT;
    } catch {
      if (output.textContent !== command) return;
      const range = document.createRange();
      range.selectNodeContents(output);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.dataset.copied = 'false';
      feedback.textContent = '浏览器未允许复制，命令已选中，请手动复制。';
    }
  };
  return { paint };
}
