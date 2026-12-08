// Authored continuous tint, not a moving PMX sticker. Centers are measured from
// the two verified models' final 脸红 morph positions in bind-local meters.
// Sampling bind position keeps the mask attached during skinning and morphing.
const profiles = Object.freeze({
  'mini-cyrene': { center: [0.048, 1.229], radii: [0.034, 0.019], front: 0.035 },
  mem: { center: [0.046, 0.287], radii: [0.027, 0.016], front: 0.035 },
});
export function bindCompanionCheeks(id, material, weight) {
  const { center, radii, front } = profiles[id];
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCheekWeight = weight;
    shader.vertexShader =
      'varying vec3 vCheekBind;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vCheekBind = position;',
      );
    shader.fragmentShader =
      'varying vec3 vCheekBind; uniform float uCheekWeight;\n' +
      shader.fragmentShader.replace(
        '#include <colorspace_fragment>',
        `
      vec2 cheek = (vec2(abs(vCheekBind.x), vCheekBind.y) - vec2(${center})) / vec2(${radii});
      float mask = (1.0 - smoothstep(.04, 1.0, dot(cheek, cheek))) * smoothstep(${front}, ${front + 0.012}, vCheekBind.z);
      gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.0, .31, .44), uCheekWeight * mask);
      #include <colorspace_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `companion-cheeks-${id}-v1`;
}
