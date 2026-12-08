/** Web-authored wider soft cheek halo: the user-selected C study, not game shading.
 * Original full-resolution R/detail sampling stays untouched. These atlas values
 * are valid only with the audited adult skin island and declared source texture.
 */
export const FACE_BLUSH_AREA = Object.freeze({
  id: 'wide-c',
  scale: Object.freeze([1.24, 1.16]),
  centers: Object.freeze([Object.freeze([.334891, .489628]), Object.freeze([.664132, .489628])]),
  softCap: .55,
  kernel: Object.freeze([1, 4, 6, 4, 1]),
  texelStep: 4 / 1024,
  noseGuard: Object.freeze([.070, .110]),
  upperGuard: Object.freeze([.452, .477]),
  lowerGuard: Object.freeze([.570, .600]),
  sourceName: 'W_160_Maid_Face_ExpressionMap_00',
  sourcePathID: '2790083752718748404',
  sourceSha256: '3332f38281afa7ae50e2c9074fe061d286a15526991cc72c1f0079fcafb10eb5',
  dimensions: Object.freeze([1024, 1024]),
});
const same = (a, b) => Array.isArray(a) && a.length === b.length && a.every((v, i) => v === b[i]);

/** Geometry is already hash-verified by buildFrontlitDetails. Texture checks here
 * bind its declared identity, decoded dimensions, color space and ST; this is not
 * an independent runtime hash of downloaded PNG bytes (local asset QA does that).
 * Any mismatch retains the original R mask instead of guessing a broader region.
 */
export function faceBlushAreaAvailable({ details, record, binding, texture } = {}) {
  return Boolean(details?.enabled === true && details.kind === 'face'
    && details.diagnostics?.status === 'ready' && same(details.diagnostics.vertices, [1110, 92, 0])
    && record?.role === 'face' && record.sourceName === 'Cyrene_00_Mat_Face'
    && binding?.sourceName === FACE_BLUSH_AREA.sourceName
    && binding.sourcePathID === FACE_BLUSH_AREA.sourcePathID
    && binding.sha256 === FACE_BLUSH_AREA.sourceSha256
    && binding.colorSpace === 'linear' && same(binding.scale, [1, 1]) && same(binding.offset, [0, 0])
    && binding.width === 1024 && binding.height === 1024 && binding.wrapU === 0 && binding.wrapV === 0
    && texture?.image?.width === 1024 && texture.image.height === 1024
    && texture.flipY === false && texture.colorSpace === '');
}

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function faceBlushAreaGuard(u, v) {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return 0;
  return smooth(...FACE_BLUSH_AREA.noseGuard, Math.abs(u - .5))
    * smooth(...FACE_BLUSH_AREA.upperGuard, v) * (1 - smooth(...FACE_BLUSH_AREA.lowerGuard, v));
}

/** Numeric reference for synthetic tests; the production path uses GLSL below. */
export function expandedFaceBlushMask(raw, uv, sample) {
  const safe = faceBlushAreaGuard(...uv);
  if (safe <= 0 || raw >= FACE_BLUSH_AREA.softCap) return raw;
  const center = FACE_BLUSH_AREA.centers[uv[0] < .5 ? 0 : 1];
  const q = uv.map((v, i) => center[i] + (v - center[i]) / FACE_BLUSH_AREA.scale[i]);
  let sum = 0;
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
    sum += Math.min(sample(q[0] + i * FACE_BLUSH_AREA.texelStep, q[1] + j * FACE_BLUSH_AREA.texelStep), FACE_BLUSH_AREA.softCap)
      * FACE_BLUSH_AREA.kernel[i + 2] * FACE_BLUSH_AREA.kernel[j + 2];
  }
  return Math.max(raw, sum / 256 * safe);
}

const n = value => value.toFixed(6);
const pair = values => `vec2(${values.map(n).join(', ')})`;
export const faceBlushAreaGLSL = /* glsl */`
  float expandedFaceBlushMask(float rawCheek, vec2 uv) {
    float safe = smoothstep(${FACE_BLUSH_AREA.noseGuard.map(n).join(', ')}, abs(uv.x - .5))
      * smoothstep(${FACE_BLUSH_AREA.upperGuard.map(n).join(', ')}, uv.y)
      * (1.0 - smoothstep(${FACE_BLUSH_AREA.lowerGuard.map(n).join(', ')}, uv.y));
    // Exact C-equivalent early outs: zero gate cannot contribute, and the
    // capped positive kernel can never exceed a native high-valued detail.
    if (safe <= 0.0 || rawCheek >= ${n(FACE_BLUSH_AREA.softCap)}) return rawCheek;
    vec2 center = uv.x < .5 ? ${pair(FACE_BLUSH_AREA.centers[0])} : ${pair(FACE_BLUSH_AREA.centers[1])};
    vec2 q = center + (uv - center) / uFaceBlushAreaScale;
    float sum = 0.0;
    for (int j = -2; j <= 2; j++) {
      float wy = j == 0 ? 6.0 : (abs(j) == 1 ? 4.0 : 1.0);
      for (int i = -2; i <= 2; i++) {
        float wx = i == 0 ? 6.0 : (abs(i) == 1 ? 4.0 : 1.0);
        float value = texture2D(uFaceExpression, q + vec2(float(i), float(j)) * (4.0 / 1024.0)).r;
        sum += min(value, ${n(FACE_BLUSH_AREA.softCap)}) * wx * wy;
      }
    }
    return max(rawCheek, sum / 256.0 * safe);
  }
`;
