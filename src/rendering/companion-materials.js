import * as THREE from 'three';
import { bindBasicBlush } from './companion-cheeks.js';
import { miniBlushBinding } from './mini-face-blush.js';
import { memBlushBinding } from './mem-face-blush.js';
import { sharedSkinnedMesh } from './avatar-render-geometry.js';
import { textureSamplingPolicy } from './render-policy.js';
import { COMPANION_STENCIL, COMPANION_RENDER_DEFAULTS, COMPANION_LIGHTING, companionSurfaceTag, companionStencilState, companionOutlineStyle, validCompanionFeatures } from './companion-render-policy.js';
import { companionVertex, companionFragment, companionOutlineVertex, companionOutlineFragment, bindCompanionIrisShader } from './companion-shaders.js';
import { buildCompanionIris } from './iris-mask.js';
import { COMPANION_RENDER_SOURCES } from '../resources/companion-render-source.js';
import { REFERENCE_LOOK } from './reference-lighting.js';
import { createMiniHairLighting } from './mini-hair-lighting.js';
import { createLightingControls } from './lighting-controls.js';
import { COMPANION_SCREENSHOT_LOOK, companionScreenshotRole, companionScreenshotRoleValue } from './companion-screenshot-look.js';
import { COMPANION_FRONTLIT_LOOK } from './companion-frontlit-look.js';

const readonlyStencil = (reference, comparison, mask = 255) => ({ stencilWrite: true, stencilRef: reference, stencilFunc: comparison, stencilFuncMask: mask,
  stencilWriteMask: 0, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp });
const srgb = array => new THREE.Color().setRGB(...array.slice(0, 3), THREE.SRGBColorSpace);

/** Local-only source-backed companion presentation. No original GLB/PNG edits. */
export function installCompanionMaterials({ id, root, resources, renderSource, hasStencil = false, maxAnisotropy = 4 }) {
  const meshes = []; root.traverse(mesh => { if (mesh.isMesh && !mesh.userData.avatarAuxiliary) meshes.push(mesh); });
  const bindings = new Map((renderSource?.bindings ?? []).map(binding => [binding.mesh, binding]));
  const verified = renderSource?.status === 'ready';
  const pin = COMPANION_RENDER_SOURCES[id];
  let iris = null, irisError = null, blush = null;
  if (verified && pin && renderSource.modelSha256 === pin.modelSha256 && renderSource.sha256 === pin.sha256) {
    if (id === 'mini-cyrene') blush = miniBlushBinding(renderSource.bindings);
    if (id === 'mem') blush = memBlushBinding(renderSource.bindings);
    try { iris = buildCompanionIris(id, renderSource.bindings); }
    catch (error) { irisError = String(error.message); }
  }
  const darkEyesWeight = { value: new THREE.Vector2() };
  const neck = verified && id === 'mini-cyrene' ? renderSource.neckBlend : null;
  const neckFace = neck?.enabled ? bindings.get(neck.faceMesh) : null;
  const faceSource = neckFace && companionScreenshotRole(id, neckFace.record, renderSource) === 'face' ? neckFace.sourceMaterial : null;
  let neckInstalled = false;
  const rows = [], auxiliaries = [], textures = new Set(), surfaceUniforms = [], outlineUniforms = [];
  let disposed = false, fallbackReason = verified ? null : renderSource?.reason ?? '原PMX渲染依据不可用；保留原色。';
  let pass = 'beauty', quality = 'high', pixelRatio = 1, width = 1, height = 1;
  const cheekWeight = { value: 0 };
  const blushUniforms = blush && { uCheekWeight: cheekWeight, [id === 'mem' ? 'uMemBlushMap' : 'uMiniBlushMap']: { value: blush.map } };
  let cheekPatch = null;
  let hasCheeks = false;
  let featureFacing = 0;
  const features = { ...COMPANION_RENDER_DEFAULTS };
  const available = { toon: false, rim: false, outlines: false, innerContours: false, hairBlend: false, emission: false, referenceLighting: false, screenshotReference: false, frontlitReference: false };
  const lighting = createLightingControls({ direction: COMPANION_LIGHTING.lightDirectionWorld, referenceDirection: REFERENCE_LOOK.lightDirectionWorld });
  const referenceLightWorld = lighting.referenceLightWorld;
  const referenceLightView = referenceLightWorld.clone();
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true; resources.collect(white);
  const lightWorld = lighting.lightWorld;
  const lightView = lightWorld.clone();
  const head = (() => { let result = null; root.traverse(node => { if (node.isBone && (node.userData.name ?? node.name) === '頭') result = node; }); return result; })();
  const headPosition = new THREE.Vector3(), headFront = new THREE.Vector3(), towardCamera = new THREE.Vector3();
  root.updateMatrixWorld(true);
  const hairLighting = createMiniHairLighting({ id, head, bindings: verified ? [...bindings.values()] : [] });
  const frontLocal = new THREE.Vector3(0, 0, 1);
  if (head) frontLocal.transformDirection(new THREE.Matrix4().copy(head.matrixWorld).invert());
  const hairPresent = [...bindings.values()].some(b => b.record.role === 'hair');
  const ownMaterial = material => { resources.collect(material); return material; };
  const defines = { COMPANION_RENDER_ID: id === 'mini-cyrene' ? 1 : 2 };
  function common(source) {
    return { map: source.map, alphaMap: source.alphaMap, opacity: source.opacity,
      alphaTest: source.alphaTest || (source.transparent ? .02 : 0), transparent: source.transparent,
      side: source.side, depthTest: true, depthWrite: source.depthWrite, toneMapped: false };
  }
  function uniforms(source) {
    source.map?.updateMatrix();
    return {
      ...hairLighting.uniforms, ...lighting.uniforms,
      uMap: { value: source.map ?? white }, uAlphaMap: { value: source.alphaMap ?? white }, uHasAlphaMap: { value: source.alphaMap ? 1 : 0 },
      uMapTransform: { value: source.map?.matrix.clone() ?? new THREE.Matrix3() },
      uBaseColor: { value: source.color?.clone() ?? new THREE.Color(0xffffff) }, uOpacity: { value: source.opacity },
      uAlphaTest: { value: source.alphaTest || (source.transparent ? .02 : 0) }, uOpaque: { value: source.transparent ? 0 : 1 },
      uReferenceLighting: { value: 0 }, uReferenceLightView: { value: referenceLightView },
      uScreenshotReference: { value: 0 }, uScreenshotRole: { value: 0 }, uFrontlitReference: { value: 0 },
      uReferenceHair: { value: 0 }, uReferenceSkin: { value: 0 },
      uLightView: { value: lightView }, uRimColor: { value: srgb(COMPANION_LIGHTING.rimColorSrgb) },
      uToon: { value: 0 }, uRim: { value: 0 }, uPerspective: { value: 0 },
      uShadowGain: { value: COMPANION_LIGHTING.shadowGain }, uLitGain: { value: COMPANION_LIGHTING.litGain },
      uRampScaleOffset: { value: new THREE.Vector2(COMPANION_LIGHTING.rampCoordinateScale, COMPANION_LIGHTING.rampCoordinateOffset) },
      uBandEdges: { value: new THREE.Vector2(...COMPANION_LIGHTING.bandEdges) }, uHairBias: { value: 0 },
      uIsFace: { value: 0 }, uFaceLight: { value: srgb(COMPANION_LIGHTING.faceLightSrgb).multiplyScalar(COMPANION_LIGHTING.faceGain) },
      uRimEdges: { value: new THREE.Vector2(...COMPANION_LIGHTING.rimEdges) },
      uEmissionPass: { value: 0 }, uEmissionGain: { value: 0 }, uFeatureOpacity: { value: 1 },
    };
  }
  function shader(name, source, values, extra = {}) {
    const { map, alphaMap, ...settings } = common(source);
    return ownMaterial(new THREE.ShaderMaterial({ name, uniforms: values, defines,
      vertexShader: companionVertex, fragmentShader: companionFragment, ...settings, ...extra }));
  }
  function shell(mesh, source, record, style, contour) {
    const inner = contour !== 'outer', hairFace = contour === 'hair-face';
    const cssWidth = hairFace ? style.faceBoundaryWidthCssPixels : inner ? style.innerWidthCssPixels : style.widthCssPixels;
    const values = uniforms(source);
    Object.assign(values, { uResolution: { value: new THREE.Vector2(width, height) }, uWidthPixels: { value: cssWidth * pixelRatio },
      uDepthBias: { value: inner ? .00065 : .00025 }, uInk: { value: srgb(style.inkSrgb) }, uFacingLimit: { value: style.facingLimit } });
    const tag = companionSurfaceTag(id, record.role);
    const material = ownMaterial(new THREE.ShaderMaterial({ name: `Companion ${id} ${record.materialName} / ${contour} normal outline APPROX`, uniforms: values, defines,
      vertexShader: companionOutlineVertex, fragmentShader: companionOutlineFragment, side: THREE.BackSide, transparent: false, depthTest: true,
      depthFunc: THREE.LessEqualDepth, depthWrite: false, toneMapped: false,
      ...(hairFace ? readonlyStencil(COMPANION_STENCIL[id].face, THREE.EqualStencilFunc)
         : inner ? readonlyStencil(tag, THREE.EqualStencilFunc)
         // Reject visible face/eye pixels, not the entire actor. Depth still
         // keeps the jaw line behind foreground hair and other occluders.
         : id === 'mini-cyrene' && record.role === 'face' ? readonlyStencil(tag, THREE.NotEqualStencilFunc)
           : readonlyStencil(COMPANION_STENCIL[id].actor, THREE.NotEqualStencilFunc, 0xc0)) }));
    const outline = sharedSkinnedMesh(mesh, mesh.geometry, material, `COMPANION_${contour.toUpperCase().replace('-', '_')}_${mesh.name}`);
    outline.renderOrder = inner ? 12 : 10;
    outline.userData.companionAuxiliary = true;
    outline.userData.companionContour = contour;
    auxiliaries.push({ mesh: outline, kind: inner ? 'innerContours' : 'outlines', material });
    outlineUniforms.push({ values, cssWidth });
    available.outlines = true;
    if (inner) available.innerContours = true;
  }
  for (const mesh of meshes) {
    const original = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const binding = bindings.get(mesh), record = binding?.record;
    // 颜+ only supplies the atlas. Never draw its coincident triangles, even
    // if a changed opacity caused binding to fail or we switch to fallback.
    if (id === 'mini-cyrene' && mesh.material.name === '颜+') mesh.visible = false;
    const blushFace = mesh === blush?.mesh;
    const tag = verified && record ? companionSurfaceTag(id, record.role) : 0;
    const row = { mesh, array: Array.isArray(mesh.material), original, basic: [], tintedBasic: [], black: [], enhanced: [], emission: [], record };
    for (const source of original) {
      const basic = ownMaterial(new THREE.MeshBasicMaterial({ ...common(source), color: source.color ?? 0xffffff, ...companionStencilState(tag) }));
      const black = ownMaterial(new THREE.MeshBasicMaterial({ ...common(source), color: 0x000000, ...companionStencilState(tag) }));
      row.basic.push(basic); row.black.push(black);
      if (source.map) textures.add(source.map);
      if (source.alphaMap) textures.add(source.alphaMap);
      const eligible = verified && record && !source.transparent && source.opacity > 0 && ['hair', 'body', 'face'].includes(record.role);
      if (eligible) {
        const values = uniforms(source);
        const screenshotRole = companionScreenshotRole(id, record, renderSource);
        values.uScreenshotRole.value = companionScreenshotRoleValue(screenshotRole);
        if (screenshotRole) { available.screenshotReference = true; available.referenceLighting = true; available.frontlitReference = true; }
        values.uIsFace.value = record.role === 'face' ? 1 : 0;
        values.uReferenceHair.value = record.role === 'hair' ? 1 : 0;
        values.uReferenceSkin.value = id === 'mini-cyrene' && record.materialName === '肌' ? 1 : 0;
        if (id === 'mini-cyrene') available.referenceLighting = true;
        values.uHairBias.value = record.role === 'hair' ? COMPANION_LIGHTING.hairRampCoordinateBias : 0;
        const skinBand = neck?.enabled && mesh === neck.mesh && !row.array && source === binding.sourceMaterial && screenshotRole === 'skin'
          && faceSource?.map?.isTexture && !faceSource.transparent && faceSource.opacity > 0 && faceSource.color?.isColor
          && neck.attribute?.isBufferAttribute && neck.attribute.itemSize === 3 && neck.attribute.count === mesh.geometry.attributes.position.count;
        if (skinBand) {
          // Use 颜's real map, UV transform and linear factor, not 肌's independent 衣 atlas.
          mesh.geometry.setAttribute('miniNeckBlend', neck.attribute);
          faceSource.map.updateMatrix();
          values.uMiniNeckFaceMap = { value: faceSource.map };
          values.uMiniNeckFaceTransform = { value: faceSource.map.matrix.clone() };
          values.uMiniNeckFaceColor = { value: faceSource.color.clone() };
          neckInstalled = true;
        }
        if (blushFace) Object.assign(values, blushUniforms);
        const beautyDefines = { ...defines };
        if (skinBand) beautyDefines.MINI_NECK_BLEND = 1;
        if (blushFace) beautyDefines[id === 'mem' ? 'MEM_FACE_BLUSH' : 'MINI_FACE_BLUSH'] = 1;
        const beauty = shader(`Companion ${id} ${source.name} / source-texture soft toon + rim APPROX`, source, values,
          { ...companionStencilState(tag), defines: beautyDefines });
        const emitValues = uniforms(source);
        emitValues.uEmissionPass.value = 1;
        const emission = record.bloomEligible === true ? shader(`Companion ${id} ${source.name} / audited local emission APPROX`, source, emitValues, companionStencilState(tag)) : black;
        row.enhanced.push(beauty); row.emission.push(emission);
        surfaceUniforms.push({ values, emitValues, role: record.role, screenshotRole, bloomEligible: record.bloomEligible === true });
        available.toon = true; if (record.role !== 'face') available.rim = true;
        if (record.bloomEligible === true) available.emission = true;
      } else { row.enhanced.push(basic); row.emission.push(black); }
      if (blushFace) {
        const tinted = ownMaterial(basic.clone());
        bindBasicBlush(tinted, blushUniforms, blush);
        row.tintedBasic.push(tinted);
        hasCheeks = true;
      } else if (mesh === blush?.cheeks) {
        // Mem's opaque pink patches sit in front of the face. Fade them
        // independently so they cannot cover the UV strokes or write depth.
        cheekPatch = ownMaterial(basic.clone());
        cheekPatch.transparent = true;
        cheekPatch.depthWrite = false;
        cheekPatch.stencilWrite = false;
        row.tintedBasic.push(cheekPatch);
        row.enhanced[0] = cheekPatch;
      } else if (iris?.attributes.has(mesh)) {
        mesh.geometry.setAttribute('avatarIrisMask', iris.attributes.get(mesh));
        const eye = ownMaterial(basic.clone());
        bindCompanionIrisShader(eye, id, iris, darkEyesWeight);
        row.tintedBasic.push(eye);
        row.enhanced[row.enhanced.length - 1] = eye;
      } else row.tintedBasic.push(basic);
    }
    mesh.frustumCulled = false;
    mesh.renderOrder = original.some(material => material.transparent) ? 40 : 0;
    if (verified && record && original.length === 1 && !original[0].transparent && original[0].opacity > 0) {
      mesh.geometry.setAttribute('companionEdgeScale', new THREE.Float32BufferAttribute(record.edgeScale, 1));
      const style = companionOutlineStyle(id, record);
      if (hasStencil && style.enabled) {
        shell(mesh, original[0], record, style, 'outer');
        if (style.innerWidthCssPixels > 0) shell(mesh, original[0], record, style, 'inner');
        if (style.faceBoundaryWidthCssPixels > 0) shell(mesh, original[0], record, style, 'hair-face');
      }
      // Whole, independently audited feature primitives only. Mixed hair/feature
      // primitives (Mem) are deliberately not copied or exposed through the body.
      if (hasStencil && hairPresent && record.role === 'feature' && ['brow', 'lash'].includes(record.featureKind)) {
        const values = uniforms(original[0]); values.uFeatureOpacity.value = 0;
        const material = shader(`Companion ${id} / audited ${record.featureKind} through own hair`, original[0], values,
          { side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthTest: false, depthWrite: false,
            ...readonlyStencil(COMPANION_STENCIL[id].hair, THREE.EqualStencilFunc) });
        const overlay = sharedSkinnedMesh(mesh, mesh.geometry, material, `COMPANION_FEATURE_${mesh.name}`);
        overlay.renderOrder = 30; overlay.userData.companionAuxiliary = true;
        auxiliaries.push({ mesh: overlay, kind: 'hairBlend', material });
        available.hairBlend = true;
      }
    }
    rows.push(row);
  }
  for (const key of Object.keys(features)) features[key] = available[key] && features[key];
  const paletteActive = () => !disposed && !fallbackReason && features.toon && features.referenceLighting && features.screenshotReference;
  const frontlitActive = () => paletteActive() && available.frontlitReference && features.frontlitReference;
  const screenshotActive = () => paletteActive() && !frontlitActive();
  const referenceActive = () => !disposed && !fallbackReason && features.toon && features.referenceLighting && (id === 'mini-cyrene' || paletteActive());
  function apply() {
    const active = !fallbackReason;
    lighting.setReference(referenceActive());
    for (const { values, emitValues, role, screenshotRole, bloomEligible } of surfaceUniforms) {
      const screenshot = paletteActive() && Boolean(screenshotRole);
      values.uToon.value = active && features.toon ? 1 : 0;
      values.uReferenceLighting.value = referenceActive() && (id === 'mini-cyrene' || screenshot) ? 1 : 0;
      values.uScreenshotReference.value = screenshot ? 1 : 0;
      values.uFrontlitReference.value = frontlitActive() && Boolean(screenshotRole) ? 1 : 0;
      // Both palettes bypass hair/fur rim; autumn mini hair instead uses a broad
      // head-local diffuse normal. Keep the user switch and original warm path.
      const flat = screenshot && ['hair', 'fur'].includes(screenshotRole);
      values.uRim.value = active && features.rim && role !== 'face' && !flat ? COMPANION_LIGHTING.rimStrength : 0;
      emitValues.uEmissionGain.value = active && features.emission && bloomEligible ? .32 : 0;
    }
    for (const row of rows) {
      const material = pass === 'diffusion' ? row.black : pass === 'emission' ? active && features.emission ? row.emission : row.black
        : !active || (row.mesh === blush?.cheeks && !cheekWeight.value) ? row.basic
        : (features.toon || features.rim) ? row.enhanced : row.tintedBasic;
      row.mesh.material = row.array ? material : material[0];
    }
    for (const auxiliary of auxiliaries) auxiliary.mesh.visible = active && pass === 'beauty' && features[auxiliary.kind]
      && (auxiliary.kind !== 'innerContours' || features.outlines);
  }
  function setQuality(value) {
    quality = value;
    for (const texture of textures) {
      const policy = textureSamplingPolicy('_MainTex', maxAnisotropy, quality);
      texture.generateMipmaps = policy.generateMipmaps; texture.minFilter = policy.minFilter; texture.magFilter = policy.magFilter;
      if (texture.anisotropy !== policy.anisotropy) { texture.anisotropy = policy.anisotropy; texture.needsUpdate = true; }
    }
  }
  const lightingAvailable = () => !disposed && !fallbackReason && available.toon;
  const lightingActive = () => lightingAvailable() && features.toon;
  const getLightingState = () => lighting.getState({ available: lightingAvailable(), active: lightingActive(),
    reason: !lightingAvailable() ? '角色增强材质不可用，光照调节已停用。' : !features.toon ? '当前为原色或仅边缘光模式；开启「柔和明暗」后可调节光照。' : null });
  setQuality(quality); apply();
  return {
    getLightingState,
    get darkEyesAvailable() { return Boolean(iris) && !disposed && !fallbackReason; },
    setDarkEyesWeights(left, right) { darkEyesWeight.value.set(left, right); },
    get faceBlushAvailable() { return hasCheeks && !disposed && !fallbackReason; },
    setFaceBlush(weight) {
      const previous = cheekWeight.value;
      cheekWeight.value = hasCheeks && !fallbackReason ? weight : 0;
      if (cheekPatch && previous !== cheekWeight.value) {
        cheekPatch.opacity = (1 - THREE.MathUtils.smoothstep(cheekWeight.value, 0, .55)) ** 4;
        cheekPatch.visible = cheekPatch.opacity > 0;
        if (!previous || !cheekWeight.value) apply();
      }
    },
    setLighting: patch => lightingActive() && lighting.set(patch),
    resetLighting: () => lightingActive() && lighting.reset(),
    setRenderPass(value) { if (disposed) return; pass = value; apply(); },
    setFeatures(patch) {
      if (disposed || fallbackReason || !validCompanionFeatures(patch) || Object.entries(patch).some(([key, enabled]) => enabled && !available[key])) return false;
      Object.assign(features, patch); apply(); return true;
    },
    setViewport(w, h, ratio = 1) { width = w; height = h; pixelRatio = ratio; for (const { values, cssWidth } of outlineUniforms) { values.uResolution.value.set(w, h); values.uWidthPixels.value = cssWidth * ratio; } },
    setQuality,
    updateCamera(camera) {
      if (disposed) return;
      camera.updateMatrixWorld();
      lightView.copy(lightWorld).transformDirection(camera.matrixWorldInverse);
      referenceLightView.copy(referenceLightWorld).transformDirection(camera.matrixWorldInverse);
      hairLighting.updateCamera(camera);
      for (const { values, emitValues } of surfaceUniforms) { values.uPerspective.value = camera.isPerspectiveCamera ? 1 : 0; emitValues.uPerspective.value = values.uPerspective.value; }
      for (const { values } of outlineUniforms) values.uPerspective.value = camera.isPerspectiveCamera ? 1 : 0;
      if (head) {
        head.getWorldPosition(headPosition); headFront.copy(frontLocal).transformDirection(head.matrixWorld);
        if (camera.isPerspectiveCamera) camera.getWorldPosition(towardCamera).sub(headPosition).normalize(); else camera.getWorldDirection(towardCamera).negate();
        featureFacing = THREE.MathUtils.smoothstep(headFront.dot(towardCamera), .45, .85);
      }
      for (const auxiliary of auxiliaries) if (auxiliary.kind === 'hairBlend') {
        auxiliary.material.uniforms.uPerspective.value = camera.isPerspectiveCamera ? 1 : 0;
        auxiliary.material.uniforms.uFeatureOpacity.value = COMPANION_LIGHTING.featureOpacity * featureFacing;
      }
    },
    useFallback(reason) { if (disposed) return; fallbackReason = String(reason || '伙伴着色器不可用'); cheekWeight.value = 0; apply(); },
    getViewState() { return { status: fallbackReason ? 'original-color' : 'enhanced', reason: fallbackReason, features: { ...features }, available: { ...available } }; },
    getEmissionState() { return { enabled: !disposed && !fallbackReason && available.emission && features.emission }; },
    getState() {
      return { status: fallbackReason ? 'original-color' : 'enhanced', reason: fallbackReason, features: { ...features }, available: { ...available },
        sourceSha256: renderSource?.sha256 ?? null, hasStencil, quality, pixelRatio,
        irisBinding: { verified: Boolean(iris), reason: irisError },
        lighting: COMPANION_LIGHTING.policy, sourceVertexEdgeScale: verified,
        lightingControls: getLightingState(),
        referenceLighting: { ...(frontlitActive() ? COMPANION_FRONTLIT_LOOK : screenshotActive() ? COMPANION_SCREENSHOT_LOOK : REFERENCE_LOOK), supported: available.referenceLighting, enabled: referenceActive() },
        frontlitReference: { ...COMPANION_FRONTLIT_LOOK, supported: available.frontlitReference, enabled: frontlitActive(),
          hairLighting: id === 'mini-cyrene' ? 'head-volume-directional' : null, furLighting: id === 'mem' ? 'texture-only' : null,
          materials: rows.filter(row => row.record).map(row => ({ name: row.record.materialName, role: companionScreenshotRole(id, row.record, renderSource) })).filter(row => row.role) },
        screenshotReference: { ...COMPANION_SCREENSHOT_LOOK, supported: available.screenshotReference, enabled: screenshotActive(),
          hairLighting: id === 'mini-cyrene' ? 'texture-only' : null, furLighting: id === 'mem' ? 'texture-only' : null,
          skinBrightness: id === 'mini-cyrene' ? COMPANION_SCREENSHOT_LOOK.skinBrightness : null,
          materials: rows.filter(row => row.record).map(row => ({ name: row.record.materialName, role: companionScreenshotRole(id, row.record, renderSource) })).filter(row => row.role) },
        hairLighting: { ...hairLighting.getState(), active: !disposed && !fallbackReason && features.toon && features.referenceLighting && !screenshotActive() && hairLighting.getState().enabled },
        ...(id === 'mini-cyrene' ? { neckBlend: { ...(neckInstalled ? neck.diagnostics : { status: 'disabled', reason: neck?.reason ?? 'Missing verified skin/face atlas binding' }),
          enabled: neckInstalled && !disposed && !fallbackReason && features.toon && pass === 'beauty' } } : {}),
        jawOutline: { enabled: id === 'mini-cyrene' && hasStencil && !fallbackReason && features.outlines, policy: 'Depth-tested face-part silhouette, including face over neck/body; original face/eye stencil preserved' },
        hairFaceOutline: { enabled: !fallbackReason && pass === 'beauty' && features.outlines && features.innerContours
            && auxiliaries.some(a => a.mesh.userData.companionContour === 'hair-face'),
          meshCount: auxiliaries.filter(a => a.mesh.userData.companionContour === 'hair-face').length,
          policy: 'Mini only: thin PMX-normal Hair-on-Face hull; Equal own face/eye stencil, read-only, LEqual depth; follows outlines + innerContours' },
        normals: 'PMX shading/outline normals and source buffers retained; warm mini hair and Mem fur use texture-only lighting; autumn/legacy mini hair diffuse uses the verified head-local proxy',
        stencil: COMPANION_STENCIL[id],
        outlineCount: auxiliaries.filter(a => a.kind === 'outlines').length,
        innerContourCount: auxiliaries.filter(a => a.kind === 'innerContours').length,
        featureOverlayCount: auxiliaries.filter(a => a.kind === 'hairBlend').length,
        featureOpacity: featureFacing * COMPANION_LIGHTING.featureOpacity,
        sharedAuxiliaryGeometry: auxiliaries.every(a => a.mesh.geometry === a.mesh.parent?.geometry && a.mesh.morphTargetInfluences === a.mesh.parent?.morphTargetInfluences),
        primitiveRoles: rows.filter(row => row.record).map(row => ({ material: row.record.material, name: row.record.materialName, role: row.record.role,
          edgeEnabled: row.record.edgeEnabled, edgeSize: row.record.edgeSize })),
      };
    },
    dispose() { if (disposed) return; disposed = true; for (const auxiliary of auxiliaries) auxiliary.mesh.removeFromParent(); },
  };
}
