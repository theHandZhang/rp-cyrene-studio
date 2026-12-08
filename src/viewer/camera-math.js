/** Pure camera math; distances are avatar units, FOV is vertical degrees. */
export const PERSPECTIVE_FOV = 42;
export const MIN_CAMERA_ZOOM = 0.5;
export const MAX_CAMERA_ZOOM = 4;
// Shared by the render contract and the interactive Skill preview.
export const CAMERA_RANGES = Object.freeze({
  zoom: Object.freeze([MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM]),
  azimuth: Object.freeze([-180, 180]), elevation: Object.freeze([-35, 35]),
  panX: Object.freeze([-.35, .35]), panY: Object.freeze([-.35, .35]),
});
export const isProjection = (value) => value === 'orthographic' || value === 'perspective';

function positive(value, name) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} must be positive and finite.`);
  return value;
}
function halfFovTangent(fov) {
  positive(fov, 'fov');
  if (fov >= 180) throw new RangeError('fov must be less than 180 degrees.');
  return Math.tan(fov * Math.PI / 360);
}

// Same portrait/full framing as the original orthographic viewer. No scene bounds.
export function avatarViewHeight(spanX, spanY, aspect, view) {
  if (!Number.isFinite(spanX) || spanX < 0) throw new RangeError('spanX must be nonnegative and finite.');
  positive(spanY, 'spanY'); positive(aspect, 'aspect');
  if (view !== 'portrait' && view !== 'full') throw new TypeError('Unknown camera view.');
  const requestedHeight = view === 'full' ? spanY * 1.10 : spanY * 0.50;
  const minimumWidth = view === 'full' ? spanX * 1.12 : spanY * 0.38;
  return positive(Math.max(requestedHeight, minimumWidth / aspect), 'viewHeight');
}

export function perspectiveDistance(viewHeight, fov = PERSPECTIVE_FOV) {
  return positive(positive(viewHeight, 'viewHeight') / (2 * halfFovTangent(fov)), 'distance');
}

export function perspectiveVisibleHeight(distance, fov = PERSPECTIVE_FOV) {
  return positive(2 * positive(distance, 'distance') * halfFovTangent(fov), 'visibleHeight');
}

// Perspective OrbitControls dollies instead of changing camera.zoom. The public
// zoom remains 0.5..4 and measures magnification at the current orbit target.
export function distanceZoom(baseDistance, distance) {
  const zoom = positive(baseDistance, 'baseDistance') / positive(distance, 'distance');
  return Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, zoom));
}
