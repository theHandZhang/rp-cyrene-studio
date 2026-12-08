// createAvatarViewer is the legacy standalone viewer used by specialized QA.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ExpressionController } from '../animation/expression-controller.js';
import { installAvatarMaterials } from '../rendering/avatar-materials.js';
import { createBodyAnimator } from '../animation/body-animation.js';
import { createEarTwitch } from '../animation/ear-twitch.js';
import { ActionFaceController } from '../animation/action-face-controller.js';
import { BlushController } from '../animation/blush-controller.js';
import { parsePerformanceEvent, validatePerformanceRequest } from '../animation/performance-event.js';
import { createAvatarRenderPipeline } from '../rendering/avatar-render-pipeline.js';
import { renderPixelRatio } from '../rendering/render-policy.js';
import { loadHairOutlineSource, sha256Bytes } from '../resources/hair-outline-source.js';
import { bindAnimationLibrary } from '../animation/animation-library.js';
import { createCompanionController } from '../characters/companion-controller.js';
import { PERSPECTIVE_FOV, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM, isProjection, avatarViewHeight, perspectiveDistance, perspectiveVisibleHeight, distanceZoom } from './camera-math.js';
import { prepareAnimation } from '../animation/prepare-animation.js';

export { prepareAnimation };

/**
 * Standalone real-time GLTF viewer. The renderer owns its RAF and GL resources.
 * No video/image substitution, network AI, or body restart on a facial change.
 */
export async function createAvatarViewer({ canvas, manifestUrl, hairOutlineUrl = null, onProgress = () => {}, onStatus = () => {} }) {
  if (!canvas?.getContext) throw new TypeError('createAvatarViewer requires a canvas element.');
  const progress = (value) => onProgress(value);
  const manifestAddress = new URL(manifestUrl, document.baseURI);
  const baseUrl = new URL('./', manifestAddress);
  progress({ stage: 'manifest', message: 'Loading the original-source avatar bundle…' });
  const response = await fetch(manifestAddress.href);
  if (!response.ok) throw new Error(`Avatar manifest failed (${response.status}): ${manifestAddress.pathname}`);
  const manifest = await response.json();
  if (![1, 2, 3, 4].includes(manifest.schemaVersion) || !manifest.model || (manifest.schemaVersion === 4 && !manifest.animationLibrary)) throw new Error('Unsupported or incomplete avatar manifest.');
  progress({ stage: 'model', message: 'Loading the original skinned GLTF and animation clips…' });
  const loader = new GLTFLoader();
  let gltf, actualModelSha256 = null, libraryDiagnostics = {};
  if (hairOutlineUrl || manifest.animationLibrary) {
    const modelAddress = new URL(manifest.model, baseUrl);
    const modelResponse = await fetch(modelAddress.href);
    if (!modelResponse.ok) throw new Error(`Avatar model failed (${modelResponse.status})`);
    const bytes = await modelResponse.arrayBuffer();
    progress({ stage: 'model', loaded: bytes.byteLength, total: bytes.byteLength, message: 'Verifying original model identity for native hair directions…' });
    try { actualModelSha256 = await sha256Bytes(bytes); } catch { /* Missing crypto disables only the optional native-direction pass. */ }
    gltf = await loader.parseAsync(bytes, new URL('./', modelAddress).href);
  } else {
    gltf = await loader.loadAsync(new URL(manifest.model, baseUrl).href, (event) => {
      progress({ stage: 'model', loaded: event.loaded, total: event.total || undefined, message: 'Loading original skinned geometry…' });
    });
  }
  const root = gltf.scene;
  root.name ||= 'CyreneOriginalRig';
  // Original GLTF resources remain owned until disposal, even after material replacement.
  const originalMaterials = new Set(), geometries = new Set(), originalTextures = new Set(), skeletons = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.skeleton) skeletons.add(object.skeleton);
    if (!object.material) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      originalMaterials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) originalTextures.add(value);
    }
    // Animated skin bounds vary; prevent stale export bounding spheres culling faces.
    if (object.isSkinnedMesh) object.frustumCulled = false;
  });

  let renderer, controls, materials, renderPipeline, bodyAnimator, animation, controller, postureFace, companions, earTwitch;
  let avatarFeet = null;
  const blushController = new BlushController();
  let supportedExpressions = [];
  let raf = 0, disposed = false, ready = false, contextLost = false;
  let resizeObserver;
  let view = 'portrait', quality = 'high';
  let fpsBudget = 60, pixelRatio = 1, frameCount = 0, fps = 0;
  let lastTick = null, accumulator = 0, lastStatusTime = -Infinity;
  let fpsStart = null, fpsFrames = 0, cameraActiveUntil = 0;
  let width = 1, height = 1;
  let runtimeError = null;
  let bounds, bodyHeight = 1, viewHeight = 1, cameraDistance = 3;
  const scene = new THREE.Scene();
  let camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 30);
  const shaderErrors = [];
  let handledShaderErrors = 0;
  const cleanup = [];
  const cameraTarget = new THREE.Vector3();

  function getDebugState() {
    const baseState = controller?.getState() ?? {};
    const postureState = bodyAnimator?.getState() ?? {};
    const faceState = postureFace ? postureFace.compose(baseState, postureState) : { ...baseState, canWink: true };
    const state = blushController.compose(faceState);
    return {
      ready: ready && !disposed && !contextLost, mode: 'webgl', ...state, ...postureState,
      earTwitch: earTwitch?.getState() ?? null,
      bodyMotionSample: bodyAnimator?.getBodyMotionSample() ?? {},
      bodyLandmarks: bodyAnimator?.getLandmarks() ?? {},
      faceMotionSample: animation?.getFaceMotionSample() ?? {},
      faceReferenceErrors: animation?.getFaceReferenceErrors() ?? {},
      faceTargetErrors: animation?.getFaceTargetErrors() ?? {},
      postureFacePolicy: manifest.postureFace ?? null,
      blinkDuration: controller?.blinkDuration ?? 0,
      blinkSchedulePolicy: 'Demo-authored randomized 2.8–5.4s intervals; native manifest lid profile and sample duration; endpoints return open; suspended during Wink/pause/hidden tabs',
      fps: Math.round(fps * 10) / 10, frameCount,
      drawCalls: renderer?.info.render.calls ?? 0,
      triangles: renderer?.info.render.triangles ?? 0,
      gpuMemory: { geometries: renderer?.info.memory.geometries ?? 0, textures: renderer?.info.memory.textures ?? 0,
        programs: renderer?.info.programs?.length ?? 0 },
      view, quality, pixelRatio, fpsBudget,
      viewport: { width, height, drawingWidth: canvas.width, drawingHeight: canvas.height },
      camera: { projection: camera.isPerspectiveCamera ? 'perspective' : 'orthographic', front: '+Z', target: (controls?.target ?? cameraTarget).toArray(), position: camera.position.toArray(),
        viewHeight, zoom: cameraZoom(), near: camera.near, far: camera.far,
        fov: camera.isPerspectiveCamera ? camera.fov : null, cameraDistance,
        distance: camera.position.distanceTo(controls?.target ?? cameraTarget),
        zoomMode: camera.isPerspectiveCamera ? 'distance' : 'camera.zoom',
        minDistance: Number.isFinite(controls?.minDistance) ? controls.minDistance : 0,
        maxDistance: Number.isFinite(controls?.maxDistance) ? controls.maxDistance : null,
        minZoom: controls?.minZoom ?? MIN_CAMERA_ZOOM, maxZoom: controls?.maxZoom ?? MAX_CAMERA_ZOOM,
        azimuth: controls?.getAzimuthalAngle() ?? 0, elevation: Math.PI / 2 - (controls?.getPolarAngle() ?? Math.PI / 2) },
      avatarFeetAnchor: avatarFeet ? [...avatarFeet] : null,
      companions: companions?.getState() ?? {},
      modelBounds: bounds ? { min: bounds.min.toArray(), max: bounds.max.toArray() } : null,
      skinnedMeshCount: skeletons.size ? (() => { let count = 0; root.traverse((item) => { if (item.isSkinnedMesh && !item.userData.avatarAuxiliary) count++; }); return count; })() : 0,
      threeRevision: THREE.REVISION,
      contextLost, disposed, error: runtimeError,
      shaderErrors: [...shaderErrors],
      ...animation?.diagnostics,
      ...bodyAnimator?.diagnostics,
      ...libraryDiagnostics,
      supportedExpressions: [...supportedExpressions],
      ...materials?.getDebugState(),
      ...renderPipeline?.getDebugState(),
      sourceNotes: manifest.provenance ?? {},
      fallbacks: manifest.fallbacks ?? {},
    };
  }
  function notify() { onStatus(getDebugState()); }

  function cameraZoom() {
    return camera.isPerspectiveCamera
      ? distanceZoom(cameraDistance, camera.position.distanceTo(controls?.target ?? cameraTarget)) : camera.zoom;
  }
  function viewBounds() {
    if (view === 'group') {
      const frame = bounds.clone();
      frame.expandByPoint(new THREE.Vector3(avatarFeet[0] - bodyHeight * .85, bounds.min.y, avatarFeet[2]));
      frame.expandByPoint(new THREE.Vector3(avatarFeet[0] + bodyHeight * .85, bounds.max.y, avatarFeet[2]));
      return frame;
    }
    if (view === 'mini-cyrene' || view === 'mem') {
      const box = companions?.getState()[view]?.bounds;
      if (box) return new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max));
    }
    return bounds;
  }
  function updateCameraFraming() {
    const aspect = width / height;
    const span = viewBounds().getSize(new THREE.Vector3());
    // Only explicit group/focus presets include companions in the frame.
    viewHeight = avatarViewHeight(span.x, span.y, aspect, view === 'portrait' ? 'portrait' : 'full');
    cameraDistance = camera.isPerspectiveCamera ? perspectiveDistance(viewHeight, camera.fov) : bodyHeight * 3;
    if (camera.isPerspectiveCamera) {
      camera.aspect = aspect;
      controls.minDistance = cameraDistance / MAX_CAMERA_ZOOM;
      controls.maxDistance = cameraDistance / MIN_CAMERA_ZOOM;
    } else {
      camera.top = viewHeight / 2;
      camera.bottom = -viewHeight / 2;
      camera.left = -viewHeight * aspect / 2;
      camera.right = viewHeight * aspect / 2;
      controls.minDistance = 0;
      controls.maxDistance = Infinity;
    }
    camera.updateProjectionMatrix();
  }
  function sizeCamera() {
    const zoom = cameraZoom();
    updateCameraFraming();
    if (camera.isPerspectiveCamera) {
      // Resize preserves the selected magnification, panned target and direction.
      camera.position.sub(controls.target).setLength(cameraDistance / zoom).add(controls.target);
      controls.update();
    }
  }
  function cameraChanged() { cameraActiveUntil = performance.now() + 250; }
  function createCameraControls(target = cameraTarget, cursor = cameraTarget) {
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.minZoom = MIN_CAMERA_ZOOM;
    controls.maxZoom = MAX_CAMERA_ZOOM;
    controls.rotateSpeed = 0.55;
    controls.minPolarAngle = Math.PI * 0.23;
    controls.maxPolarAngle = Math.PI * 0.72;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.cursorStyle = 'grab';
    controls.target.copy(target);
    controls.cursor.copy(cursor);
    controls.maxTargetRadius = bodyHeight;
    controls.addEventListener('change', cameraChanged);
  }
  function setProjection(value) {
    if (disposed || !ready || contextLost || !isProjection(value)) return false;
    if (value === (camera.isPerspectiveCamera ? 'perspective' : 'orthographic')) return true;
    const zoom = cameraZoom(), target = controls.target.clone(), cursor = controls.cursor.clone();
    const offset = camera.position.clone().sub(target);
    // Rebinding a live controller carries private damping/pointer deltas across.
    // Recreate it instead: the current visible pose is preserved, pending motion discarded.
    controls.removeEventListener('change', cameraChanged);
    controls.dispose();
    camera = value === 'perspective'
      ? new THREE.PerspectiveCamera(PERSPECTIVE_FOV, width / height, camera.near, camera.far)
      : new THREE.OrthographicCamera(-1, 1, 1, -1, camera.near, camera.far);
    camera.position.copy(target).add(offset);
    createCameraControls(target, cursor);
    updateCameraFraming();
    camera.zoom = camera.isPerspectiveCamera ? 1 : zoom;
    camera.position.copy(target).add(offset.setLength(cameraDistance / (camera.isPerspectiveCamera ? zoom : 1)));
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    controls.update();
    renderFrame(0); notify(); return true;
  }
  function settleCameraMotion() {
    // Consume residual rotation/pan deltas before assigning an exact view.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
  }
  function resetCamera() {
    if (!bounds) return;
    settleCameraMotion();
    viewBounds().getCenter(cameraTarget);
    if (view === 'portrait') cameraTarget.y = bounds.max.y - bodyHeight * 0.22;
    updateCameraFraming();
    camera.position.copy(cameraTarget).add(new THREE.Vector3(0, 0, cameraDistance));
    camera.near = Math.max(0.001, bodyHeight * 0.005);
    camera.far = bodyHeight * 15;
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    camera.lookAt(cameraTarget);
    controls.target.copy(cameraTarget);
    controls.cursor.copy(cameraTarget);
    controls.maxTargetRadius = bodyHeight;
    controls.update();
  }
  function setZoom(value) {
    if (disposed || !ready || contextLost || !Number.isFinite(value)) return false;
    const zoom = THREE.MathUtils.clamp(value, controls.minZoom, controls.maxZoom);
    if (camera.isPerspectiveCamera) {
      camera.position.sub(controls.target).setLength(cameraDistance / zoom).add(controls.target);
    } else camera.zoom = zoom;
    camera.updateProjectionMatrix();
    renderFrame(0); notify(); return true;
  }
  function rotateView(deltaAzimuth, deltaElevation = 0) {
    if (disposed || !ready || contextLost || !Number.isFinite(deltaAzimuth) || !Number.isFinite(deltaElevation)) return false;
    // Button/keyboard steps preserve the current zoom and panned target. Unlike
    // setOrbitView, this is relative navigation, not a reset to a test fixture.
    settleCameraMotion();
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.rotateLeft(-deltaAzimuth);
    controls.rotateUp(deltaElevation);
    controls.enableDamping = damping;
    renderFrame(0); notify(); return true;
  }
  function panView(deltaX, deltaY) {
    if (disposed || !ready || contextLost || !Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return false;
    settleCameraMotion();
    camera.updateMatrixWorld();
    // Fractions of the visible frame: right/up move the CAMERA, not the avatar.
    // Clamp before scaling so even extreme finite inputs cannot overflow.
    const visibleHeight = camera.isPerspectiveCamera
      ? perspectiveVisibleHeight(camera.position.distanceTo(controls.target), camera.fov) : (camera.top - camera.bottom) / camera.zoom;
    const visibleWidth = camera.isPerspectiveCamera ? visibleHeight * camera.aspect : (camera.right - camera.left) / camera.zoom;
    const dx = THREE.MathUtils.clamp(deltaX, -1, 1) * visibleWidth;
    const dy = THREE.MathUtils.clamp(deltaY, -1, 1) * visibleHeight;
    const offset = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(dx)
      .addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), dy);
    const target = controls.target.clone().add(offset).sub(controls.cursor)
      .clampLength(controls.minTargetRadius, controls.maxTargetRadius).add(controls.cursor);
    // Apply the bounded displacement equally to camera and target: no orbit/zoom change.
    offset.copy(target).sub(controls.target);
    controls.target.copy(target);
    camera.position.add(offset);
    renderFrame(0); notify(); return true;
  }
  function resize() {
    if (disposed || !renderer || !bounds) return;
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width || canvas.clientWidth || 640));
    height = Math.max(1, Math.round(rect.height || canvas.clientHeight || 800));
    pixelRatio = renderPixelRatio(quality, window.devicePixelRatio || 1);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    materials?.setViewport(canvas.width, canvas.height, pixelRatio);
    companions?.setViewport(canvas.width, canvas.height, pixelRatio);
    renderPipeline?.resize(canvas.width, canvas.height, pixelRatio, quality);
    sizeCamera();
  }
  function resetTiming() {
    lastTick = null; accumulator = 0; fpsStart = null; fpsFrames = 0;
  }
  function onVisibility() {
    controller?.setSuspended(document.hidden || contextLost);
    resetTiming();
    if (document.hidden) fps = 0;
    notify();
  }
  function renderFrame(dt) {
    const running = !controller.paused && !controller.suspended;
    earTwitch.restore();
    const bodyState = bodyAnimator.update(running ? dt : 0);
    companions?.update(running ? dt : 0);
    const previousFace = postureFace?.compose(controller.getState(), bodyState);
    controller.setBlinkSleepyWeight(previousFace?.actionFaceConstrained || previousFace?.actionFaceOverrideActive
      ? previousFace.actionFaceBaseWeights.sleepy ?? 0 : null);
    const baseState = controller.update(dt);
    postureFace?.update(running ? dt : 0, baseState, bodyState);
    blushController.update(running ? dt : 0);
    const state = blushController.compose(postureFace ? postureFace.compose(baseState, bodyState) : baseState);
    animation.applyFace(state);
    materials.setLipInkWeight(state.poseWeights.sulky, animation.sulkyLipInkDeltaY);
    earTwitch.update(running ? dt : 0);
    materials.setBlushWeights(state.faceBlushWeight, state.earBlushWeight);
    controls.update(dt);
    scene.updateMatrixWorld(true);
    materials.updateCamera(camera);
    companions?.updateCamera(camera);
    renderPipeline.render(scene, camera);
    if (shaderErrors.length > handledShaderErrors) {
      const faults = shaderErrors.slice(handledShaderErrors);
      handledShaderErrors = shaderErrors.length;
      for (const fault of faults) {
        if (fault.owner === 'mini-cyrene' || fault.owner === 'mem') companions.useFallback(fault.owner, fault.message);
        else materials.useFallback(fault.message ?? 'Custom shader did not compile');
      }
      renderPipeline.render(scene, camera);
      if (shaderErrors.length > handledShaderErrors) throw new Error('Both custom and original-base-color fallback WebGL programs failed.');
    }
    frameCount += 1;
  }
  function tick(now) {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    if (document.hidden || contextLost) { resetTiming(); return; }
    if (lastTick === null) { lastTick = now; return; }
    // A suspended/background tab or debugger gap never fast-forwards animations.
    const dt = Math.min(Math.max((now - lastTick) / 1000, 0), 0.1);
    lastTick = now;
    accumulator += dt;
    const budget = controller.paused && now > cameraActiveUntil ? Math.min(fpsBudget, 15) : fpsBudget;
    if (accumulator + 0.0007 < 1 / budget) return;
    const step = Math.min(accumulator, 0.1);
    accumulator = 0;
    try {
      renderFrame(step);
      if (fpsStart === null) fpsStart = now;
      fpsFrames += 1;
      if (now - fpsStart >= 700) { fps = fpsFrames * 1000 / (now - fpsStart); fpsStart = now; fpsFrames = 0; }
      if (now - lastStatusTime >= 250) { lastStatusTime = now; notify(); }
    } catch (error) {
      runtimeError = String(error.message ?? error);
      ready = false;
      cancelAnimationFrame(raf);
      raf = 0;
      console.error('[Cyrene viewer] Rendering stopped:', error);
      notify();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true; ready = false;
    if (raf) cancelAnimationFrame(raf);
    for (const remove of cleanup) remove();
    resizeObserver?.disconnect();
    controls?.dispose();
    companions?.dispose();
    earTwitch?.dispose();
    renderPipeline?.dispose();
    materials?.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of originalMaterials) material.dispose();
    for (const texture of originalTextures) texture.dispose();
    for (const skeleton of skeletons) skeleton.dispose();
    renderer?.dispose();
    scene.clear();
  }

  try {
    let clips = gltf.animations;
    if (manifest.animationLibrary) {
      const definition = manifest.animationLibrary;
      if (!actualModelSha256 || definition.baseModelSha256 !== actualModelSha256) throw new Error('Animation library base model identity mismatch.');
      if (typeof definition.file !== 'string' || !/^[a-f0-9]{64}$/.test(definition.sha256 ?? '')) throw new Error('Invalid animation library identity.');
      progress({ stage: 'animations', message: 'Loading source-verified conversation faces and body animations…' });
      const address = new URL(definition.file, baseUrl);
      const fetched = await fetch(address);
      if (!fetched.ok) throw new Error(`Animation library failed (${fetched.status})`);
      const bytes = await fetched.arrayBuffer();
      if (await sha256Bytes(bytes) !== definition.sha256) throw new Error('Animation library SHA256 mismatch.');
      const library = await loader.parseAsync(bytes, new URL('./', address).href);
      const bound = bindAnimationLibrary(root, clips, library, definition.clipNames);
      clips = bound.clips;
      libraryDiagnostics = { ...bound.diagnostics, animationLibrarySha256: definition.sha256, originalModelSha256: actualModelSha256 };
    }
    animation = prepareAnimation(root, clips, manifest);
    supportedExpressions = animation.supportedExpressions;
    const nativeBlinkTimes = manifest.blink?.nativeSampleTimes;
    const nativeBlinkDuration = Array.isArray(nativeBlinkTimes) && nativeBlinkTimes.length > 1
      ? nativeBlinkTimes.at(-1) - nativeBlinkTimes[0] : undefined;
    controller = new ExpressionController({ blinkProfile: manifest.blinkProfile,
      blinkDuration: manifest.blinkDuration ?? manifest.blink?.duration ?? nativeBlinkDuration });
    if (!(manifest.eyeBoneNames?.length)) controller.setAutoBlink(false);
    controller.setSuspended(document.hidden);
    bodyAnimator = createBodyAnimator(root, clips, manifest);
    earTwitch = createEarTwitch({ root, modelSha256: actualModelSha256, faceBoneNames: manifest.faceBoneNames });
    postureFace = new ActionFaceController({ supportedExpressions, supportedPostures: bodyAnimator.supportedPostures, prayer: manifest.postureFace ?? null });
    animation.applyFace(controller.getState());
    scene.add(root);
    scene.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(root, true);
    if (bounds.isEmpty() || !Number.isFinite(bounds.max.y - bounds.min.y)) throw new Error('Exported avatar has invalid geometry bounds.');
    bodyHeight = Math.max(0.01, bounds.max.y - bounds.min.y);
    const rootOrigin = root.getWorldPosition(new THREE.Vector3());
    // Use the avatar root X/Z, not cloak/hair bounds center. Y is the initial
    // lowest vertex; a manifest may explicitly calibrate the foot-plane anchor.
    avatarFeet = [rootOrigin.x, bounds.min.y, rootOrigin.z];
    companions = createCompanionController({ scene, avatarFeet, bodyHeight, baseUrl: document.baseURI,
      onChange: () => { if (!disposed) notify(); } });
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, stencil: true,
      premultipliedAlpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.debug.checkShaderErrors = true;
    const companionGL = renderer.getContext();
    companions.setCapabilities({ hasStencil: companionGL.getParameter(companionGL.STENCIL_BITS) > 0, maxAnisotropy: renderer.capabilities.getMaxAnisotropy() });
    renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      const shaderSource = `${gl.getShaderSource(vertex) ?? ''}\n${gl.getShaderSource(fragment) ?? ''}`;
      const companionMatch = /#define\s+COMPANION_RENDER_ID\s+([12])\b/.exec(shaderSource);
      const details = { message: gl.getProgramInfoLog(program) || 'WebGL shader program failed',
        owner: companionMatch ? companionMatch[1] === '1' ? 'mini-cyrene' : 'mem' : 'avatar',
        vertex: (gl.getShaderInfoLog(vertex) || '').slice(0, 4000), fragment: (gl.getShaderInfoLog(fragment) || '').slice(0, 4000) };
      shaderErrors.push(details);
      console.error('[Cyrene viewer] Custom shader compile failure; activating original-base-color fallback.', details);
    };
    createCameraControls();
    cleanup.push(() => controls.removeEventListener('change', cameraChanged));
    resetCamera();
    const hairOutlineSource = await loadHairOutlineSource({ root, sidecarUrl: hairOutlineUrl, modelSha256: actualModelSha256,
      parserAssociations: gltf.parser.associations, modelJson: gltf.parser.json });
    materials = await installAvatarMaterials({ root, manifest, baseUrl, renderer, hairOutlineSource, onProgress: progress,
      modelIdentity: { modelSha256: actualModelSha256, parserAssociations: gltf.parser.associations, modelJson: gltf.parser.json } });
    if (!materials.sulkyLipInkAvailable) supportedExpressions = supportedExpressions.filter(id => id !== 'sulky');
    renderPipeline = createAvatarRenderPipeline(renderer, materials, companions);
    resize();
    progress({ stage: 'compile', message: 'Compiling real-time skinned toon shaders…' });
    try {
      if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
    } catch (error) {
      const details = { message: `Custom shader compilation rejected: ${error.message ?? error}`, vertex: '', fragment: '' };
      shaderErrors.push(details);
      handledShaderErrors = shaderErrors.length;
      materials.useFallback(details.message);
      console.error('[Cyrene viewer] Custom shader compilation rejected; using original-base-color fallback.', error);
      if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
    }
    renderFrame(0);
    ready = true;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas);
    }
    window.addEventListener('resize', resize);
    cleanup.push(() => window.removeEventListener('resize', resize));
    document.addEventListener('visibilitychange', onVisibility);
    cleanup.push(() => document.removeEventListener('visibilitychange', onVisibility));
    const lost = (event) => { event.preventDefault(); contextLost = true; controller.setSuspended(true); resetTiming(); notify(); };
    const restored = () => { contextLost = false; controller.setSuspended(document.hidden); resetTiming(); notify(); };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    cleanup.push(() => { canvas.removeEventListener('webglcontextlost', lost); canvas.removeEventListener('webglcontextrestored', restored); });
    progress({ stage: 'ready', loaded: 1, total: 1, message: 'Original skinned avatar ready — real-time WebGL, approximate town shading.' });
    notify();
    raf = requestAnimationFrame(tick);
  } catch (error) {
    runtimeError = String(error.message ?? error);
    onStatus({ ready: false, mode: 'webgl', error: runtimeError, shaderErrors: [...shaderErrors] });
    dispose();
    throw error;
  }

  return {
    get ready() { return ready && !disposed && !contextLost; },
    setCompanionEnabled(id, enabled) {
      if (disposed || !ready || contextLost) return Promise.resolve(false);
      const pending = companions.setEnabled(id, enabled);
      if (enabled === false && (id === 'mini-cyrene' || id === 'mem') && view === id) { view = 'group'; resetCamera(); notify(); }
      return pending;
    },
    setCompanionExpression(id, expression) {
      return !disposed && ready && !contextLost && companions.setExpression(id, expression);
    },
    setCompanionAction(id, action) {
      return !disposed && ready && !contextLost && companions.setAction(id, action);
    },
    setCompanionRenderFeatures(id, value) {
      if (disposed || !ready || contextLost || !companions.setRenderFeatures(id, value)) return false;
      renderFrame(0); notify(); return true;
    },
    setCompanionAutoBlink(id, enabled) {
      return !disposed && ready && !contextLost && companions.setAutoBlink(id, enabled);
    },
    setExpression(id) {
      if (disposed || !ready || contextLost || !supportedExpressions.includes(id) || !postureFace.canSelectExpression(id, bodyAnimator.getState().posture)) return false;
      const accepted = controller.setExpression(id); if (accepted) notify(); return accepted;
    },
    setPosture(id) { if (disposed || !ready || contextLost) return false; const accepted = bodyAnimator.setPosture(id); if (accepted) notify(); return accepted; },
    setBlush(value) {
      if (disposed || !ready || contextLost || !materials.getDebugState().independentBlushAvailable || !blushController.set(value)) return false;
      notify(); return true;
    },
    getActionExpressionPolicy(id) { return disposed ? false : postureFace.getPolicy(id); },
    setActionExpressionPolicy(id, value) {
      if (disposed || !ready || contextLost || !postureFace.setPolicy(id, value)) return false;
      renderFrame(0); notify(); return true;
    },
    resetActionExpressionPolicy(id) {
      if (disposed || !ready || contextLost || !postureFace.resetPolicy(id)) return false;
      renderFrame(0); notify(); return true;
    },
    applyPerformanceEvent(raw) {
      if (disposed || !ready || contextLost) throw new Error('角色资源尚未就绪或渲染暂不可用。');
      const event = parsePerformanceEvent(raw);
      validatePerformanceRequest(event, { supportedExpressions, supportedPostures: bodyAnimator.supportedPostures, posture: bodyAnimator.getState().posture,
        canSelectExpression: (id, posture) => postureFace.canSelectExpression(id, posture),
        blushAvailable: materials.getDebugState().independentBlushAvailable, earTwitchAvailable: earTwitch.available });
      // Commit only after the complete final pair, loaded assets and both blush
      // channels have passed validation. No intermediate old-posture rejection.
      if (event.posture !== undefined) bodyAnimator.setPosture(event.posture);
      if (event.expression !== undefined) controller.setExpression(event.expression);
      if (event.blush !== undefined) blushController.set(event.blush);
      let winkAccepted = null;
      if (event.gesture === 'wink') winkAccepted = postureFace.isLocked(bodyAnimator.getState()) ? false : controller.triggerWink();
      const earTwitchAccepted = event.gesture === 'ear_twitch' ? earTwitch.trigger() : null;
      notify(); return { event, winkAccepted, earTwitchAccepted };
    },
    triggerWink() {
      if (disposed || !ready || contextLost || postureFace?.isLocked(bodyAnimator.getState())) return false;
      const accepted = controller.triggerWink(); notify(); return accepted;
    },
    triggerEarTwitch() {
      if (disposed || !ready || contextLost) return false;
      const accepted = earTwitch.trigger(); notify(); return accepted;
    },
    setPaused(value) { if (disposed) return; controller.setPaused(value); resetTiming(); notify(); },
    setAutoBlink(value) { if (disposed) return; controller.setAutoBlink(value && Boolean(manifest.eyeBoneNames?.length)); notify(); },
    setIntensity(value) { if (disposed) return; const result = controller.setIntensity(value); notify(); return result; },
    setView(value) {
      if (disposed || !['portrait', 'full', 'group', 'mini-cyrene', 'mem'].includes(value)) return false;
      if ((value === 'mini-cyrene' || value === 'mem') && companions?.getState()[value]?.status !== 'ready') return false;
      view = value; resetCamera(); notify(); return true;
    },
    setQuality(value) {
      if (disposed || !['high', 'economy'].includes(value)) return false;
      quality = value; fpsBudget = value === 'economy' ? 30 : 60;
      materials.setQuality(value); companions?.setQuality(value); resize(); resetTiming(); notify(); return true;
    },
    setRenderFeatures(value) {
      if (disposed || !value || typeof value !== 'object' || Array.isArray(value)) return false;
      const entries = Object.entries(value);
      if (!entries.length || entries.some(([key, enabled]) => !['hairBlend', 'outlines', 'emission', 'hairDetails', 'occlusionOutlines', 'sidewallRepair', 'faceBlush', 'earBlush', 'blushEnhancement', 'referenceLighting', 'screenshotReference', 'frontlitReference'].includes(key) || typeof enabled !== 'boolean')) return false;
      materials.setFeatures(value); renderFrame(0); notify(); return true;
    },
    setLighting(value) {
      if (disposed || !ready || contextLost || !materials.setLighting(value)) return false;
      renderFrame(0); notify(); return true;
    },
    resetLighting() {
      if (disposed || !ready || contextLost || !materials.resetLighting()) return false;
      renderFrame(0); notify(); return true;
    },
    setHairDetailTuning(value) {
      if (disposed || !materials.setHairDetailTuning(value)) return false;
      renderFrame(0); notify(); return true;
    },
    setProjection,
    setZoom,
    rotateView,
    panView,
    setOrbitView(azimuth, elevation = 0) {
      if (disposed || !Number.isFinite(azimuth) || !Number.isFinite(elevation)
        || Math.abs(azimuth) > Math.PI || Math.abs(elevation) > .65) return false;
      resetCamera();
      const offset = new THREE.Vector3().setFromSphericalCoords(cameraDistance, Math.PI / 2 - elevation, azimuth);
      camera.position.copy(cameraTarget).add(offset);
      camera.lookAt(cameraTarget); controls.update(); renderFrame(0); notify(); return true;
    },
    resetView() { if (disposed) return; resetCamera(); notify(); },
    getDebugState,
    getFaceBoneSample: () => disposed ? null : animation.getFaceMotionSample(true),
    getBodyBoneSample: () => disposed ? null : bodyAnimator.getBodyBoneSample(),
    dispose,
  };
}
