import {
  DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry,
  Matrix4, Mesh, ShaderMaterial, Vector3, Vector4,
} from 'three';

// Original Sequin Spawn/Update kernels both specify 512 candidates. The Web
// update spreads four dispatches per second across frames. 0.7 is the source
// acceptance probability before the vertex red-channel mask, not a rate in Hz.
const CANDIDATES = 512;
const ATTEMPTS_PER_SECOND = CANDIDATES * 4;
const MAX_LIFE = 2;
const FOLLOW = 0.95;

// The birth cursor must be able to advance one whole attempt at a time.
export function validVeilSample(seconds) {
  return Number.isFinite(seconds) && seconds >= 0 && Number.isSafeInteger(Math.floor(seconds * ATTEMPTS_PER_SECOND));
}

const vertexShader = `
attribute vec3 sequinCenter;
// Normalized age, start size in model units, color gradient lookup and atlas cell.
attribute vec4 sequinState;
uniform sampler2D colorRandom;
uniform sampler2D colorOverLifetime;
uniform sampler2D scaleOverLifetime;
varying vec2 vStarUv;
varying vec4 vTint;
void main() {
  float age = sequinState.x;
  float scale = texture2D(scaleOverLifetime, vec2(age, 0.5)).r * sequinState.y;
  vec2 cell = vec2(mod(sequinState.w, 3.0), floor(sequinState.w / 3.0));
  vStarUv = (cell + uv) / 3.0;
  vTint = texture2D(colorRandom, vec2(sequinState.z, 0.5))
        * texture2D(colorOverLifetime, vec2(age, 0.5));
  vTint.rgb *= 8.474;
  vec4 viewCenter = modelViewMatrix * vec4(sequinCenter, 1.0);
  viewCenter.xy += position.xy * scale * length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * viewCenter;
}`;

const fragmentShader = `
uniform sampler2D atlas;
varying vec2 vStarUv;
varying vec4 vTint;
void main() {
  vec4 star = texture2D(atlas, vStarUv);
  float alpha = star.a * vTint.a;
  if (alpha < 0.5) discard;
  gl_FragColor = vec4(star.rgb * vTint.rgb, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Stable random samples are indexed by birth attempt, so pausing and changing
// frame rate do not reseed the veil. The local form preview is reproducible.
function random(attempt, lane) {
  let word = Math.imul(attempt ^ 0x52fa19a5, 0x45d9f3b) + Math.imul(lane, 0x9e3779b1);
  word = Math.imul(word ^ (word >>> 16), 0x7feb352d);
  word = Math.imul(word ^ (word >>> 15), 0x846ca68b);
  return ((word ^ (word >>> 16)) >>> 0) / 4294967296;
}

export function createVeilSequins({ veil, textures }) {
  const { position, color, normal, tangent } = veil.geometry.attributes;
  if (!veil.isSkinnedMesh || !position || !color || !normal || !tangent) {
    throw new Error('The veil sparkle emitter requires the original skinned mesh and vertex mask.');
  }
  for (const name of ['atlas', 'colorRandom', 'colorOverLifetime', 'scaleOverLifetime']) {
    if (!textures[name]?.isTexture) throw new Error(`Missing veil sparkle texture: ${name}`);
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0,
  ], 3));
  geometry.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const centers = new InstancedBufferAttribute(new Float32Array(CANDIDATES * 3), 3).setUsage(DynamicDrawUsage);
  const states = new InstancedBufferAttribute(new Float32Array(CANDIDATES * 4), 4).setUsage(DynamicDrawUsage);
  geometry.setAttribute('sequinCenter', centers);
  geometry.setAttribute('sequinState', states);
  geometry.instanceCount = 0;
  const material = new ShaderMaterial({
    name: 'Eff_Avatar_Cyrene_00_SkinnedGPUParticles_Sequin',
    defines: { CYRENE_TECHNIQUE: 1 },
    uniforms: Object.fromEntries(Object.entries(textures).map(([name, value]) => [name, { value }])),
    transparent: true, depthTest: true, depthWrite: true, vertexShader, fragmentShader,
  });
  const object = new Mesh(geometry, material);
  object.name = 'VeilSequins';
  object.frustumCulled = false;
  object.renderOrder = veil.renderOrder + 1;

  const live = [], spare = [];
  const bones = veil.skeleton.bones;
  const lastBones = bones.map(() => new Matrix4());
  const lastBindInverse = new Matrix4();
  const skinNormal = new Vector3(), skinTangent = new Vector3(), bitangent = new Vector3();
  const center = new Vector3(), direction = new Vector4();
  let elapsed = 0, lastUploadTime = -1, nextAttempt = -MAX_LIFE * ATTEMPTS_PER_SECOND;
  let disposed = false;

  function skinnedDirection(index, attribute, result) {
    direction.set(attribute.getX(index), attribute.getY(index), attribute.getZ(index), 0);
    veil.applyBoneTransform(index, direction);
    return result.set(direction.x, direction.y, direction.z).normalize();
  }

  function spawn(attempt, time) {
    // Permute traversal so a Web dispatch doesn't light adjacent ribbons in lockstep.
    const thread = (Math.imul(attempt, 197) + 17) & (CANDIDATES - 1);
    const vertex = Math.min(position.count - 1, Math.floor((thread + 1) * position.count / CANDIDATES));
    const red = color.getX(vertex);
    if (random(attempt, 0) >= red * red * 0.7) return;
    const life = 0.1 + 1.9 * random(attempt, 1);
    if (elapsed - time >= life || live.length >= CANDIDATES) return;
    const p = spare.pop() ?? { origin: new Vector3() };
    p.vertex = vertex;
    p.born = time;
    p.life = life;
    veil.getVertexPosition(vertex, p.origin);
    // Shader spread is symmetric in the vertex tangent frame and scaled by red.
    p.spreadT = (2 * random(attempt, 2) - 1) * red * 0.05;
    p.spreadB = (2 * random(attempt, 3) - 1) * red * 0.20;
    p.spreadN = (2 * random(attempt, 4) - 1) * red * 0.03 - 0.01;
    p.size = random(attempt, 5) * 0.039;
    p.colorSample = random(attempt, 6);
    p.cell = Math.floor(9 * random(attempt, 7));
    live.push(p);
  }

  function advance(deltaSeconds) {
    if (disposed) return;
    if (Number.isFinite(deltaSeconds) && deltaSeconds > 0) elapsed += deltaSeconds;
    // Bones are a sibling subtree under HeadpiecesAnchor. updateMatrixWorld
    // also refreshes Three's attached skin bindMatrixInverse after reparenting.
    const anchor = veil.parent;
    if (!anchor) return;
    anchor.updateWorldMatrix(true, false);
    anchor.updateMatrixWorld(true);
    if (elapsed === lastUploadTime && lastBindInverse.equals(veil.bindMatrixInverse)
      && bones.every((bone, i) => lastBones[i].equals(bone.matrixWorld))) return;
    let survivors = 0;
    for (const p of live) {
      if (elapsed - p.born >= p.life) spare.push(p);
      else live[survivors++] = p;
    }
    live.length = survivors;
    nextAttempt = Math.max(nextAttempt, Math.ceil((elapsed - MAX_LIFE) * ATTEMPTS_PER_SECOND));
    const end = Math.floor(elapsed * ATTEMPTS_PER_SECOND);
    for (; nextAttempt <= end; nextAttempt++) spawn(nextAttempt, nextAttempt / ATTEMPTS_PER_SECOND);
    for (let i = 0; i < live.length; i++) {
      const p = live[i], age = elapsed - p.born;
      veil.getVertexPosition(p.vertex, center);
      center.lerp(p.origin, 1 - FOLLOW);
      skinnedDirection(p.vertex, normal, skinNormal);
      skinnedDirection(p.vertex, tangent, skinTangent);
      bitangent.crossVectors(skinNormal, skinTangent).normalize().multiplyScalar(tangent.getW(p.vertex));
      center.addScaledVector(skinNormal, p.spreadN)
        .addScaledVector(skinTangent, p.spreadT)
        .addScaledVector(bitangent, p.spreadB + 0.003 * age);
      centers.setXYZ(i, center.x, center.y, center.z);
      states.setXYZW(i, age / p.life, p.size, p.colorSample, p.cell);
    }
    geometry.instanceCount = live.length;
    centers.needsUpdate = states.needsUpdate = true;
    lastUploadTime = elapsed;
    lastBindInverse.copy(veil.bindMatrixInverse);
    for (let i = 0; i < bones.length; i++) lastBones[i].copy(bones[i].matrixWorld);
  }
  advance(0);
  return {
    object, advance,
    setStaticSample(seconds) {
      if (disposed || !validVeilSample(seconds)) return false;
      // Birth positions retain a fraction of the skinned pose. Rebuild the
      // entire live window on the sampled ribbons, independent of play history.
      spare.push(...live);
      live.length = 0;
      elapsed = seconds;
      nextAttempt = Math.ceil((elapsed - MAX_LIFE) * ATTEMPTS_PER_SECOND);
      lastUploadTime = -1;
      advance(0);
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      object.removeFromParent();
      live.length = spare.length = geometry.instanceCount = 0;
      geometry.dispose();
      material.dispose();
    },
  };
}
