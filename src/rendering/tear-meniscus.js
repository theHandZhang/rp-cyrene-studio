import {
  BufferGeometry, Float32BufferAttribute, ShaderMaterial, SkinnedMesh, Uint16BufferAttribute, Vector3, Vector4,
} from 'three';
import { createCheekTears } from './cheek-tears.js';

// Web-authored on the lower edge of the actual Face_2 skin primitive (not the
// iris, upper-lash transmission overlay, or a projection onto a camera plane).
const MODEL_SHA256 = '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c';
const RAILS = {
  left:  [908, 1019, 1020, 1022, 1026, 1032, 1033, 1035, 1036, 677],
  right: [279,  402,  403,  405,  409,  415,  416,  419,  420,  71],
};
// Stable outer-third upper-cheek skin vertex directly below the open-eye bead
// (84% orbit_L + Head_M, only 16% eyedn_M_L), keeping the closed-eye overflow
// tear bead anchored flush on skin below closed_smile / calm_closed / wink lids.
const CLOSED_BEAD_ANCHOR = 1200;
const clamp = x => Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;

function findBinding(root, hash) {
  if (hash !== MODEL_SHA256 || !root?.traverse) return null;
  const named = new Map(), faces = [];
  let passUniforms;
  root.traverse(o => {
    if (o.isBone) named.set(o.name, named.has(o.name) ? null : o);
    if (!o.isSkinnedMesh || o.userData.avatarAuxiliary) return;
    if (o.material?.uniforms?.uEmissionPass) passUniforms ??= o.material.uniforms;
    if (o.name === 'Face_2' && o.parent?.name === 'Face') faces.push(o);
  });
  if (faces.length !== 1) return null;
  const face = faces[0], { position, normal, skinIndex, skinWeight } = face.geometry?.attributes ?? {};
  if (position?.count !== 3172 || normal?.count !== 3172 || skinIndex?.count !== 3172 || skinWeight?.count !== 3172
    || position.itemSize !== 3 || normal.itemSize !== 3 || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4
    || face.geometry.index?.count !== 12744) return null;
  const bones = face.skeleton?.bones, childOf = (name, parent) => named.get(name)?.parent === named.get(parent) && Boolean(named.get(parent));
  if (!bones || !childOf('Head_M', 'Neck_M') || !childOf('joint_skin_GRP', 'Head_M') || !childOf('joint_face', 'joint_skin_GRP')) return null;
  for (const [side, rail] of Object.entries(RAILS)) {
    const s = side === 'left' ? 'L' : 'R', sign = s === 'L' ? 1 : -1;
    const eye = `eye_All_${s}`;
    if (!childOf(eye, 'joint_face') || !childOf(`orbit_${s}`, 'joint_face')) return null;
    for (const part of ['eye', 'eyeup_inn', 'eyeup_M', 'eyeup_out', 'eyedn_inn', 'eyedn_M', 'eyedn_out', 'eyeconner_inn', 'eyeconner_out']) {
      const name = `${part}_${s}`;
      if (!childOf(name, eye) || !bones.includes(named.get(name))) return null;
    }
    // Verify that the pinned indices actually run along the same side's wet rim
    // and still carry its lid weights; do not bind a lookalike/reordered mesh.
    let prev = 0;
    for (const i of rail) {
      const x = sign * position.getX(i), y = position.getY(i), z = position.getZ(i);
      if (!(x > prev && x > .024 && x < .053 && y > 1.441 && y < 1.447 && z > .055 && z < .068)) return null;
      const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i);
      if (!(nz > .5 && Math.abs(nx * nx + ny * ny + nz * nz - 1) < .003)) return null;
      prev = x;
      let lid = 0, total = 0;
      for (let k = 0; k < 4; k++) {
        const w = skinWeight.getComponent(i, k);
        if (w === 0) continue;
        const b = bones[skinIndex.getComponent(i, k)];
        if (!b || named.get(b.name) !== b || !(w > 0)) return null;
        total += w;
        if (b.name.startsWith('eyedn_') && b.name.endsWith(`_${s}`)) lid += w;
      }
      if (!(lid > .36 && Math.abs(total - 1) < .0001)) return null;
    }
  }
  const cx = position.getX(CLOSED_BEAD_ANCHOR), cy = position.getY(CLOSED_BEAD_ANCHOR), cz = position.getZ(CLOSED_BEAD_ANCHOR);
  if (!(cx > .040 && cx < .046 && cy > 1.433 && cy < 1.439 && cz > .060 && cz < .066)) return null;
  const cnx = normal.getX(CLOSED_BEAD_ANCHOR), cny = normal.getY(CLOSED_BEAD_ANCHOR), cnz = normal.getZ(CLOSED_BEAD_ANCHOR);
  if (!(cnz > .5 && Math.abs(cnx * cnx + cny * cny + cnz * cnz - 1) < .003)) return null;
  let cheekStable = 0, cheekTotal = 0;
  for (let k = 0; k < 4; k++) {
    const w = skinWeight.getComponent(CLOSED_BEAD_ANCHOR, k);
    if (w === 0) continue;
    const b = bones[skinIndex.getComponent(CLOSED_BEAD_ANCHOR, k)];
    if (!b || named.get(b.name) !== b || !(w > 0)) return null;
    cheekTotal += w;
    if (b.name === 'orbit_L' || b.name === 'Head_M') cheekStable += w;
  }
  if (!(cheekStable > .75 && Math.abs(cheekTotal - 1) < .0001)) return null;
  return { face, uniforms: face.material?.uniforms?.uEmissionPass ? face.material.uniforms : passUniforms,
    beadOpacity: { value: 1 } };
}

const vertexShader = /* glsl */`
  #include <common>
  #include <skinning_pars_vertex>
  attribute vec3 wetCoord;
  #ifdef CLOSED_LID_BEAD
    uniform vec3 uSeamPoint;
    uniform vec4 uSeamIndices;
    uniform vec4 uSeamWeights;
  #endif
  varying vec3 vWet;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    #ifdef CLOSED_LID_BEAD
      // Keep the cheek-skinned droplet's shape as a whole. Only translate its
      // attachment point to the animated lash seam instead of stretching its neck.
      vec4 p = bindMatrix * vec4(uSeamPoint, 1.);
      mat4 cheek = boneMatX * skinWeight.x + boneMatY * skinWeight.y +
                   boneMatZ * skinWeight.z + boneMatW * skinWeight.w;
      mat4 lid = getBoneMatrix(uSeamIndices.x) * uSeamWeights.x + getBoneMatrix(uSeamIndices.y) * uSeamWeights.y +
                 getBoneMatrix(uSeamIndices.z) * uSeamWeights.z + getBoneMatrix(uSeamIndices.w) * uSeamWeights.w;
      transformed += (bindMatrixInverse * ((lid - cheek) * p)).xyz;
    #endif
    #include <project_vertex>
    vNormal = transformedNormal;
    vView = isOrthographic ? vec3(0., 0., 1.) : -mvPosition.xyz;
    vWet = wetCoord;
  }
`;
const fragmentShader = /* glsl */`
  uniform float uWeight;
  uniform float uBeadOpacity;
  uniform float uEmissionPass;
  uniform float uSurfaceDiffusionPass;
  uniform vec3 uLightWorld;
  varying vec3 vWet;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    // Reflected light only. Do not leak white into the laurel-only bloom or
    // into the character's hair/fabric diffusion receiving mask.
    if (uEmissionPass > .5 || uSurfaceDiffusionPass > .5) discard;
    vec3 N = normalize(vNormal), V = normalize(vView);
    vec3 L = normalize(mat3(viewMatrix) * uLightWorld);
    float spec = pow(max(dot(N, normalize(L + V)), 0.), 30.);
    // The face is very bright in the default light. A white shine alone vanishes
    // on skin: pair each reflection with the cooler, darker volume beside it.
    vec3 rim = vec3(.045, .14, .25), water = vec3(.21, .64, .86);
    vec3 shine = vec3(.97, 1., 1.);
    vec3 c; float a;
    #ifdef CLOSED_LID_WATER
    float t = vWet.x, d = vWet.y;
    // A thin film on skin: feather both edges and break up the reflected
    // ridge along the lid, with a second, smaller reflection towards the duct.
    float edge = smoothstep(0., .24, d) * (1. - smoothstep(.64, 1., d));
    float taper = smoothstep(0., .15, t) * (1. - smoothstep(.86, 1., t));
    float ridge = exp(-45. * (d-.38)*(d-.38));
    float outer = exp(-34. * (t-.72)*(t-.72));
    float glint = max(exp(-94.*(t-.72)*(t-.72)), .76*exp(-88.*(t-.32)*(t-.32)));
    float light = clamp(ridge * (.10 + .90*glint) + .20*spec, 0., 1.);
    c = mix(mix(vec3(.25,.54,.64), vec3(.11,.31,.40), d*.65), shine, light);
    a = edge * taper * (.21 + .18*outer + .73*light);
    #elif defined(CLOSED_LID_BEAD)
    // Water pooled on the cheek has a clear body, a faint lower shadow and
    // a single localized reflection. Leave the contour open on the lit side.
    float r = length(vWet.xy);
    float foot = smoothstep(.10, .80, -vWet.y);
    float shade = smoothstep(-.20, .80, vWet.x) * (.30 + .70 * foot);
    float lowerRim = smoothstep(.58, .91, r) * smoothstep(.02, .68, -vWet.y + .22*vWet.x);
    float neck = smoothstep(.28, .82, vWet.y);
    float glint = smoothstep(.42, .92, spec);
    c = mix(mix(vec3(.29,.51,.59), vec3(.10,.27,.34), max(shade, lowerRim)), shine, glint);
    a = (.18 + .19 * foot + .20 * shade + .12 * neck + .20 * lowerRim + .52 * glint)
      * (1. - .24 * smoothstep(.86, 1., r)) * uBeadOpacity;
    #else
    if (vWet.z < .5) {
      float t = vWet.x, d = vWet.y;
      float ridge = exp(-36. * (d-.35)*(d-.35));
      float glints = .11 + .89 * max(exp(-50. * (t-.42)*(t-.42)), exp(-78. * (t-.80)*(t-.80)));
      float light = clamp(ridge * glints + .30 * spec, 0., 1.);
      float foot = smoothstep(.65, .96, d);
      c = mix(mix(water, rim, .82 * foot), shine, light);
      a = .17 + .39 * foot + .80 * light;
    } else {
      // Clear through the middle. Give the bottom a cool refracted crescent,
      // distinct from the sharp key and sky reflections on the front surface.
      float r = length(vWet.xy), edge = smoothstep(.79, .98, r);
      float grazing = pow(1.-clamp(dot(N,V), 0., 1.), 2.);
      float lash = smoothstep(.15,.78,vWet.y) * (1.-.40*edge);
      float caustic = exp(-62.*(r-.74)*(r-.74)) * smoothstep(.14,.64,-vWet.y);
      vec3 sky = normalize(mat3(viewMatrix) * vec3(.32,.80,.50));
      float skylight = smoothstep(.90,.995, dot(reflect(-V,N), sky));
      float glint = max(smoothstep(.22,.79,spec), .86*skylight);
      float light = max(.89*caustic, glint);
      c = mix(mix(water, rim, max(edge, lash*.85)), shine, light);
      a = (.12 + .50*edge + .16*grazing + .25*lash + .82*light) * uBeadOpacity;
    }
    #endif
    gl_FragColor = vec4(c, min(.96, a) * uWeight);
    #include <colorspace_fragment>
  }
`;

function makeTearMaterial(uniforms, beadOpacity, closed, seam) {
  return new ShaderMaterial({ name: 'Non-emissive lower-lid water', vertexShader, fragmentShader,
    defines: closed ? { CLOSED_LID_WATER: 1 } : seam ? { CLOSED_LID_BEAD: 1 } : {},
    uniforms: { ...seam, uWeight: { value: 0 }, uBeadOpacity: beadOpacity, uEmissionPass: uniforms?.uEmissionPass ?? { value: 0 },
      uSurfaceDiffusionPass: uniforms?.uSurfaceDiffusionPass ?? { value: 0 },
      uLightWorld: uniforms?.uReferenceLightWorld ?? { value: new Vector3(-.35, .52, .78).normalize() } },
    transparent: true, depthTest: true, depthWrite: false, toneMapped: false });
}

function addBeadDome(vertex, indices, frame, anchorId, { center, width, height, depth }) {
  const centerIndex = vertex(center.clone().addScaledVector(frame.n, depth), frame.n, [0, 0, 1], anchorId);
  const rings = 6, sectors = 24;
  for (let ring = 1; ring <= rings; ring++) {
    const lat = Math.PI * .5 * ring / rings, r = Math.sin(lat), z = Math.cos(lat);
    const start = centerIndex + 1 + (ring - 1) * sectors;
    for (let col = 0; col < sectors; col++) {
      const theta = 2 * Math.PI * col / sectors, x = r * Math.cos(theta), y = r * Math.sin(theta);
      const waist = 1 - .42 * y;
      const p = center.clone().addScaledVector(frame.x, x * width * waist).addScaledVector(frame.up, y * height).addScaledVector(frame.n, z * depth);
      const n = frame.x.clone().multiplyScalar(x / (width * waist)).addScaledVector(frame.up, (y + .42 * x * x / waist) / height).addScaledVector(frame.n, z / depth).normalize();
      const j = vertex(p, n, [x, y, 1], anchorId), next = start + (col + 1) % sectors;
      if (ring === 1) indices.push(centerIndex, j, next);
      else { const a = j - sectors, b = next - sectors; indices.push(a, j, next, a, next, b); }
    }
  }
}

function addClosedBeadSurface(source, point, vertex, indices) {
  const lid = RAILS.left[5];
  const lidNormal = new Vector3().fromBufferAttribute(source.normal, lid).normalize();
  const tangent = point(RAILS.left[6]).sub(point(RAILS.left[4]));
  tangent.addScaledVector(lidNormal, -tangent.dot(lidNormal)).normalize();
  const lidUp = new Vector3().crossVectors(lidNormal, tangent);
  const seam = point(lid).addScaledVector(lidUp, -.0029).addScaledVector(lidNormal, .00055);

  // Face-local vertical follows the cheek even under head tilt. The lash
  // tangent rises towards the temple and would tip a suspended drop sideways.
  const n = new Vector3().fromBufferAttribute(source.normal, CLOSED_BEAD_ANCHOR).normalize();
  const up = new Vector3(0, 1, 0);
  up.addScaledVector(n, -up.dot(n)).normalize();
  const x = new Vector3().crossVectors(up, n);
  const height = .00315;
  const center = seam.clone().addScaledVector(up, -height);
  addBeadDome(vertex, indices, { n, x, up }, CLOSED_BEAD_ANCHOR, { center, width: .00225, height, depth: .00135 });
  return {
    uSeamPoint: { value: seam },
    uSeamIndices: { value: new Vector4().fromBufferAttribute(source.skinIndex, lid) },
    uSeamWeights: { value: new Vector4().fromBufferAttribute(source.skinWeight, lid) },
  };
}

function addLidSurface(source, point, vertex, indices, side, closed) {
  const rail = RAILS[side];
  const points = rail.map(point);
  const frames = rail.map((id, i) => {
    const n = new Vector3().fromBufferAttribute(source.normal, id).normalize();
    const x = points[Math.min(i + 1, rail.length - 1)].clone().sub(points[Math.max(0, i - 1)]);
    x.addScaledVector(n, -x.dot(n)).normalize(); // anatomical inner -> outer
    const up = new Vector3().crossVectors(n, x).multiplyScalar(side === 'left' ? 1 : -1);
    return { p: points[i], n, x, up, id };
  });
  const triangle = (a, b, c, reverse) => indices.push(a, reverse ? c : b, reverse ? b : c);
  const rails = 6, left = side === 'left';
  for (const [i, f] of frames.entries()) {
    const t = (f.p.x - points[0].x) / (points.at(-1).x - points[0].x);
    const taper = .04 + .96 * Math.pow(Math.max(0, Math.sin(Math.PI * t)), .56);
    // Straddle the lash: the upper lip pools just inside the eye aperture,
    // the lower side rounds onto skin. Avoid a broad grey stripe under the eye.
    const pool = Math.exp(-19 * (t - (left ? .70 : .63)) ** 2);
    const width = closed ? (.00165 + .0011*pool)*taper
      : ((left ? .00245 : .00210) + (left ? .00175 : .00138) * pool) * taper;
    // The closed crest starts on the cheek side of the verified lid rail.
    // Its low profile rounds away from the lashes, without entering the orbit.
    const crest = closed ? -(.00120 + .00072*(1-t)**4) : .00025*taper + width*(.30 + .12*pool);
    for (let k = 0; k <= rails; k++) {
      const d = k / rails, angle = d * Math.PI;
      const p = f.p.clone().addScaledVector(f.up, crest - .5*width*(1-Math.cos(angle)))
        .addScaledVector(f.n, closed ? .00038 + width*.14*Math.sin(angle) : .00055 + width * .40 * Math.sin(angle));
      const n = closed ? f.n.clone().addScaledVector(f.up, .32*Math.cos(angle)).normalize()
        : f.n.clone().multiplyScalar(Math.sin(angle)).addScaledVector(f.up, .60 * Math.cos(angle)).normalize();
      const j = vertex(p, n, [t, d, 0], f.id);
      if (i && k) { const a = j-rails-2; triangle(a, a+rails+1, j, left); triangle(a, j, a+1, left); }
    }
  }
  if (left && !closed) {
    // Place the neck on the exposed outer third, just inboard of the fringe.
    // The bulb rests against the cheek but the top stays joined to the lid.
    const f = frames[5];
    const center = f.p.clone().addScaledVector(f.x, .0005).addScaledVector(f.up, -.00470).addScaledVector(f.n, .00055);
    addBeadDome(vertex, indices, f, f.id, { center, width: .00385, height: .00565, depth: .00240 });
  }
}

function makeSurface({ face, uniforms, beadOpacity }, side, closed, bead = false) {
  const source = face.geometry.attributes;
  const positions = [], normals = [], coords = [], joints = [], weights = [], indices = [];
  function vertex(p, n, tex, id) {
    positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z); coords.push(...tex);
    for (let k = 0; k < 4; k++) {
      joints.push(source.skinIndex.getComponent(id, k)); weights.push(source.skinWeight.getComponent(id, k));
    }
    return positions.length / 3 - 1;
  }
  const point = i => new Vector3().fromBufferAttribute(source.position, i);
  const seam = bead ? addClosedBeadSurface(source, point, vertex, indices) : null;
  if (!bead) addLidSurface(source, point, vertex, indices, side, closed);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('wetCoord', new Float32BufferAttribute(coords, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  const material = makeTearMaterial(uniforms, beadOpacity, closed, seam);
  const mesh = new SkinnedMesh(geometry, material);
  mesh.name = bead ? 'ClosedLidTear_left' : `${closed ? 'ClosedLidWater' : 'LowerLidWater'}_${side}`; mesh.frustumCulled = false;
  mesh.userData.avatarAuxiliary = true; mesh.userData.cyreneTearMeniscus = true;
  if (bead) mesh.userData.cyreneClosedTear = true;
  mesh.bindMode = face.bindMode; mesh.bind(face.skeleton, face.bindMatrix); mesh.visible = false;
  return mesh;
}


/** All water surfaces deform with the original face skeleton. */
export function createTearMeniscus({ root, modelSha256 } = {}) {
  let binding = findBinding(root, modelSha256);
  const trail = createCheekTears(binding);
  let disposed = false, weight = 0;
  const sides = { left: null, right: null, closedLeft: null, closedRight: null, closedBead: null };
  const amounts = { left: 0, right: 0, closedLeft: 0, closedRight: 0, closedBead: 0 };
  function setSide(channel, side, closed, amount) {
    const next = Math.min(weight, clamp(amount));
    if (amounts[channel] === next) return;
    amounts[channel] = next;
    const mesh = sides[channel] ??= makeSurface(binding, side, closed, channel === 'closedBead');
    mesh.material.uniforms.uWeight.value = next;
    mesh.visible = next > 0;
    if (!mesh.visible) mesh.removeFromParent();
    else if (!mesh.parent) binding.face.add(mesh);
  }
  return {
    trail,
    resetForCapture() {
      // Three sorts transparent SkinnedMeshes by the centre of the first
      // rendered pose, even with culling off. Detached helpers keep that
      // sphere across requests, which can reverse lid/cheek compositing.
      trail.resetForCapture();
      for (const mesh of Object.values(sides)) if (mesh) mesh.boundingSphere = null;
    },
    get beadOpacity() { return binding?.beadOpacity.value ?? 0; },
    get available() { return Boolean(binding) && !disposed; },
    update({ weight: strength, left, right, closedLeft, closedRight, closedBead } = {}) {
      if (!binding || disposed) return;
      const next = clamp(strength);
      if (weight === 0 && next === 0) return; // Initial dry actor has no attached helper, draw or matrix work.
      weight = next;
      setSide('left', 'left', false, left);
      setSide('right', 'right', false, right);
      setSide('closedLeft', 'left', true, closedLeft);
      setSide('closedRight', 'right', true, closedRight);
      // The shader multiplies sustained closure by the cheek trail's shared bead opacity.
      setSide('closedBead', 'left', false, closedBead > 0 ? closedLeft : 0);
    },
    getState() { return { available: Boolean(binding) && !disposed, weight, ...amounts,
      closedBead: amounts.closedBead * this.beadOpacity, beadSide: 'left', visible: Object.values(amounts).some(value => value > 0) || trail.visible }; },
    dispose() {
      if (disposed) return;
      trail.dispose();
      disposed = true; weight = 0;
      for (const side of Object.keys(sides)) {
        amounts[side] = 0;
        const mesh = sides[side];
        if (!mesh) continue;
        mesh.visible = false; mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose();
        sides[side] = null;
      }
      binding = null; // Never dispose the actor's borrowed face, skeleton, material or pass uniforms.
    },
  };
}
