import { allowsSubtle, closedFace } from '../animation/expression-selection.js';
import { cyreneEyeOpenness } from '../animation/eye-effect-layer.js';
import { demoMode } from '../resources/build-profile.js';

const CATEGORIES = {
  neutral: 'rest', smile: 'joy', happy: 'joy', closed_smile: 'rest',
  wink: 'joy', surprise: 'mood', concerned: 'mood', closed: 'rest',
};
const EFFECT_TAGS = { hold_tears: '含泪光', teary: '含泪眼', starry: '含星眼' };
const SAMPLE_LABELS = { wink: '定格 Wink', ear_twitch: '定格抖耳' };
const IRIS_LABELS = { stars: '星星眼', hearts: '爱心眼' };
const HELD_VISIBLE_EYE = { wink_left: 'right', wink_right: 'left', wink: 'right' };
const HIDDEN_WEIGHT = 1e-5;
const occupiesEyes = (option) => closedFace(option?.id) || option?.blocksEyeOverlay === true;
const selectedBase = (state) => state.expressionLayers?.base ?? state.baseExpression ?? state.expression;
const badge = (label, tone = 'info') => ({ label, tone });

export function expressionOptionLabel(option) {
  return option?.dynamic ? SAMPLE_LABELS[option.id] ?? option.label : option?.label;
}

export function expressionCardMetadata(option) {
  return {
    category: option.category ?? CATEGORIES[option.id] ?? 'mood',
    tag: closedFace(option.id) ? '闭眼' : option.blocksEyeOverlay ? '占眼' : EFFECT_TAGS[option.id],
  };
}

function visibleEyes({ left, right }) {
  if (left <= HIDDEN_WEIGHT && right <= HIDDEN_WEIGHT) return 'none';
  if (left <= HIDDEN_WEIGHT) return 'right';
  if (right <= HIDDEN_WEIGHT) return 'left';
  return 'both';
}

function visibleEyesWithoutBlink(weights, state) {
  const blinkWeight = state.blinkWeight ?? 0;
  if (blinkWeight <= HIDDEN_WEIGHT) return visibleEyes(weights);
  if (blinkWeight < 1 - HIDDEN_WEIGHT) {
    const scale = 1 - blinkWeight;
    return visibleEyes({ left: weights.left / scale, right: weights.right / scale });
  }

  if (state.postureFaceLocked) return 'none';
  // Cyrene still exposes its sampled face and held-eye weights at the blink peak.
  if (state.characterId === 'cyrene' && state.baseWeights && state.heldEyeWeights) {
    const { left, right } = cyreneEyeOpenness({ ...state, blinkWeight: 0 });
    return visibleEyes({ left: left * weights.weight, right: right * weights.weight });
  }

  // Fall back to the selected layers when the unscaled weights are unavailable.
  const base = selectedBase(state);
  const eye = state.expressionLayers?.eye;
  if (closedFace(base) || state.expressionOptions?.some(
    (option) => !option.layer && option.id === base && option.blocksEyeOverlay === true,
  )) return 'none';
  return HELD_VISIBLE_EYE[eye] ?? 'both';
}

const eyeSides = (open) => open === 'right' ? ['左', '右'] : ['右', '左'];

export function describeGazeSuppression(state) {
  const { characterId, attention, expressionLayers, blinkWeight = 0 } = state;
  if (!attention?.available) return null;
  const adult = characterId === 'cyrene';
  const nativeGaze = attention.gaze === 'off';
  const eye = expressionLayers?.eye;
  const open = adult ? HELD_VISIBLE_EYE[eye] ?? 'both'
    : attention.eyeWeights ? visibleEyesWithoutBlink(attention.eyeWeights, state) : 'both';
  const closed = adult ? attention.eyeWeight <= HIDDEN_WEIGHT && (
    blinkWeight <= HIDDEN_WEIGHT || closedFace(selectedBase(state)) || state.postureFaceLocked
  ) : open === 'none';
  if (closed) {
    return nativeGaze ? badge('原生视线 · 此时视线调整会暂隐', 'muted')
      : badge(adult ? '闭眼/动作中 · 视线暂隐' : '眼部被表情占用 · 视线暂隐', 'warning');
  }
  if (open === 'left' || open === 'right') {
    const [closedSide, visible] = eyeSides(open);
    if (adult) {
      const label = eye === 'wink' ? '单眼闭合 · 仅睁开侧可见视线' : `${closedSide}眼闭合 · 仅${visible}眼可见视线`;
      return badge(label, nativeGaze ? 'muted' : 'info');
    }
    return badge(`${closedSide}眼闭合 · 仅${visible}眼${nativeGaze ? '可' : ''}跟随视线`);
  }
  return null;
}

function eyeVisibilityBadge(open, name) {
  if (open === 'none') {
    return badge(`双眼闭合或被占用 · ${name}暂隐`, 'warning');
  }
  if (open === 'both') return null;
  const [closed, visible] = eyeSides(open);
  return badge(`${closed}眼闭合 · 仅${visible}眼显示${name}`);
}

function effectVisibility(effect, name, state) {
  if (!effect || effect.weight <= HIDDEN_WEIGHT) return null;
  return eyeVisibilityBadge(visibleEyesWithoutBlink(effect, state), name);
}

function irisToneVisibility(effect, state, name) {
  if (!effect.weight) return null;
  // Use the sampled lids before the shader clamps nearly closed eyes. This
  // keeps the badge stable even at the peak of an automatic blink.
  let open;
  if (state.characterId === 'cyrene' && state.baseWeights) {
    open = visibleEyes(cyreneEyeOpenness({ ...state, blinkWeight: 0 }));
  } else if (state.eyeOpenness?.unblinkedLeft !== undefined) {
    open = visibleEyes({ left: state.eyeOpenness.unblinkedLeft, right: state.eyeOpenness.unblinkedRight });
  } else open = visibleEyesWithoutBlink(effect, state);
  return eyeVisibilityBadge(open, name);
}

function tearVisibility(tears, state, adult) {
  if (tears.weight <= HIDDEN_WEIGHT) return null;
  const full = tears.weight * (1 - HIDDEN_WEIGHT);
  const left = tears.closedLeft >= full, right = tears.closedRight >= full;
  if (left && right) return badge(adult ? '闭眼 · 双侧睫缝泪水' : '闭眼 · 原生泪眼');
  if (left || right) return badge(`${left ? '左' : '右'}眼闭合 · ${adult ? '睁眼水线 + 闭眼泪水' : '双侧原生泪眼'}`);
  const base = selectedBase(state);
  if (state.expressionOptions?.some(row => row.id === base && row.blocksEyeOverlay && base !== 'wink')
    && visibleEyesWithoutBlink(tears, state) === 'none') return badge('眼部被表情占用 · 泪眼暂隐', 'warning');
  return null;
}

function tearSlot(state) {
  const tears = state.eyeEffects?.tears, trail = state.tearTrail ?? 'off';
  const manual = typeof tears?.requested === 'number';
  const followsWetFace = selectedBase(state) === (state.characterId === 'cyrene' ? 'hold_tears' : 'teary');
  const enabled = Boolean(tears && (manual ? tears.requested > 0 : followsWetFace));
  const cheek = { drop: '单滴定格', stream: '双颊泪流定格' }[trail];
  const label = [enabled ? '开启' : '关闭', cheek].filter(Boolean).join(' · ');
  return { id: manual || cheek ? 'tears' : null, enabled, label, available: Boolean(tears || state.capabilities?.tearTrail),
    selected: enabled || Boolean(cheek), resetValue: 'auto', resetLabel: cheek ? '恢复泪水跟随表情并清除泪痕' : '恢复泪水跟随表情' };
}

function describeEyeEffects(state, base, adult, darkEyes, brightEyes, sweat) {
  const { tears, stars, hearts } = state.eyeEffects ?? {};
  let tearBadges = null;
  if (tears) {
    const followsFace = base.id === (adult ? 'hold_tears' : 'teary');
    let source = '自动 · 跟随表情';
    if (tears.requested === 'auto') {
      if (followsFace) source = `自动 · 来自「${base.label}」`;
    } else if (tears.requested === 0) {
      source = followsFace ? '手动关闭 · 已覆盖表情默认' : '手动关闭';
    } else {
      source = '手动开启';
    }
    tearBadges = {
      source: badge(source, tears.requested === 'auto' ? 'muted' : 'info'),
      visibility: tearVisibility(tears, state, adult),
    };
  }

  let irisBadges = null;
  if (stars || hearts) {
    const mode = stars?.requested > 0 ? 'stars' : hearts?.requested > 0 ? 'hearts'
      : stars?.requested === 'auto' || hearts?.requested === 'auto' ? 'auto' : 'off';
    const followsFace = Boolean(stars && base.id === 'starry');
    const manualOff = mode === 'off' || (followsFace && mode === 'auto' && stars.requested === 0);
    let source = '自动 · 跟随表情';
    if (mode === 'hearts') source = followsFace ? '手动爱心眼 · 已覆盖自动星星眼' : '手动爱心眼';
    else if (mode === 'stars') source = followsFace ? '手动星星眼 · 已覆盖表情默认' : '手动星星眼';
    else if (manualOff) {
      source = followsFace ? '手动关闭 · 已覆盖自动星星眼' : '手动关闭';
    } else if (followsFace && stars.weight > HIDDEN_WEIGHT) {
      source = `自动 · 来自「${base.label}」`;
    }
    const activeId = stars?.weight > HIDDEN_WEIGHT ? 'stars' : hearts?.weight > HIDDEN_WEIGHT ? 'hearts' : null;
    const effect = activeId === 'stars' ? stars : activeId === 'hearts' ? hearts : null;
    irisBadges = {
      mode,
      active: effect ? { id: activeId, label: IRIS_LABELS[activeId], requested: effect.requested } : null,
      source: badge(source, mode === 'auto' && !manualOff ? 'muted' : 'info'),
      visibility: effectVisibility(effect, '图案', state),
    };
  }
  const darkBadges = brightEyes && darkEyes ? {
    source: brightEyes.requested === 'auto' && darkEyes.requested === 'auto' ? badge('自动 · 自然', 'muted')
      : badge(brightEyes.requested > 0 ? '手动 · 亮眸微光' : darkEyes.requested > 0 ? '手动 · 暗眸' : '手动 · 自然'),
    visibility: irisToneVisibility(brightEyes, state, '亮眸微光') ?? irisToneVisibility(darkEyes, state, '暗眸'),
  } : darkEyes ? {
    source: darkEyes.requested === 'auto' ? badge('自动 · 关闭', 'muted') :
      badge(darkEyes.requested === 0 ? '手动关闭' : '手动开启'),
    visibility: irisToneVisibility(darkEyes, state, '暗眸'),
  } : null;
  // The requested face can change while the sampled shy face stays paused.
  // Mem's shy recipe is the only automatic source of this native glyph.
  const sweatSource = sweat ? (sweat.requested === 'auto'
    ? badge(sweat.weight > 0 ? '自动 · 来自「害羞」' : '自动 · 关闭', 'muted')
    : badge(sweat.requested > 0 ? '手动开启' : '手动关闭')) : null;
  return { tears: tearBadges, iris: irisBadges, darkEyes: darkBadges, sweat: sweatSource };
}

function manualEffectSlot(id, channel, label, resetLabel) {
  const manual = typeof channel?.requested === 'number';
  return { id: manual ? id : null, available: manual, label, resetLabel };
}

export function evaluateExpressionUiState(state) {
  const adult = state.characterId === 'cyrene';
  const options = state.expressionOptions ?? [];
  const baseOptions = options.filter((row) => !row.layer);
  // The adult actor only exposes eye options when its eye overlay rig is available.
  const eyeOptions = options.filter((row) => row.layer === 'eye');
  const browOptions = options.filter(row => row.layer === 'brow');
  const mouthOptions = options.filter(row => row.layer === 'mouth');
  const earOptions = options.filter((row) => row.layer === 'ears');
  const base = selectedBase(state) ?? 'neutral';
  const { brow = null, eye = null, mouth = null, ears = null } = state.expressionLayers ?? {};
  const baseOption = baseOptions.find((row) => row.id === base);
  const supportedEffect = id => state.capabilities?.eyeEffects?.includes(id) ? state.eyeEffects?.[id] : undefined;
  const stars = supportedEffect('stars'), hearts = supportedEffect('hearts');
  const darkEyes = supportedEffect('darkEyes'), brightEyes = supportedEffect('brightEyes'), sweat = supportedEffect('sweat');
  const overlaySlot = (id, rows) => ({
    id, label: expressionOptionLabel(rows.find(row => row.id === id)) ?? id, available: rows.length > 0,
  });
  const slots = {
    base: { id: base, label: base === 'neutral' ? '默认' : baseOption?.label ?? base, available: true },
    brow: overlaySlot(brow, browOptions),
    eye: overlaySlot(eye, eyeOptions),
    tears: tearSlot(state),
    darkEyes: brightEyes ? {
      id: brightEyes.requested > 0 ? 'brightEyes' : typeof darkEyes?.requested === 'number' || brightEyes.requested === 0 ? 'darkEyes' : null,
      available: true, selected: brightEyes.requested > 0 || darkEyes?.requested > 0,
      label: brightEyes.requested > 0 ? '亮眸微光' : darkEyes?.requested > 0 ? '暗眸' : '自然', resetLabel: '恢复自然眼神',
    } : { id: typeof darkEyes?.requested === 'number' ? 'darkEyes' : null, available: Boolean(darkEyes),
      selected: darkEyes?.requested > 0, label: darkEyes?.requested > 0 ? '开启' : '关闭', resetLabel: '恢复默认暗眸' },
    sweat: manualEffectSlot('sweat', sweat, sweat?.requested > 0 ? '开启' : '关闭', '恢复汗滴跟随表情'),
    mouth: overlaySlot(mouth, mouthOptions),
    ears: overlaySlot(ears, earOptions),
  };
  const occupied = occupiesEyes(baseOption);
  const subtle = state.expressionIntensity === 'subtle';
  const baseEyeLock = !occupied ? '' : closedFace(base)
    ? `当前「${slots.base.label}」已闭眼，切回睁眼表情后可叠加单眼`
    : `当前「${slots.base.label}」已占用眼部，切回其他未占眼表情后可叠加单眼`;
  const eyeLayerLockReason = baseEyeLock;
  const eyeConflict = eye ? (adult
    ? '已叠加单眼，闭眼表情暂不可选。如需切换，可用当前组合中的 × 或再点已选项取消'
    : '已叠加单眼，闭眼或占眼表情暂不可选。如需切换，可用当前组合中的 × 或再点已选项取消 Wink') : '';
  const releaseEye = eye ? (adult ? '取消单眼闭合' : '取消 Wink') : '';
  const strengthHint = '切回标准强度';
  const combinedHint = releaseEye ? `${strengthHint}并${releaseEye}` : strengthHint;
  const strengthReason = hint => `已启用柔和强度，${adult ? '闭眼' : '闭眼或占眼'}表情暂不可选。请先${hint}`;
  const strengthLocksBase = subtle && baseOptions.some(row => !allowsSubtle(row));
  const overlayItems = (rows, slot, lockReason) => rows.map((row) => ({
    ...row,
    label: expressionOptionLabel(row),
    selected: row.id === slot.id,
    replaces: !lockReason && row.id !== slot.id ? slot.label : null,
    lockReason,
  }));
  return {
    slots,
    selectionCli: demoMode ? '' : [`--expression ${state.expression ?? 'neutral'}`, subtle && '--intensity subtle',
      typeof state.eyeEffects?.tears?.requested === 'number' && `--tears ${Number(slots.tears.enabled)}`,
      typeof stars?.requested === 'number' && `--stars ${stars.requested}`,
      typeof hearts?.requested === 'number' && `--hearts ${hearts.requested}`,
      state.tearTrail && state.tearTrail !== 'off' && `--tear-trail ${state.tearTrail}`,
      typeof darkEyes?.requested === 'number' && `--dark-eyes ${Number(darkEyes.requested > 0)}`,
      typeof brightEyes?.requested === 'number' && `--bright-eyes ${Number(brightEyes.requested > 0)}`,
      slots.sweat.id && `--sweat ${sweat.requested}`].filter(Boolean).join(' '),
    subtleLockReason: allowsSubtle(baseOption) ? '' : `「${slots.base.label}」占用眼部，须使用标准强度`,
    baseItems: baseOptions.map(row => {
      const lockedByEye = occupiesEyes(row) && eyeConflict;
      const softHint = subtle && !allowsSubtle(row) ? (lockedByEye ? combinedHint : strengthHint) : '';
      return { ...row, selected: row.id === base,
        lockReason: softHint ? strengthReason(softHint) : lockedByEye || '',
        lockHint: softHint || (lockedByEye ? '先取消单眼闭合' : ''),
      };
    }),
    eyeItems: overlayItems(eyeOptions, slots.eye, eyeLayerLockReason),
    browItems: overlayItems(browOptions, slots.brow, ''),
    mouthItems: overlayItems(mouthOptions, slots.mouth, ''),
    earItems: overlayItems(earOptions, slots.ears, ''),
    baseEyeConflict: strengthLocksBase ? strengthReason(combinedHint) : eyeConflict,
    eyeLayerLockReason,
    eyeEffectBadges: describeEyeEffects(state, slots.base, adult, darkEyes, brightEyes, sweat),
    gazeSuppression: describeGazeSuppression(state),
  };
}
