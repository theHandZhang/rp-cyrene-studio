import * as THREE from 'three';
import { FRONTLIT_DIFFUSION, frontlitDiffusionComposite } from './frontlit-diffusion.js';
import { surfacePolishComposite } from './surface-polish.js';

const vertexShader = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const blurShader = /* glsl */`
  uniform sampler2D uInput;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec3 c = vec3(0.0);
    float total = 0.0;
    for (int i = -6; i <= 6; i++) {
      float offset = float(i);
      float weight = exp(-offset * offset * 0.08);
      c += texture2D(uInput, vUv + uStep * offset).rgb * weight;
      total += weight;
    }
    gl_FragColor = vec4(c / total, 1.0);
  }
`;
const compositeShader = /* glsl */`
  uniform sampler2D uBeauty;
  uniform sampler2D uBloom;
  uniform float uBloomStrength;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(uBeauty, vUv);
    vec3 glow = texture2D(uBloom, vUv).rgb * uBloomStrength;
    // Keep the canvas transparent: a real luminous fringe, not an opaque black
    // rectangle. Render-target RGB is coverage-premultiplied at MSAA boundaries.
    float coverage = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 1.0);
    float alpha = base.a + (1.0 - base.a) * coverage;
    vec3 color = (base.rgb + glow) / max(alpha, 0.00001);
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
    #include <premultiplied_alpha_fragment>
  }
`;

/** Selective source-guided emission; ordinary white fabric never enters bloom. */
export function createAvatarRenderPipeline(renderer, materials, companions = null) {
  const gl = renderer.getContext();
  const samples = Math.min(4, renderer.capabilities.maxSamples || 0);
  const type = gl.getExtension('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const beauty = new THREE.WebGLRenderTarget(1, 1, { type, samples, depthBuffer: true, stencilBuffer: true });
  const emission = new THREE.WebGLRenderTarget(1, 1, { type, samples: Math.min(2, samples), depthBuffer: true, stencilBuffer: true });
  const ping = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
  const pong = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
  for (const target of [beauty, emission, ping, pong]) {
    target.texture.generateMipmaps = false;
    target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
  }
  const blur = new THREE.ShaderMaterial({ vertexShader, fragmentShader: blurShader,
    uniforms: { uInput: { value: null }, uStep: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
  const composite = new THREE.ShaderMaterial({ vertexShader, fragmentShader: compositeShader,
    uniforms: { uBeauty: { value: beauty.texture }, uBloom: { value: pong.texture }, uBloomStrength: { value: 0.65 } },
    depthTest: false, depthWrite: false, premultipliedAlpha: true, toneMapped: false });
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), composite);
  quad.frustumCulled = false;
  scene.add(quad);
  let width = 1, height = 1, bloomWidth = 1, bloomHeight = 1, ratio = 1, quality = 'high';
  let disposed = false, diffusion = null;
  // Explicit black input prevents cached glow leaking after an actor/style switch.
  const blackBloom = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  blackBloom.needsUpdate = true;
  const bloomEnabled = () => !disposed && !materials.isFallback
    && (materials.getEmissionState?.()?.enabled ?? true);
  const diffusionEnabled = () => !disposed && !materials.isFallback && materials.getSurfaceDiffusionState?.()?.enabled === true;
  function resizeDiffusion() {
    if (!diffusion) return;
    if (diffusion.source.samples !== beauty.samples) {
      diffusion.source.samples = beauty.samples;
      if (diffusion.source.width === width && diffusion.source.height === height) diffusion.source.dispose();
    }
    // Full-resolution receiving mask: don't bilinearly wash adjacent eyes/skin
    // with a downsampled hair mask. Only the low-frequency light is half-size.
    diffusion.source.setSize(width, height);
    diffusion.ping.setSize(bloomWidth, bloomHeight); diffusion.pong.setSize(bloomWidth, bloomHeight);
  }
  function ensureDiffusion() {
    if (diffusion) return;
    const source = new THREE.WebGLRenderTarget(1, 1, { type, samples: beauty.samples, depthBuffer: true, stencilBuffer: true });
    const ping = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
    const pong = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });
    for (const target of [source, ping, pong]) {
      target.texture.generateMipmaps = false;
      target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;
    }
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader: frontlitDiffusionComposite,
      uniforms: { ...composite.uniforms, uSurfaceSource: { value: source.texture }, uSurfaceBlur: { value: pong.texture },
        uDiffusionStrength: { value: FRONTLIT_DIFFUSION.strength } },
      depthTest: false, depthWrite: false, premultipliedAlpha: true, toneMapped: false });
    diffusion = { source, ping, pong, material }; resizeDiffusion();
  }
  function diffusionSettings() {
    const settings = materials.getSurfaceDiffusionState?.();
    return settings?.mode === 'light-tinted' ? settings : FRONTLIT_DIFFUSION;
  }
  function ensurePolishComposite() {
    if (!diffusion.polishMaterial) {
      diffusion.polishMaterial = new THREE.ShaderMaterial({ vertexShader, fragmentShader: surfacePolishComposite,
        uniforms: { ...diffusion.material.uniforms, uDiffusionStrength: { value: 0 }, uDiffusionMaxLift: { value: 0 },
          uDiffusionTint: { value: new THREE.Vector3(1, 1, 1) } },
        depthTest: false, depthWrite: false, premultipliedAlpha: true, toneMapped: false });
    }
    return diffusion.polishMaterial;
  }
  function draw(target, material) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  }
  return {
    resize(w, h, pixelRatio = 1, mode = 'high') {
      width = Math.max(1, w); height = Math.max(1, h); ratio = pixelRatio; quality = mode;
      const nextSamples = mode === 'economy' ? Math.min(2, samples) : samples;
      if (beauty.samples !== nextSamples) {
        beauty.samples = nextSamples;
        // setSize alone is a no-op at equal dimensions; changing samples must
        // still invalidate the renderer's framebuffer/renderbuffer allocation.
        if (beauty.width === width && beauty.height === height) beauty.dispose();
      }
      beauty.setSize(width, height);
      // Bloom radius remains stable in CSS pixels and cannot upscale allocation
      // beyond the beauty framebuffer. Economy keeps the same selective mask.
      bloomWidth = Math.max(1, Math.ceil(width / 2)); bloomHeight = Math.max(1, Math.ceil(height / 2));
      for (const target of [emission, ping, pong]) target.setSize(bloomWidth, bloomHeight);
      resizeDiffusion();
    },
    render(avatarScene, avatarCamera) {
      if (disposed) return;
      const setPass = (pass) => {
        materials.setRenderPass(pass);
        companions?.setRenderPass(pass);
      };
      if (materials.isFallback) {
        setPass('beauty'); renderer.setRenderTarget(null); renderer.render(avatarScene, avatarCamera); return;
      }
      renderer.info.reset();
      const oldAutoReset = renderer.info.autoReset;
      const oldBackground = avatarScene.background;
      const oldClearColor = renderer.getClearColor(new THREE.Color()).clone();
      const oldClearAlpha = renderer.getClearAlpha();
      renderer.info.autoReset = false;
      try {
        setPass('beauty');
        renderer.setRenderTarget(beauty);
        renderer.render(avatarScene, avatarCamera);
        composite.uniforms.uBloom.value = bloomEnabled() ? pong.texture : blackBloom;
        if (bloomEnabled()) {
        setPass('emission');
        // Neither a solid background nor the renderer's clear color may bloom.
        avatarScene.background = null;
        renderer.setClearColor(0x000000, 0);
        // Outlines use pixel sizes of the target being rendered, not the canvas.
        renderer.setRenderTarget(emission);
        renderer.render(avatarScene, avatarCamera);
        avatarScene.background = oldBackground;
        renderer.setClearColor(oldClearColor, oldClearAlpha);
        const radius = ratio / 1.5;
        blur.uniforms.uInput.value = emission.texture;
        blur.uniforms.uStep.value.set(radius / bloomWidth, 0);
        draw(ping, blur);
        blur.uniforms.uInput.value = ping.texture;
        blur.uniforms.uStep.value.set(0, radius / bloomHeight);
        draw(pong, blur);
        }
        if (diffusionEnabled()) {
          ensureDiffusion();
          setPass('diffusion');
          avatarScene.background = null; renderer.setClearColor(0x000000, 0);
          renderer.setRenderTarget(diffusion.source); renderer.render(avatarScene, avatarCamera);
          avatarScene.background = oldBackground; renderer.setClearColor(oldClearColor, oldClearAlpha);
          // The blur step is expressed in CSS pixels, independent of DPR.
          const settings = diffusionSettings();
          const step = settings.stepCssPixels * ratio / 2;
          blur.uniforms.uInput.value = diffusion.source.texture;
          blur.uniforms.uStep.value.set(step / bloomWidth, 0); draw(diffusion.ping, blur);
          blur.uniforms.uInput.value = diffusion.ping.texture;
          blur.uniforms.uStep.value.set(0, step / bloomHeight); draw(diffusion.pong, blur);
          if (settings.mode === 'light-tinted') {
            const material = ensurePolishComposite();
            material.uniforms.uDiffusionStrength.value = settings.strength;
            material.uniforms.uDiffusionMaxLift.value = settings.maxLift;
            material.uniforms.uDiffusionTint.value.fromArray(settings.tintLinear);
            draw(null, material);
          } else draw(null, diffusion.material);
        } else draw(null, composite);
      } finally {
        avatarScene.background = oldBackground;
        renderer.setClearColor(oldClearColor, oldClearAlpha);
        setPass('beauty');
        renderer.setRenderTarget(null);
        renderer.info.autoReset = oldAutoReset;
      }
    },
    getDebugState() {
      return { renderPipeline: materials.isFallback ? 'direct-original-base-color-fallback' : 'msaa-linear-selective-bloom', msaaSamples: beauty.samples,
        renderTargetType: type === THREE.HalfFloatType ? 'half-float' : 'unsigned-byte',
        bloom: { enabled: bloomEnabled(), selective: true, strength: composite.uniforms.uBloomStrength.value,
          width: bloomWidth, height: bloomHeight, source: 'explicit material/geometry emission mask; not luminance threshold' },
        surfaceDiffusionPipeline: { ...diffusionSettings(), enabled: diffusionEnabled(), allocated: Boolean(diffusion),
          maskWidth: diffusion?.source.width ?? 0, maskHeight: diffusion?.source.height ?? 0,
          blurWidth: diffusion?.pong.width ?? 0, blurHeight: diffusion?.pong.height ?? 0 },
        renderResolution: { width, height, quality }, antialiasPolicy: 'spatial texture mipmaps + MSAA + high-mode 1.5 minimum DPR; no temporal dither' };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const target of [beauty, emission, ping, pong]) target.dispose();
      if (diffusion) {
        for (const target of [diffusion.source, diffusion.ping, diffusion.pong]) target.dispose();
        diffusion.material.dispose(); diffusion.polishMaterial?.dispose();
      }
      blackBloom.dispose();
      blur.dispose(); composite.dispose(); quad.geometry.dispose(); scene.clear();
    },
  };
}
