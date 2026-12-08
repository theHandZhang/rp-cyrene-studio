import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CAMERA_RANGES, PERSPECTIVE_FOV, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM, isProjection, avatarViewHeight, perspectiveDistance, perspectiveVisibleHeight, distanceZoom } from './camera-math.js';

export const CHARACTER_VIEWS = Object.freeze(['closeup', 'portrait', 'full']);

// Web full-shot envelopes measured on the corrected Effect_02 sample at
// 1.45 s. Offset the orbit in depth only. Forward-reaching fingers and the
// rear sweep of the tails bound different poses, never the same idle frame.
const standing = { radius: 1.41, z: -1.08 };
const trailing = { radius: 1.47, z: -1.15 };
const reaching = { radius: 1.49, z: -.985 };
function waistFrame(actor, view) {
  if (view !== 'full' || actor?.id !== 'cyrene' || !actor.framingHeadroom) return null;
  const posture = actor.getViewState?.().posture;
  if (['talk', 'spread', 'reach_out'].includes(posture)) return reaching;
  if (['pray', 'think', 'akimbo', 'hold_arm', 'chest', 'worry', 'cover_mouth'].includes(posture)) return trailing;
  return standing;
}

/** Single camera/control pair. Snapshots contain presentation only, never actor
 * animation time. Bounds always belong to the selected actor, never scenery. */
export function createCharacterCamera({ canvas, initialProjection = 'perspective', initialView = 'closeup', initialZoom = .85,
  limitPanToActor = true, previewCamera = false, onChange = () => {}, controlsFactory = (camera, element) => new OrbitControls(camera, element) }) {
  const defaults = { projection: isProjection(initialProjection) ? initialProjection : 'perspective',
    view: CHARACTER_VIEWS.includes(initialView) ? initialView : 'closeup',
    zoom: Number.isFinite(initialZoom) ? THREE.MathUtils.clamp(initialZoom, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM) : .85 };
  let actor = null, controls = null, camera = null, view = defaults.view, width = 1, height = 1, viewHeight = 1, cameraDistance = 3, disposed = false;
  let headroom = 0, waist = null;
  const framingOffset = new THREE.Vector3();
  const previousRotation = new THREE.Quaternion(), localPan = new THREE.Vector3(), inverseRotation = new THREE.Quaternion();
  // Capture applies pan *after* orbit and zoom. Keep the preview target on
  // that screen plane even when the user pans first and then rotates.
  function syncPreviewPan() {
    if (!previewCamera || !actor) return;
    if (!controls.target.equals(controls.cursor)) {
      const size = visibleSize();
      localPan.subVectors(controls.target, controls.cursor).applyQuaternion(inverseRotation.copy(previousRotation).invert());
      localPan.x = THREE.MathUtils.clamp(localPan.x / size.width, ...CAMERA_RANGES.panX) * size.width;
      localPan.y = THREE.MathUtils.clamp(localPan.y / size.height, ...CAMERA_RANGES.panY) * size.height;
      localPan.z = 0;
      localPan.applyQuaternion(camera.quaternion).add(controls.cursor).sub(controls.target);
      if (localPan.lengthSq() > 1e-24) {
        camera.position.add(localPan);
        controls.target.add(localPan);
      }
    }
    previousRotation.copy(camera.quaternion);
  }
  function handleChange() { syncPreviewPan(); onChange(); }
  const makeCamera = projection => projection === 'perspective'
    ? new THREE.PerspectiveCamera(PERSPECTIVE_FOV, width / height, .001, 30)
    : new THREE.OrthographicCamera(-1, 1, 1, -1, .001, 30);
  function bindControls(projection) {
    controls?.removeEventListener('change', handleChange); controls?.dispose();
    camera = makeCamera(projection); controls = controlsFactory(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = .09;
    controls.enableRotate = controls.enableZoom = controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.minZoom = MIN_CAMERA_ZOOM; controls.maxZoom = MAX_CAMERA_ZOOM;
    controls.rotateSpeed = .55; controls.minPolarAngle = Math.PI * .23; controls.maxPolarAngle = Math.PI * .72;
    if (previewCamera) {
      controls.minPolarAngle = Math.PI / 2 - THREE.MathUtils.degToRad(CAMERA_RANGES.elevation[1]);
      controls.maxPolarAngle = Math.PI / 2 - THREE.MathUtils.degToRad(CAMERA_RANGES.elevation[0]);
    }
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.addEventListener('change', handleChange);
    controls.enabled = Boolean(actor);
  }
  bindControls(defaults.projection);
  function zoom() { return camera.isPerspectiveCamera ? distanceZoom(cameraDistance, Math.max(.00001, camera.position.distanceTo(controls.target))) : camera.zoom; }
  function presetTarget() {
    if (view === 'closeup') return actor.closeupTarget.clone();
    if (view === 'portrait') return actor.portraitTarget.clone();
    return actor.bounds.getCenter(new THREE.Vector3());
  }
  function frame() {
    const span = actor?.bounds.getSize(new THREE.Vector3()) ?? new THREE.Vector3(1, 1, 1);
    const aspect = width / height;
    viewHeight = view === 'closeup' ? Math.max(span.y * .30, span.y * .28 / aspect)
      : avatarViewHeight(span.x, span.y, aspect, view);
    headroom = actor?.framingHeadroom ?? 0;
    framingOffset.set(0, 0, 0);
    waist = waistFrame(actor, view);
    if (waist) {
      const { radius, z } = waist;
      const top = actor.bounds.max.y + headroom, bottom = actor.bounds.min.y - .38;
      framingOffset.set(0, (top + bottom) / 2, z).sub(presetTarget());
      const tangent = camera.isPerspectiveCamera ? Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) : 0;
      // A perspective side plane is tangent to the circle, while the top
      // and bottom planes must clear its nearest edge.
      viewHeight = Math.max((top - bottom) * 1.10 + 2 * radius * tangent,
        2 * radius * Math.hypot(1 / aspect, tangent));
    } else if (headroom > 0) {
      const target = presetTarget();
      // At the front of the actor a perspective frustum is shorter than at the orbit target.
      const depthMargin = camera.isPerspectiveCamera
        ? Math.max(0, actor.bounds.max.z - target.z) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) : 0;
      const normalTop = target.y + viewHeight / 2 - depthMargin;
      const haloTop = actor.bounds.max.y + headroom;
      const extraViewHeight = Math.max(headroom, haloTop + span.y * .03 - normalTop);
      // The same near-side perspective contraction also affects the feet.
      // Only equipped full-body presets need to extend the lower edge.
      let extraBelow = 0;
      if (view === 'full' && camera.isPerspectiveCamera) {
        const normalBottom = target.y - viewHeight / 2 + depthMargin;
        extraBelow = Math.max(0, normalBottom - actor.bounds.min.y + span.y * .03);
      }
      viewHeight += extraViewHeight + extraBelow;
      framingOffset.y = (extraViewHeight - extraBelow) / 2;
    }
    cameraDistance = camera.isPerspectiveCamera ? perspectiveDistance(viewHeight, camera.fov) : (actor?.bodyHeight ?? 1) * 3;
    camera.near = Math.max(.001, (actor?.bodyHeight ?? 1) * .005);
    if (camera.isPerspectiveCamera) {
      camera.aspect = aspect; controls.minDistance = cameraDistance / MAX_CAMERA_ZOOM; controls.maxDistance = cameraDistance / MIN_CAMERA_ZOOM;
    } else {
      camera.top = viewHeight / 2; camera.bottom = -viewHeight / 2;
      camera.left = -viewHeight * aspect / 2; camera.right = viewHeight * aspect / 2;
      controls.minDistance = 0; controls.maxDistance = Infinity;
    }
    // Interactive panning stays within one body height. Capture bounds pan in
    // viewport units, which can exceed that world-space radius on a wide image.
    controls.maxTargetRadius = limitPanToActor && !previewCamera ? (actor?.bodyHeight ?? 1) : Infinity;
    camera.updateProjectionMatrix();
  }
  const actorSphere = new THREE.Sphere();
  function syncClipping() {
    if (!actor || disposed) return;
    // Keep the ordinary depth budget, but include the whole actor after a long
    // perspective dolly. The extra body height leaves room for animated poses.
    const height = actor.bodyHeight;
    const far = Math.max(height * 15, camera.position.distanceTo(actorSphere.center) + actorSphere.radius + height);
    if (camera.far !== far) { camera.far = far; camera.updateProjectionMatrix(); }
  }
  function updateControls(dt) { controls.update(dt); syncPreviewPan(); syncClipping(); }
  function settle() {
    const damping = controls.enableDamping; controls.enableDamping = false; updateControls(); controls.enableDamping = damping;
  }
  function applySnapshot(snapshot) {
    if (camera.isPerspectiveCamera !== (snapshot.projection === 'perspective')) bindControls(snapshot.projection);
    else settle();
    view = snapshot.view; frame();
    const target = new THREE.Vector3(...snapshot.target), offset = new THREE.Vector3(...snapshot.position).sub(target);
    const cursor = new THREE.Vector3(...(snapshot.cursor ?? snapshot.target));
    const previousOffset = new THREE.Vector3().fromArray(snapshot.framingOffset ?? [0, 0, 0]);
    if (!framingOffset.equals(previousOffset)) {
      // Preserve the user's pan in viewport units as the preset edges move.
      target.sub(cursor).multiplyScalar(viewHeight / snapshot.viewHeight);
      cursor.add(framingOffset).sub(previousOffset);
      target.add(cursor);
    }
    if (offset.lengthSq() === 0) offset.set(0, 0, 1);
    const amount = THREE.MathUtils.clamp(snapshot.zoom, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM);
    offset.setLength(cameraDistance / (camera.isPerspectiveCamera ? amount : 1));
    camera.position.copy(target).add(offset); camera.zoom = camera.isPerspectiveCamera ? 1 : amount;
    controls.target.copy(target); controls.cursor.copy(cursor);
    camera.lookAt(target); previousRotation.copy(camera.quaternion); camera.updateProjectionMatrix(); updateControls();
  }
  function reset(useDefaults = false) {
    if (!actor || disposed) return false;
    if (useDefaults) { view = defaults.view; if (camera.isPerspectiveCamera !== (defaults.projection === 'perspective')) bindControls(defaults.projection); }
    settle(); frame();
    const target = presetTarget().add(framingOffset);
    const amount = useDefaults ? defaults.zoom : 1;
    camera.position.copy(target).add(new THREE.Vector3(0, 0, cameraDistance / (camera.isPerspectiveCamera ? amount : 1)));
    camera.zoom = camera.isPerspectiveCamera ? 1 : amount;
    controls.target.copy(target); controls.cursor.copy(target); camera.lookAt(target); camera.updateProjectionMatrix(); updateControls(); return true;
  }
  function snapshot() {
    if (!actor) return null;
    return { view, projection: camera.isPerspectiveCamera ? 'perspective' : 'orthographic',
      position: camera.position.toArray(), target: controls.target.toArray(), cursor: controls.cursor.toArray(), zoom: zoom(), viewHeight,
      framingOffset: framingOffset.toArray() };
  }
  function visibleSize() {
    const height = camera.isPerspectiveCamera ? perspectiveVisibleHeight(camera.position.distanceTo(controls.target), camera.fov) : (camera.top - camera.bottom) / camera.zoom;
    const width = camera.isPerspectiveCamera ? height * camera.aspect : (camera.right - camera.left) / camera.zoom;
    return { width, height };
  }
  function debug() {
    // Measure the actual target displacement in the current camera basis.
    // This also reflects wheel zoom, orbit and radius-clamped interactive pans.
    let panX = 0, panY = 0;
    if (actor && !controls.target.equals(controls.cursor)) {
      const size = visibleSize();
      localPan.subVectors(controls.target, controls.cursor).applyQuaternion(inverseRotation.copy(camera.quaternion).invert());
      panX = localPan.x / size.width; panY = localPan.y / size.height;
    }
    const azimuth = controls.getAzimuthalAngle();
    return { view, camera: { projection: camera.isPerspectiveCamera ? 'perspective' : 'orthographic', front: '+Z',
      target: controls.target.toArray(), position: camera.position.toArray(), cursor: controls.cursor.toArray(), panX, panY,
      viewHeight, zoom: actor ? zoom() : defaults.zoom, near: camera.near, far: camera.far, fov: camera.isPerspectiveCamera ? camera.fov : null,
      cameraDistance, distance: camera.position.distanceTo(controls.target), zoomMode: camera.isPerspectiveCamera ? 'distance' : 'camera.zoom',
      minDistance: Number.isFinite(controls.minDistance) ? controls.minDistance : 0, maxDistance: Number.isFinite(controls.maxDistance) ? controls.maxDistance : null,
      minZoom: MIN_CAMERA_ZOOM, maxZoom: MAX_CAMERA_ZOOM,
      azimuth: previewCamera ? Math.atan2(Math.sin(azimuth), Math.cos(azimuth)) : azimuth, elevation: Math.PI / 2 - controls.getPolarAngle() } };
  }
  return {
    get camera() { return camera; }, get controls() { return controls; }, get view() { return view; },
    activate(value, saved = null) { actor = value; actor.bounds.getBoundingSphere(actorSphere); controls.enabled = true; if (saved) applySnapshot(saved); else reset(true); },
    deactivate() { if (!actor) return null; settle(); const saved = { snapshot: snapshot(), debug: debug() }; actor = null; controls.enabled = false; return saved; },
    snapshot, debug,
    refreshFraming() {
      if (actor && !disposed && (headroom !== (actor.framingHeadroom ?? 0) || waist !== waistFrame(actor, view))) applySnapshot(snapshot());
    },
    resize(w, h) {
      const saved = actor ? snapshot() : null; width = Math.max(1, w); height = Math.max(1, h);
      if (saved) applySnapshot(saved); else frame();
    },
    update(dt) { if (!disposed && actor) updateControls(dt); },
    setEnabled(value) { controls.enabled = Boolean(value && actor && !disposed); },
    setView(value) { if (!actor || disposed || !CHARACTER_VIEWS.includes(value)) return false; view = value; return reset(); },
    resetView() { return reset(); },
    setProjection(value) {
      if (!actor || disposed || !isProjection(value)) return false;
      if (value === (camera.isPerspectiveCamera ? 'perspective' : 'orthographic')) return true;
      // Switching projection installs fresh controls. Snapshot the displayed
      // camera before discarding the outgoing controls' remaining drag inertia.
      const saved = snapshot(); saved.projection = value; applySnapshot(saved); return true;
    },
    setZoom(value) {
      if (!actor || disposed || !Number.isFinite(value)) return false;
      settle(); const amount = THREE.MathUtils.clamp(value, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM);
      if (camera.isPerspectiveCamera) camera.position.sub(controls.target).setLength(cameraDistance / amount).add(controls.target); else camera.zoom = amount;
      camera.updateProjectionMatrix(); updateControls(); return true;
    },
    rotateView(azimuth, elevation = 0) {
      if (!actor || disposed || !Number.isFinite(azimuth) || !Number.isFinite(elevation)) return false;
      settle(); const damping = controls.enableDamping; controls.enableDamping = false;
      controls.rotateLeft(-azimuth); controls.rotateUp(elevation); updateControls(); controls.enableDamping = damping; return true;
    },
    panView(x, y) {
      if (!actor || disposed || !Number.isFinite(x) || !Number.isFinite(y)) return false;
      settle(); camera.updateMatrixWorld();
      const size = visibleSize();
      const offset = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(THREE.MathUtils.clamp(x, -1, 1) * size.width)
        .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), THREE.MathUtils.clamp(y, -1, 1) * size.height);
      const target = controls.target.clone().add(offset).sub(controls.cursor).clampLength(controls.minTargetRadius, controls.maxTargetRadius).add(controls.cursor);
      offset.copy(target).sub(controls.target); controls.target.copy(target); camera.position.add(offset); updateControls(); return true;
    },
    setOrbitView(azimuth, elevation = 0) {
      if (!actor || disposed || !Number.isFinite(azimuth) || !Number.isFinite(elevation)
        || Math.abs(azimuth) > Math.PI || Math.abs(elevation) > .65) return false;
      reset(); const target = controls.target.clone();
      camera.position.copy(target).add(new THREE.Vector3().setFromSphericalCoords(cameraDistance, Math.PI / 2 - elevation, azimuth));
      camera.lookAt(target); updateControls(); return true;
    },
    dispose() { if (disposed) return; disposed = true; actor = null; controls.removeEventListener('change', handleChange); controls.dispose(); },
  };
}
