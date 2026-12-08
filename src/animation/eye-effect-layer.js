// @ts-check
export const EYE_EFFECT_DEFAULTS = Object.freeze({ tears: 'auto', stars: 'auto', hearts: 'auto', darkEyes: 'auto', brightEyes: 'auto', sweat: 'auto' });
/** @typedef {keyof typeof EYE_EFFECT_DEFAULTS} EyeEffectId */
/** @typedef {'auto'|number} EyeEffectValue */
/** @typedef {Partial<Record<EyeEffectId, EyeEffectValue>>} EyeEffectsPatch */
/** @typedef {{left?: number, right?: number, unblinkedLeft?: number, unblinkedRight?: number, closedLeft?: number, closedRight?: number, closedBead?: number}} EyeOpenness */
/** @typedef {{requested: EyeEffectValue, weight: number, left?: number, right?: number, closedLeft?: number, closedRight?: number, closedBead?: number}} EyeChannel */
/** @typedef {{baseExpression?: string, baseWeights?: Record<string, number>, poseWeights?: Record<string, number>,
 *   heldEyeWeights?: {left?: number, right?: number, wink?: number}, blinkWeight?: number, winkWeight?: number,
 *   tearBeadOpacity?: number,
 *   tears?: number, stars?: number, hearts?: number}} EyeEffectPose */
/** @typedef {{autoWeight: (pose: EyeEffectPose) => number, update: (channel: EyeChannel) => void,
 *   mixWeight?: (weight: number, pose: EyeEffectPose) => number, available?: () => boolean}} EyeEffectAdapter */
export const TEAR_TRAILS = Object.freeze(['off', 'drop', 'stream']);
/** @param {unknown} mode @returns {mode is 'off'|'drop'|'stream'} */
export const validTearTrail = mode => typeof mode === 'string' && TEAR_TRAILS.includes(mode);

const unit = (value = 0) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
// Companion morph blends approach their endpoints asymptotically. Stop a
// residual weight on a held/occupied lid at the face controller's settle epsilon.
const irisOpenness = (value = 0) => value <= 1e-5 ? 0 : value >= 1 - 1e-5 ? 1 : unit(value);
// A passing lid covers the iris physically. Fading its shader while the
// iris is still visible would lighten it on every blink.
/** @param {EyeOpenness} openness @param {'left'|'right'} side */
export function darkEyeOpenness(openness, side) {
  const visible = irisOpenness(openness?.[side]);
  if (!visible) return 0;
  const sustained = side === 'left' ? openness.unblinkedLeft : openness.unblinkedRight;
  return irisOpenness(sustained ?? visible);
}
/** @param {unknown} value @returns {value is EyeEffectValue} */
export const validEyeEffectValue = value =>
  value === 'auto' || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1);
// Canonicalize the caller's request before sampling. Pose and eyelid weights
// remain continuous during transitions.
/** @param {string} id @param {EyeEffectValue} value */
export function normalizeEyeEffectRequest(id, value) {
  if (value === 'auto') return value;
  return id === 'tears' || isIrisEffect(id) ? Number(value > 0) : value || 0;
}
/** @param {string} id */
export const isIrisEffect = id => id === 'darkEyes' || id === 'brightEyes';
/** @param {EyeEffectValue|undefined} a @param {EyeEffectValue|undefined} b */
export const conflictingEyeEffects = (a, b) => Number(a) > 0 && Number(b) > 0;
/** @param {EyeEffectsPatch} patch @param {Partial<Record<EyeEffectId, Pick<EyeChannel,'requested'>>>} channels */
export function eyeEffectsConflictError(patch, channels = {}) {
  if (conflictingEyeEffects(patch.stars ?? channels.stars?.requested, patch.hearts ?? channels.hearts?.requested))
    return Object.assign(new TypeError('星星眼和爱心眼共用眼部形变，不能同时启用。'), { code: 'INCOMPATIBLE_OPTIONS' });
  if (conflictingEyeEffects(patch.darkEyes ?? channels.darkEyes?.requested, patch.brightEyes ?? channels.brightEyes?.requested)) {
    // A partial patch may be turning either effect on. Keep the new selection
    // and suggest explicitly clearing the other one in the same event.
    const other = Number(patch.brightEyes) > 0 ? 'darkEyes' : 'brightEyes';
    const suggestion = JSON.stringify({ eyeEffects: { ...patch, [other]: 0 } });
    return Object.assign(new TypeError(`暗眸和亮眸微光不能同时启用。请改用 ${suggestion}`), {
      code: 'INCOMPATIBLE_OPTIONS', details: { conflictingOptions: ['darkEyes', 'brightEyes'], suggestion },
    });
  }
}
/** @param {EyeEffectsPatch} patch @param {Parameters<typeof eyeEffectsConflictError>[1]} [channels] */
export const eyeEffectsPatchConflicts = (patch, channels) => Boolean(eyeEffectsConflictError(patch, channels));

/** @param {unknown} raw @returns {EyeEffectsPatch} */
export function parseEyeEffectsPatch(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || ![null, Object.prototype].includes(Object.getPrototypeOf(raw)))
    throw new TypeError('eyeEffects 必须是普通 JSON 对象。');
  const keys = Reflect.ownKeys(raw);
  if (!keys.length || keys.some(id => !Object.hasOwn(EYE_EFFECT_DEFAULTS, id)))
    throw new TypeError('eyeEffects 包含空配置或未知特效。');
  /** @type {EyeEffectsPatch} */
  const patch = {};
  for (const id of /** @type {EyeEffectId[]} */ (keys)) {
    const field = Object.getOwnPropertyDescriptor(raw, id);
    if (!field || !Object.hasOwn(field, 'value') || !validEyeEffectValue(field.value))
      throw new TypeError(`eyeEffects.${id} 必须是 auto 或 0–1 的有限数字。`);
    patch[id] = normalizeEyeEffectRequest(id, field.value);
  }
  const conflict = eyeEffectsConflictError(patch);
  if (conflict) throw conflict;
  return patch;
}

/** @param {(left: number, right: number) => void} apply @param {() => boolean} [available] @returns {EyeEffectAdapter} */
export const darkEyesAdapter = (apply, available) => ({
  available,
  autoWeight: () => 0,
  update: ({ left = 0, right = 0 }) => apply(left, right),
});

/** @param {string} characterId @param {string|undefined} baseExpression */
export const autoSweatWeight = (characterId, baseExpression) => Number(characterId === 'mem' && baseExpression === 'shy');
/** @param {string} characterId @param {(weight: number) => void} apply @returns {EyeEffectAdapter} */
export const sweatAdapter = (characterId, apply) => ({
  autoWeight: pose => autoSweatWeight(characterId, pose.baseExpression),
  mixWeight: value => Number(value > 0),
  update: ({ weight }) => apply(weight),
});

/** @param {EyeEffectId} id @returns {EyeChannel} */
function initialChannel(id) {
  const state = { requested: EYE_EFFECT_DEFAULTS[id], weight: 0 };
  if (id === 'sweat') return state;
  return { ...state, left: 0, right: 0, ...(id === 'tears' ? { closedLeft: 0, closedRight: 0, closedBead: 0 } : {}) };
}

/** Open and sustained-closure weights are separate so a passing blink never
 * brings up closed-lid water or the anchored bead.
 * @param {Partial<Record<EyeEffectId, EyeEffectAdapter>>} adapters */
export function createEyeEffectLayer(adapters = {}) {
  const ids = Object.freeze(/** @type {EyeEffectId[]} */ (Object.keys(adapters)));
  const withoutIris = Object.freeze(ids.filter(id => !isIrisEffect(id)));
  /** @type {readonly EyeEffectId[]} */
  const emptyIds = Object.freeze([]);
  const channels = Object.fromEntries(ids.map(id => [id, initialChannel(id)]));
  let disposed = false;
  // Companions bind morphs before materials are installed. A later shader
  // fallback also revokes this material-backed channel while morphs stay usable.
  const activeIds = () => disposed ? emptyIds :
    adapters.darkEyes?.available?.() === false || adapters.brightEyes?.available?.() === false ? withoutIris : ids;
  return {
    get ids() {
      return activeIds();
    },
    resetForCapture() {
      if (disposed) return;
      for (const id of activeIds()) {
        const channel = channels[id];
        Object.assign(channel, initialChannel(id));
        adapters[id]?.update(channel);
      }
    },
    /** @param {unknown} raw */
    set(raw) {
      if (disposed) return false;
      let patch;
      try { patch = parseEyeEffectsPatch(raw); } catch { return false; }
      const entries = Object.entries(patch);
      /** @type {readonly string[]} */
      const supported = activeIds();
      if (entries.some(([id]) => !supported.includes(id)) || eyeEffectsPatchConflicts(patch, channels)) return false;
      for (const [id, value] of entries) channels[id].requested = value;
      return true;
    },
    /** @param {EyeEffectPose} pose @param {EyeOpenness} openness */
    update(pose, openness) {
      if (disposed) return;
      const manualStars = Number(channels.stars?.requested) > 0;
      const manualHearts = Number(channels.hearts?.requested) > 0;
      for (const id of activeIds()) {
        const channel = channels[id], adapter = /** @type {EyeEffectAdapter} */ (adapters[id]);
        const overridden = (id === 'stars' && manualHearts) || (id === 'hearts' && manualStars);
        const requestWeight = overridden ? 0 : channel.requested === 'auto' ? unit(adapter.autoWeight(pose)) : channel.requested;
        const weight = adapter.mixWeight?.(requestWeight, pose) ?? requestWeight;
        channel.weight = weight;
        if (id !== 'sweat') {
          channel.left = weight * (isIrisEffect(id) ? darkEyeOpenness(openness, 'left') : unit(openness?.left));
          channel.right = weight * (isIrisEffect(id) ? darkEyeOpenness(openness, 'right') : unit(openness?.right));
        }
        if (id === 'tears') {
          channel.closedLeft = weight * unit(openness?.closedLeft);
          channel.closedRight = weight * unit(openness?.closedRight);
          channel.closedBead = weight * unit(openness?.closedBead);
        }
        adapter.update(channel);
      }
    },
    getState() {
      if (disposed) return {};
      return Object.fromEntries(activeIds().map(id => [id, { ...channels[id] }]));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const id of ids) {
        Object.assign(channels[id], initialChannel(id));
      }
    },
  };
}

/** Sample held lids independently from the transient blink and live Wink.
 * @param {EyeEffectPose} pose */
export function cyreneEyeOpenness({ baseWeights = {}, poseWeights = baseWeights, heldEyeWeights = {}, blinkWeight, winkWeight, tearBeadOpacity = 1 } = {}) {
  const closed = unit((poseWeights.closed_smile ?? 0) + (poseWeights.calm_closed ?? 0) + (poseWeights.pray_closed ?? 0));
  const heldLeft = unit(unit(heldEyeWeights.left) + unit(heldEyeWeights.wink));
  const heldRight = unit(heldEyeWeights.right);
  const unblinkedLeft = (1 - closed) * (1 - heldLeft) * (1 - unit(winkWeight));
  const unblinkedRight = (1 - closed) * (1 - heldRight);
  const open = {
    left: unblinkedLeft * (1 - unit(blinkWeight)), right: unblinkedRight * (1 - unit(blinkWeight)),
    unblinkedLeft, unblinkedRight,
    closedLeft: 1 - (1 - closed) * (1 - heldLeft),
    closedRight: 1 - (1 - closed) * (1 - heldRight), closedBead: 0,
  };
  open.closedBead = open.closedLeft * unit(tearBeadOpacity);
  return open;
}
