import { renderCameraOptions } from '../app/demo-startup.js';
import {
  RENDER_DEFAULTS, loadedRenderCatalog, normalizeRenderOptions, renderError, validateCatalogRender,
} from '../app/render-contract.js';

const RUN_HINT = '请在 rp-cyrene-studio 项目根目录运行。';

// Use requested values, not interpolated weights. Omit remembered head/gaze
// settings while the selected posture/face suppresses them in the Skill.
export function previewRenderOptions(state, outputScale = 1) {
  if (![1, 2, 4].includes(outputScale)) throw renderError('INVALID_ARGS', 'PNG 输出倍率仅支持 1、2、4。');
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
  return options;
}

function formatCommand(options) {
  const flags = Object.keys(RENDER_DEFAULTS).filter(key => options[key] !== RENDER_DEFAULTS[key]).map(key => {
    const flag = key.replace(/[A-Z]/gu, letter => '-' + letter.toLowerCase());
    return `--${flag} ${options[key]}`;
  });
  return ['node scripts/render-character.mjs render', ...flags].join(' ');
}

export function previewCommand(state, outputScale = 1) {
  return formatCommand(previewRenderOptions(state, outputScale));
}

export function previewImageFilename({ character, form, posture, expression, width, height }) {
  const parts = [character, ...(form === 'technique' ? [form] : []), posture, expression];
  const name = parts.join('-').replace(/[^a-z0-9_-]+/giu, '-').slice(0, 96).replace(/^-+|-+$/gu, '');
  return `${name || 'character'}-${width}x${height}.png`;
}

export function createCommandPreview(getViewer) {
  const output = document.getElementById('cli-command');
  const scale = document.getElementById('cli-output-scale');
  const button = document.getElementById('copy-command');
  const feedback = document.getElementById('cli-feedback');
  const generate = document.getElementById('generate-image');
  const result = document.getElementById('cli-result');
  const thumbnail = document.getElementById('cli-thumbnail');
  const meta = document.getElementById('cli-image-meta');
  const download = document.getElementById('download-image');
  const open = document.getElementById('open-image');
  const copy = document.getElementById('copy-image');
  const dismiss = document.getElementById('dismiss-image');
  let owner = null, pending = null, image = null, disposed = false;

  function report(message, copied = false) {
    feedback.textContent = message;
    feedback.dataset.copied = String(copied);
  }
  function updateButton() {
    generate.disabled = button.disabled || Boolean(pending);
    const label = pending ? '生成中…' : '生成图片';
    if (generate.textContent !== label) generate.textContent = label;
  }
  function clearResult() {
    pending = null;
    updateButton();
    if (!image) return;
    result.hidden = true;
    thumbnail.removeAttribute('src');
    download.removeAttribute('href');
    open.removeAttribute('href');
    URL.revokeObjectURL(image.url);
    image = null;
  }
  function paint(state, ready) {
    if (disposed) return;
    if (state.characterId !== owner || state.disposed || state.contextLost) clearResult();
    owner = state.characterId;
    let options = null, hint = '等待角色资源就绪。';
    if (ready && !state.cyreneFormLoading && !state.contextLost && !state.disposed) {
      try {
        options = previewRenderOptions(state, Number(scale.value));
        hint = RUN_HINT + '默认参数已省略。';
      } catch {
        hint = '当前画面无法由 Skill 复现，请恢复可用的配色与姿态。';
      }
    }
    const command = options ? formatCommand(options) : '';
    button.disabled = !options;
    updateButton();
    if (!command || output.textContent !== command) {
      output.textContent = command;
      report(hint);
    }
    return options;
  }
  function refresh() {
    // A drag or wheel change may precede the next periodic status notification.
    const viewer = getViewer();
    return viewer && paint(viewer.getViewState(), viewer.ready);
  }
  scale.onchange = refresh;
  button.onclick = async () => {
    if (!refresh()) return;
    const command = output.textContent;
    try {
      await navigator.clipboard.writeText(command);
      if (disposed || output.textContent !== command) return;
      report('已复制命令。' + RUN_HINT, true);
    } catch {
      if (disposed || output.textContent !== command) return;
      const range = document.createRange();
      range.selectNodeContents(output);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      report('浏览器未允许复制，命令已选中，请手动复制。');
    }
  };
  generate.onclick = async () => {
    if (pending || disposed) return;
    const options = refresh();
    if (!options) return;
    clearResult();
    pending = options;
    updateButton();
    const start = performance.now();
    try {
      const blob = await getViewer().exportPng(options);
      if (pending !== options) return;
      const seconds = ((performance.now() - start) / 1000).toFixed(1);
      image = { blob, url: URL.createObjectURL(blob) };
      thumbnail.src = download.href = open.href = image.url;
      download.download = previewImageFilename(options);
      meta.textContent = `${options.width} × ${options.height} · ${seconds}s`;
      result.hidden = false;
      download.click();
      report('PNG 已生成。若未自动下载，请点击「下载」。', true);
    } catch {
      if (pending === options) report('图片生成失败，请检查画面或降低输出尺寸后重试。');
    } finally {
      if (pending === options) {
        pending = null;
        updateButton();
      }
    }
  };
  copy.onclick = async () => {
    const current = image;
    if (!current) return;
    if (!navigator.clipboard?.write || !globalThis.ClipboardItem) {
      report('当前浏览器不支持复制图片，请下载 PNG 或在新标签中打开后复制。');
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': current.blob })]);
      if (image === current) report('已复制图片，可直接粘贴。', true);
    } catch {
      if (image === current) report('浏览器未允许复制图片，请允许剪贴板访问或下载 PNG。');
    }
  };
  dismiss.onclick = () => {
    clearResult();
    report(RUN_HINT + '默认参数已省略。');
    generate.focus();
  };
  function dispose() {
    disposed = true;
    button.disabled = true;
    clearResult();
    scale.onchange = button.onclick = generate.onclick = copy.onclick = dismiss.onclick = null;
  }
  return { paint, clearResult, dispose };
}
