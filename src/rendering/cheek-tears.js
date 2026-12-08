import {
  BufferGeometry, Float32BufferAttribute, Ray, ShaderMaterial, SkinnedMesh, Triangle,
  Uint16BufferAttribute, Vector3,
} from 'three';
import { validTearTrail } from '../animation/eye-effect-layer.js';

// Bind-space curves on Cyrene's Face_2, starting at the lower lash and turning
// inwards over the cheek towards the jaw. Z and skinning come from the face.
const PATHS = {
  left:  { x: [.0434, .0407, .0383, .0250], top: 1.4420, length: .0474, delay: 0, period: 2.65 },
  right: { x: [-.0398, -.0418, -.0392, -.0255], top: 1.4417, length: .0445, delay: .54, period: 3.10 },
};
const HALF_WIDTH = .0041;
const DROP_DURATION = 2.6;
const TRAIL_SAMPLE_SECONDS = Object.freeze({ drop: 1.15, stream: 3.85 });
const unit = value => Math.max(0, Math.min(1, value));
function smooth(value) {
  const t = unit(value);
  return t * t * (3 - 2 * t);
}

function makeCheekGeometry(face, path) {
  const { position, normal, skinIndex, skinWeight } = face.geometry.attributes;
  const triangles = [], index = face.geometry.index;
  const side = Math.sign(path.x[0]);
  const readPoint = i => new Vector3().fromBufferAttribute(position, i);
  for (let k = 0; k < index.count; k += 3) {
    const ids = [index.getX(k), index.getX(k + 1), index.getX(k + 2)];
    if (ids.every(i => side * position.getX(i) < .018) || ids.every(i => side * position.getX(i) > .053)
      || ids.every(i => position.getY(i) > path.top) || ids.every(i => position.getY(i) < path.top - path.length)
      || ids.every(i => position.getZ(i) < .035)) continue;
    const tri = new Triangle(...ids.map(readPoint));
    triangles.push({ ids, tri, minX: Math.min(tri.a.x, tri.b.x, tri.c.x), maxX: Math.max(tri.a.x, tri.b.x, tri.c.x),
      minY: Math.min(tri.a.y, tri.b.y, tri.c.y), maxY: Math.max(tri.a.y, tri.b.y, tri.c.y) });
  }

  const positions = [], normals = [], coords = [], joints = [], weights = [], indices = [];
  const ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
  const hit = new Vector3(), surface = new Vector3(), bary = new Vector3(), n = new Vector3(), vertexNormal = new Vector3();
  const rows = 64, columns = 12;
  for (let row = 0; row <= rows; row++) {
    const t = row / rows, s = 1 - t, [a, b, c, d] = path.x;
    const centerX = s*s*s*a + 3*s*s*t*b + 3*s*t*t*c + t*t*t*d;
    const y = path.top - t * path.length;
    const band = triangles.filter(triangle => triangle.minY <= y && triangle.maxY >= y);
    for (let col = 0; col <= columns; col++) {
      const cross = 2 * col / columns - 1;
      ray.origin.set(centerX + cross * HALF_WIDTH, y, .15);
      let front = null;
      surface.z = -Infinity;
      for (const candidate of band) {
        if (ray.origin.x < candidate.minX || ray.origin.x > candidate.maxX) continue;
        const { a, b, c } = candidate.tri;
        if (ray.intersectTriangle(a, b, c, true, hit) && hit.z > surface.z) {
          surface.copy(hit);
          front = candidate;
        }
      }
      if (!front) return null;
      // Blend the source triangle's normals and joint influences at this exact
      // surface point. The GPU can then animate the ribbon with the face skeleton.
      front.tri.getBarycoord(surface, bary);
      const influences = new Map();
      n.set(0, 0, 0);
      for (const [corner, id] of front.ids.entries()) {
        const fraction = bary.getComponent(corner);
        n.addScaledVector(vertexNormal.fromBufferAttribute(normal, id), fraction);
        for (let k = 0; k < 4; k++) {
          const weight = skinWeight.getComponent(id, k) * fraction;
          if (weight <= 0) continue;
          const bone = skinIndex.getComponent(id, k);
          influences.set(bone, (influences.get(bone) ?? 0) + weight);
        }
      }
      const largest = [...influences].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = largest.reduce((sum, pair) => sum + pair[1], 0);
      if (!total) return null;
      for (let k = 0; k < 4; k++) {
        joints.push(largest[k]?.[0] ?? 0);
        weights.push((largest[k]?.[1] ?? 0) / total);
      }
      positions.push(surface.x, surface.y, surface.z);
      n.normalize();
      normals.push(n.x, n.y, n.z);
      coords.push(cross, t);
      if (row && col) {
        const i = row * (columns + 1) + col;
        indices.push(i - columns - 2, i - 1, i, i - columns - 2, i, i - columns - 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(coords, 2));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  return geometry;
}

const dropShape = /* glsl */`
  uniform float uHead;
  uniform float uSize;
  vec2 dropPoint(vec2 coord) {
    float size = max(.02, uSize);
    float down = (coord.y - uHead) / (.080 * size);
    float width = .62 * size * clamp(1. + .35 * down, .42, 1.34);
    return vec2(coord.x / width, down);
  }
`;
const vertexShader = /* glsl */`
  #include <common>
  #include <skinning_pars_vertex>
  ${dropShape}
  varying vec2 vCoord;
  varying vec3 vN;
  varying vec3 vPosition;
  void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    vec2 q = dropPoint(uv);
    float dome = sqrt(max(0., 1. - dot(q, q)));
    vec3 transformed = position + normal * (.00024 + .00175 * uSize * dome);
    #include <skinning_vertex>
    #include <project_vertex>
    vCoord = uv;
    vN = transformedNormal;
    vPosition = mvPosition.xyz;
  }
`;
const fragmentShader = /* glsl */`
  ${dropShape}
  uniform float uFront, uStream, uTrail, uRipple;
  uniform float uEmissionPass, uSurfaceDiffusionPass;
  uniform vec3 uLightWorld;
  varying vec2 vCoord;
  varying vec3 vN;
  varying vec3 vPosition;
  void main() {
    if (uEmissionPass > .5 || uSurfaceDiffusionPass > .5) discard;
    vec2 q = dropPoint(vCoord);
    float radius = length(q);
    float bead = (1. - smoothstep(.88, 1., radius)) * smoothstep(0., .28, uSize);
    float t = vCoord.y;
    float ripple = sin(22. * t - uRipple);
    float width = mix(.17, .30, uStream) * (1. - .32*t) * (1. + .12*ripple);
    float cross = vCoord.x / width;
    float film = (1. - smoothstep(.65, 1.1, abs(cross)))
      * (1. - smoothstep(uFront - .028, uFront + .004, t))
      * mix(smoothstep(uHead - .30, uHead - .04, t), 1., uStream)
      * smoothstep(0., .028, t) * uTrail;

    // Reconstruct the cross-cheek and downhill directions after skinning.
    vec3 dx = dFdx(vPosition), dy = dFdy(vPosition);
    vec2 ux = dFdx(vCoord), uy = dFdy(vCoord);
    float orientation = sign(ux.x * uy.y - ux.y * uy.x);
    vec3 across = orientation * normalize(dx * uy.y - dy * ux.y);
    vec3 down = orientation * normalize(dy * ux.x - dx * uy.x);
    vec3 N = normalize(vN);
    vec3 bulbN = normalize(N * max(.18, sqrt(max(0., 1. - dot(q,q))))
      + across * .78 * q.x + down * .55 * q.y);
    vec3 V = isOrthographic ? vec3(0., 0., 1.) : normalize(-vPosition);
    vec3 L = normalize(mat3(viewMatrix) * uLightWorld);
    float shine = pow(max(dot(bulbN, normalize(V + L)), 0.), 28.);
    vec3 sky = normalize(mat3(viewMatrix) * vec3(.32,.80,.50));
    float skyGlint = smoothstep(.90, .995, dot(reflect(-V, bulbN), sky));
    float crescent = exp(-65. * (radius-.73)*(radius-.73)) * smoothstep(.04,.64,q.y);
    float rim = smoothstep(.61, .97, radius);
    float glint = max(max(shine, .93*skyGlint), .80*crescent);
    vec3 water = vec3(.31,.61,.72), shadow = vec3(.065,.19,.28), white = vec3(.96,1.,1.);
    vec3 beadColor = mix(mix(water, shadow, rim), white, glint);
    float beadAlpha = bead * (.24 + .40*rim + .73*glint);
    float filament = exp(-7.*(cross+.30)*(cross+.30)) * (.58+.42*ripple);
    float edge = smoothstep(-.10, .88, cross);
    vec3 filmColor = mix(mix(water, shadow, edge), white, filament);
    float filmAlpha = film * (.21 + .21*edge + .46*filament);
    float alpha = beadAlpha + filmAlpha*(1.-beadAlpha);
    if (alpha < .006) discard;
    vec3 color = (beadColor*beadAlpha + filmColor*filmAlpha*(1.-beadAlpha)) / alpha;
    gl_FragColor = vec4(color, min(.96, alpha));
    #include <colorspace_fragment>
  }
`;

function makeSurface(binding, side) {
  const geometry = makeCheekGeometry(binding.face, PATHS[side]);
  if (!geometry) return null;
  const passes = binding.uniforms;
  const material = new ShaderMaterial({
    name: 'Cheek tear film', vertexShader, fragmentShader,
    uniforms: {
      uHead: { value: 0 }, uSize: { value: 0 }, uFront: { value: 0 },
      uTrail: { value: 0 }, uStream: { value: 0 }, uRipple: { value: 0 },
      uEmissionPass: passes?.uEmissionPass ?? { value: 0 },
      uSurfaceDiffusionPass: passes?.uSurfaceDiffusionPass ?? { value: 0 },
      uLightWorld: passes?.uReferenceLightWorld ?? { value: new Vector3(-.35, .52, .78).normalize() },
    },
    transparent: true, depthTest: true, depthWrite: false, toneMapped: false,
  });
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = `CheekTear_${side}`;
  mesh.userData.avatarAuxiliary = true;
  mesh.userData.cyreneTearMeniscus = true;
  mesh.frustumCulled = false;
  mesh.bindMode = binding.face.bindMode;
  mesh.bind(binding.face.skeleton, binding.face.bindMatrix);
  return mesh;
}

export function createCheekTears(binding) {
  const surfaces = { left: null, right: null };
  let available = Boolean(binding), trail = 'off', disposed = false;

  // Defer both skin projections and GPU resources until wet cheeks are requested.
  function prepare() {
    if (!available || disposed) return false;
    if (surfaces.left) return true;
    const left = makeSurface(binding, 'left'), right = makeSurface(binding, 'right');
    if (!left || !right) {
      for (const mesh of [left, right]) { mesh?.geometry.dispose(); mesh?.material.dispose(); }
      available = false;
      return false;
    }
    Object.assign(surfaces, { left, right });
    return true;
  }

  function paint() {
    // Keep the original sampled film and bead positions. The two presets
    // represent fixed points on the same curve and never advance with dt.
    const stream = trail === 'stream';
    const sampleTime = TRAIL_SAMPLE_SECONDS[trail];
    for (const [side, mesh] of Object.entries(surfaces)) {
      if (!mesh) continue;
      if (trail === 'off' || (side === 'right' && !stream)) {
        mesh.removeFromParent();
        continue;
      }
      const path = PATHS[side], age = sampleTime - (stream ? path.delay : 0);
      const cycle = stream ? path.period : DROP_DURATION;
      const phase = (stream ? age % cycle : age) / cycle;
      const travel = unit((phase - .10) / .72);
      const head = .080 + .84 * travel ** 1.5;
      const size = smooth(phase / .11) * (1 - smooth((phase - .80) / .19));
      const u = mesh.material.uniforms;
      u.uHead.value = head;
      u.uSize.value = size;
      u.uFront.value = stream && age >= cycle ? .92 : head;
      u.uTrail.value = smooth(age / .22) * (stream ? 1 : 1 - smooth((phase - .82) / .18));
      u.uStream.value = Number(stream);
      u.uRipple.value = (age * 3.0) % (2 * Math.PI);
      if (!mesh.parent) binding.face.add(mesh);
    }
    binding.beadOpacity.value = trail === 'off' ? 1 : 0;
  }

  return {
    get available() { return available && !disposed; },
    get value() { return trail; },
    get visible() { return Boolean(surfaces.left?.parent || surfaces.right?.parent); },
    resetForCapture() {
      this.set('off');
      for (const mesh of Object.values(surfaces)) if (mesh) mesh.boundingSphere = null;
    },
    set(value) {
      if (disposed || !available || !validTearTrail(value)) return false;
      if (value === trail) return true;
      if (value !== 'off' && !prepare()) return false;
      trail = value;
      paint();
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true; trail = 'off';
      for (const [side, mesh] of Object.entries(surfaces)) {
        if (!mesh) continue;
        mesh.removeFromParent();
        mesh.geometry.dispose(); mesh.material.dispose();
        surfaces[side] = null;
      }
      if (binding) binding.beadOpacity.value = 1;
      binding = null;
    },
  };
}
