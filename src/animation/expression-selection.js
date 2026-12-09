// @ts-check
// Public facial expression selections. A single --expression is a comma-separated
// set, not a sequence: at most one selection per anatomical layer.
/** @typedef {'base' | 'brow' | 'eye' | 'mouth' | 'ears'} ExpressionLayer */
/** @typedef {{id: string, label?: string, layer?: ExpressionLayer, sampleTime?: number, dynamic?: boolean, blocksEyeOverlay?: boolean,
 *   category?: string, description?: string, autoEffects?: readonly string[]}} ExpressionOption */
export const FACE_SETTLE_SECONDS = 0.8;
export const WINK_SAMPLE_SECONDS = 0.235; // midpoint of the native Wink's full-weight hold
export const EAR_SAMPLES = Object.freeze({ ear_up: 0.15, ear_twitch: 0.15 });
export const EXPRESSION_INTENSITIES = Object.freeze({ normal: 1, subtle: .55 });
/** @param {unknown} value @returns {value is keyof typeof EXPRESSION_INTENSITIES} */
export const validExpressionIntensity = value => typeof value === 'string' && Object.hasOwn(EXPRESSION_INTENSITIES, value);
/** @template {ExpressionOption} T @param {T[]} rows */
function freezeOptions(rows) {
  return Object.freeze(rows.map(row => Object.freeze(row)));
}

export const EAR_ATTITUDES = freezeOptions([
  { id: 'ear_up', label: '耳朵上扬', layer: 'ears' },
  { id: 'ear_down', label: '耳朵低垂', layer: 'ears' },
  { id: 'ear_asymmetric', label: '一扬一垂', layer: 'ears' },
]);
/** @type {[string, string, ExpressionLayer][]} */
const faceRegions = [
  ['brow_soft', '柔和眉', 'brow'], ['brow_worried', '忧心眉', 'brow'],
  ['brow_furrowed', '轻皱眉', 'brow'], ['brow_raised', '轻扬眉', 'brow'], ['brow_cocked', '单挑眉', 'brow'],
  ['mouth_smile', '浅笑', 'mouth'], ['mouth_open', '轻开口', 'mouth'], ['mouth_o', '小圆口', 'mouth'],
  ['mouth_tight', '抿唇', 'mouth'], ['mouth_pout', '轻撅嘴', 'mouth'], ['mouth_frown', '轻撇嘴', 'mouth'],
  ['mouth_grin', '开怀笑口', 'mouth'], ['mouth_smirk', '单侧坏笑', 'mouth'],
];
export const FACE_REGION_OPTIONS = freezeOptions(faceRegions.map(([id, label, layer]) => ({ id, label, layer })));
export const CYRENE_FACE_REGION_OPTIONS = freezeOptions([
  ...FACE_REGION_OPTIONS,
  { id: 'brow_knitted', label: '微蹙眉', layer: 'brow' },
  { id: 'mouth_clenched', label: '咬牙', layer: 'mouth' },
]);
export const ADULT_OVERLAYS = freezeOptions([
  { id: 'wink_left', label: '左眼闭合', layer: 'eye' },
  { id: 'wink_right', label: '右眼闭合', layer: 'eye' },
  ...EAR_ATTITUDES.map(row => Object.hasOwn(EAR_SAMPLES, row.id)
    ? { ...row, sampleTime: EAR_SAMPLES[/** @type {keyof typeof EAR_SAMPLES} */ (row.id)] } : row),
  { id: 'wink', label: '单眼 Wink', layer: 'eye', dynamic: true, sampleTime: WINK_SAMPLE_SECONDS },
  { id: 'ear_twitch', label: '抖耳朵', layer: 'ears', dynamic: true, sampleTime: EAR_SAMPLES.ear_twitch },
  ...CYRENE_FACE_REGION_OPTIONS,
]);
/** @param {string | undefined} id */
export const closedFace = (id) => id === 'closed_smile' || id === 'calm_closed' || id === 'closed';
/** @param {ExpressionOption | undefined} base */
export const allowsSubtle = base => !closedFace(base?.id) && base?.id !== 'wink' && base?.id !== 'flustered' && !base?.blocksEyeOverlay;
/** @param {string} code @param {string} message @param {object} details @returns {never} */
function fail(code, message, details) {
  throw Object.assign(new Error(message), { code, details });
}
/** @param {string} id @param {readonly ExpressionOption[]} options @returns {never} */
function unknownExpression(id, options) {
  fail('UNSUPPORTED_EXPRESSION', `Unsupported expression: ${id}`, {
    option: '--expression', allowedValues: options.map(row => row.id), suggestion: '--expression neutral',
  });
}
/** @param {unknown} value */
export function expressionTokens(value) {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_-]*(?:,[a-z][a-z0-9_-]*)*$/u.test(value))
    fail('INVALID_ARGS', 'expression must contain comma-separated IDs without spaces.',
      { option: '--expression', suggestion: '--expression neutral' });
  return value.split(',');
}
/** @param {unknown} value @param {readonly ExpressionOption[]} options @param {string} intensity */
export function resolveExpression(value, options, intensity = 'normal') {
  /** @type {Record<ExpressionLayer, string | null>} */
  const slots = { base: null, brow: null, eye: null, mouth: null, ears: null };
  /** @type {Record<string, number>} */
  const sampleTimes = {};
  const ids = expressionTokens(value);
  for (const id of ids) {
    const option = options.find((row) => row.id === id);
    if (!option) unknownExpression(id, options);
    const slot = option.layer ?? 'base';
    if (slots[slot]) {
      const keep = slots[slot];
      const repair = ids.filter((item, index) => item === keep ? index === ids.indexOf(keep)
        : (options.find(row => row.id === item)?.layer ?? 'base') !== slot).join(',');
      fail('INCOMPATIBLE_OPTIONS', `${slot} 槽位只能选择一个表情，请保留 ${keep} 或 ${id}。`, {
        option: '--expression', slot, conflictingValues: [keep, id], allowedValues: [repair],
        suggestion: `--expression ${repair}`,
      });
    }
    slots[slot] = id;
    if (option.sampleTime !== undefined) sampleTimes[id] = option.sampleTime;
  }
  const base = slots.base ?? 'neutral';
  const baseOption = options.find(row => row.id === base);
  if (slots.eye && (closedFace(base) || baseOption?.blocksEyeOverlay)) {
    const repair = ids.filter(id => id !== slots.eye).join(',');
    fail('INCOMPATIBLE_OPTIONS', `表情 ${base} 已占用眼部通道，不能叠加 ${slots.eye}。`, {
      option: '--expression', slot: 'eye', conflictingValues: [base, slots.eye], allowedValues: [repair],
      suggestion: `--expression ${repair}`,
    });
  }
  if (!validExpressionIntensity(intensity)) fail('INVALID_ARGS', 'intensity 只接受 normal 或 subtle。',
    { option: '--intensity', allowedValues: Object.keys(EXPRESSION_INTENSITIES), suggestion: '--intensity normal' });
  if (intensity === 'subtle' && !allowsSubtle(baseOption))
    fail('INCOMPATIBLE_OPTIONS', `表情 ${base} 占用眼部，须使用标准强度 normal。`,
      { option: '--intensity', allowedValues: ['normal'], suggestion: '--intensity normal' });
  return Object.freeze({
    ...slots,
    base,
    ids: Object.freeze(ids),
    sampleTimes: Object.freeze(sampleTimes),
  });
}

// Selecting a new value replaces its own layer only; clicking a selected overlay clears it.
/** @param {string} current @param {string} id @param {readonly ExpressionOption[]} options */
export function toggleExpression(current, id, options) {
  const row = options.find((item) => item.id === id);
  if (!row) unknownExpression(id, options);
  /** @param {string} item */
  const layer = (item) => options.find((r) => r.id === item)?.layer ?? 'base';
  const ids = expressionTokens(current);
  const next = ids.filter((item) => layer(item) !== layer(id));
  if (!ids.includes(id) || !row.layer) next.push(id);
  const result = next.join(',') || 'neutral';
  resolveExpression(result, options);
  return result;
}
