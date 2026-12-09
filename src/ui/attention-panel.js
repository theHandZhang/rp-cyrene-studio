import { HEAD_ATTITUDE_OPTIONS, toggleHeadAttitude } from '../animation/attention-controller.js';
import { demoMode } from '../resources/build-profile.js';
import { describeGazeSuppression } from './expression-ui-state.js';

const ATTITUDE_LABELS = Object.freeze(
  Object.fromEntries(HEAD_ATTITUDE_OPTIONS.map((row) => [row.id, row.label])),
);

function formatAttitudeLabels(value) {
  if (!value || value === 'off') return ATTITUDE_LABELS.off;
  return value
    .split(',')
    .map((id) => ATTITUDE_LABELS[id] ?? id)
    .join(' · ');
}

/** Static gaze and multi-axis head attitude controls. */
export function createAttentionPanel({
  getViewer,
  onEvent = () => {},
  onChange = () => {},
  documentObject = document,
}) {
  const gazePanel = documentObject.getElementById('panel-attention');
  const gazeButtons = [...gazePanel.querySelectorAll('[data-gaze]')];
  const gazeStatus = documentObject.getElementById('attention-status');
  const gazeBadge = documentObject.getElementById('gaze-override-badge');
  const attitudeGroup = documentObject.getElementById('head-attitude-group');
  const attitudeButtons = [...attitudeGroup.querySelectorAll('[data-head-attitude]')];
  const attitudeStatus = documentObject.getElementById('head-attitude-status');
  const listeners = [];
  const buttonLabel = (button) => button.textContent.trim();
  const setStatus = (node, message) => {
    if (node.textContent !== message) node.textContent = message;
  };

  function bind(button, label, apply, describe = () => buttonLabel(button)) {
    const click = () => {
      const viewer = getViewer();
      if (button.disabled || !viewer?.ready) return;
      const accepted = apply(viewer);
      onEvent(
        accepted ? `${label}：${describe(viewer)}` : '当前动作或资源不允许此操作，原设置保持。',
        accepted ? 'info' : 'error',
      );
      onChange();
    };
    button.addEventListener('click', click);
    listeners.push(() => {
      button.removeEventListener('click', click);
      button.disabled = true;
    });
  }

  // The native gaze option uses setGaze('off'), not the combined attention reset.
  for (const button of gazeButtons) bind(button, '视线', (viewer) => viewer.setGaze(button.dataset.gaze));
  for (const button of attitudeButtons) {
    const id = button.dataset.headAttitude;
    let appliedValue = 'off';
    bind(
      button,
      '头部姿态',
      (viewer) => {
        const current = viewer.getViewState().attention?.headAttitude ?? 'off';
        appliedValue = id === 'off' ? 'off' : toggleHeadAttitude(current, id);
        return viewer.setHeadAttitude(appliedValue);
      },
      () => formatAttitudeLabels(appliedValue),
    );
  }
  return {
    paint(state, ready) {
      const attention = state.attention;
      const enabled = ready && attention?.available === true;
      const headAttitude = enabled ? (attention.headAttitude ?? 'off') : 'off';
      const activeAttitudes = new Set(headAttitude === 'off' ? [] : headAttitude.split(','));

      if (gazeBadge) {
        const suppression = enabled ? describeGazeSuppression(state) : null;
        gazeBadge.hidden = !suppression;
        gazeBadge.dataset.tone = suppression?.tone ?? 'muted';
        setStatus(gazeBadge, suppression?.label ?? '');
      }
      for (const button of gazeButtons) {
        button.disabled = !enabled;
        button.setAttribute('aria-pressed', String(enabled && attention.gaze === button.dataset.gaze));
      }

      for (const button of attitudeButtons) {
        const id = button.dataset.headAttitude;
        if (id === 'off') {
          button.disabled = !enabled;
          button.setAttribute('aria-pressed', String(enabled && headAttitude === 'off'));
        } else {
          button.disabled = !enabled || !attention.headAllowed;
          button.setAttribute('aria-pressed', String(enabled && activeAttitudes.has(id)));
        }
      }

      if (!enabled) {
        const waiting = attention?.reason ?? '等待当前角色资源就绪。';
        setStatus(gazeStatus, waiting);
        setStatus(attitudeStatus, waiting);
        return;
      }
      setStatus(gazeStatus, state.paused ? '已暂停，视线过渡将在继续播放后恢复。' : '只调整眼睛看向的位置。');
      setStatus(
        attitudeStatus,
        !attention.headAllowed
          ? attention.headAttitudeSuppressed
            ? `${attention.blockedReason ?? ''}已暂缓静态头部姿态，切回兼容姿态后恢复。`
            : attention.blockedReason
          : state.paused && attention.headAttitudeTransitioning
            ? '已暂停，头部姿态过渡将在继续播放后恢复。'
            : headAttitude !== 'off'
              ? demoMode
                ? `当前姿态为${formatAttitudeLabels(headAttitude)}${state.paused ? '（已暂停）' : ''}。`
                : `当前姿态：${formatAttitudeLabels(headAttitude)}（--head ${headAttitude}${state.paused ? ' · 已暂停' : ''}）。`
              : state.paused
                ? '当前为自然正位（已暂停）。'
                : '当前为自然正位；三轴可自由叠加。',
      );
    },
    dispose() {
      for (const remove of listeners) remove();
    },
  };
}
