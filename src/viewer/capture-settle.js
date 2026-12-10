import { FACE_SETTLE_SECONDS } from '../animation/expression-selection.js';
import { attentionPolicy } from '../animation/attention-controller.js';

export const CYRENE_FORM_SAMPLE_SECONDS = 1.45;
export const CAPTURE_STEP_SECONDS = 1 / 60;
export const CAPTURE_MAX_TICKS = 600;
export const CAPTURE_TECHNIQUE_MIN_TICKS = 51;
export const CAPTURE_RENDER_TAIL_FRAMES = 3;

/**
 * Re-run the actor from t=0 with the exact same fixed-step 60 Hz settle rules
 * as render.js so the frozen static preview matches Skill screenshot exports.
 * Preserves materials, camera, and remembered suppressed head/gaze selections.
 */
export function settleActorToCaptureFrame({ actor, camera, updateWorld = () => {}, exportState = null }) {
  // An export can request the CLI sample of a currently playing one-shot.
  const saved = exportState ?? actor.getViewState();
  const isCyrene = actor.id === 'cyrene';
  const posture = saved.posture ?? 'idle';
  const actionSample = Boolean(saved.actionSample);
  const expression = saved.expression ?? 'neutral';
  const intensity = saved.expressionIntensity ?? 'normal';
  const form = saved.cyreneForm ?? 'normal';
  const faceBlush = saved.blush?.face?.value ?? 0;
  const earBlush = saved.blush?.ears?.value ?? 0;
  const tearTrail = saved.tearTrail ?? 'off';
  const gaze = saved.attention?.gaze ?? 'off';
  const head = saved.attention?.headAttitude ?? 'off';
  const eyeEffects = Object.fromEntries(
    (saved.capabilities?.eyeEffects ?? [])
      .filter((id) => saved.eyeEffects?.[id])
      .map((id) => [id, saved.eyeEffects[id].requested]),
  );
  const headAllowedForTarget = attentionPolicy(actor.id, { posture, activePosture: posture }).headAllowed;

  actor.resetForCapture();
  if (isCyrene && form === 'technique') actor.setCyreneFormStaticSample(CYRENE_FORM_SAMPLE_SECONDS);
  actor.advance(0, camera, { solveGarment: false });
  updateWorld();

  // Preserve a remembered head attitude that the target posture suppresses:
  // apply while still on idle so headGate settles cleanly to 0 (matching --head off).
  if (head !== 'off' && !headAllowedForTarget) {
    actor.setHeadAttitude(head);
    actor.advance(0, camera, { solveGarment: false });
    updateWorld();
  }

  if (actionSample) actor.setPostureSample(posture);
  else actor.setPosture(posture);
  actor.advance(0, camera, { solveGarment: false });
  updateWorld();

  actor.setExpression(expression);
  if (saved.capabilities?.intensity) actor.setExpressionIntensity(intensity);
  if (saved.capabilities?.blush) {
    actor.setBlush({
      face: { mode: 'manual', value: faceBlush },
      ...(isCyrene ? { ears: { mode: 'manual', value: earBlush } } : {}),
    });
  }
  if (Object.keys(eyeEffects).length) actor.setEyeEffects(eyeEffects);
  if (isCyrene && tearTrail !== 'off') actor.setTearTrail(tearTrail);
  if (gaze !== 'off') actor.setGaze(gaze);

  let pendingHead = false;
  if (head !== 'off' && headAllowedForTarget) {
    if (actor.getViewState().actionTransitioning) pendingHead = true;
    else actor.setHeadAttitude(head);
  }

  actor.advance(0, camera, { solveGarment: false });
  updateWorld();

  let inTail = false;
  let tailFrames = 0;
  let previousMorphs = null;
  let stableMorphs = 0;
  let state = actor.getViewState();

  function poseReady(s, tick) {
    if (s.bodyElapsed < FACE_SETTLE_SECONDS) return false;
    if (
      s.bodyTransitioning ||
      s.actionTransitioning ||
      s.transitioning ||
      s.actionFaceTransitioning ||
      s.prayerFaceTransitioning ||
      s.blushTransitioning ||
      s.attention?.headAttitudeTransitioning
    )
      return false;
    if (s.autoBlink || (s.blinkWeight ?? 0) > 1e-5) return false;
    if (s.bodyOneShot || s.posture !== s.activePosture) return false;
    if (isCyrene && !['idle', 'hold'].includes(s.bodyStage)) return false;
    if (isCyrene && form === 'technique' && tick < CAPTURE_TECHNIQUE_MIN_TICKS) return false;
    if (s.effectiveExpression !== expression) return false;
    return true;
  }

  let settled = false;
  for (let tick = 1; tick <= CAPTURE_MAX_TICKS; tick++) {
    actor.advance(CAPTURE_STEP_SECONDS, camera, { solveGarment: false });
    updateWorld();
    if (inTail) tailFrames += 1;
    state = actor.getViewState();

    if (pendingHead && !state.actionTransitioning) {
      actor.setHeadAttitude(head);
      actor.advance(0, camera, { solveGarment: false });
      updateWorld();
      pendingHead = false;
      continue;
    }

    if (!inTail) {
      inTail = poseReady(state, tick);
      continue;
    }

    if (!isCyrene) {
      const morphs = actor.getState({ diagnostics: true }).morphValues;
      const sweat =
        !state.capabilities.eyeEffects.includes('sweat') || morphs['汗颜'] === state.eyeEffects.sweat.weight;
      const same =
        previousMorphs && Object.keys(morphs).every((key) => Math.abs(morphs[key] - previousMorphs[key]) < 1e-5);
      stableMorphs = sweat && same ? stableMorphs + 1 : 0;
      previousMorphs = morphs;
      if (stableMorphs < CAPTURE_RENDER_TAIL_FRAMES) continue;
    }

    if (tailFrames >= CAPTURE_RENDER_TAIL_FRAMES && poseReady(state, tick)) {
      settled = true;
      break;
    }
  }

  if (exportState && (!settled || state.activePosture !== posture || (actionSample && !state.actionSample)))
    throw new Error('角色尚未稳定到截图帧。');
  actor.solveGarment?.();
  updateWorld();
  return state;
}
