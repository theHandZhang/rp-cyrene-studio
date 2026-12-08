import { BufferAttribute, Triangle, Vector2, Vector3, Vector4 } from 'three';
import { rawIndexIslands } from './avatar-render-geometry.js';
import { FRONTLIT_DETAIL_MODEL } from './cyrene-frontlit-details.js';

const check = (condition, reason) => { if (!condition) throw new Error('Iris binding: ' + reason); };
const adultFace = 'WEB__Cyrene_00_Mat_Face';
const irisBones = { eyeEnd_L: 'eye_L', eyeEnd_R: 'eye_R', eyeEnd_01_L: 'eyeEnd_L', eyeEnd_01_R: 'eyeEnd_R' };
const partnerBones = { '左目先': '左目', '右目先': '右目', '頭': '首' };
const irisAtlas = {
  cyrene: [.0175628662, .7265625, .2431640625, .9806518555],
  'mini-cyrene': [.005532, .689493, .24909401, .99210901],
  mem: [.096534, .27118998, .216371, .41296399],
};

function geometryOf(mesh, count, triangles) {
  const g = mesh?.geometry, a = g?.attributes;
  check(mesh?.isSkinnedMesh && !Array.isArray(mesh.material) && g.groups.length === 0
    && g.drawRange.start === 0 && (g.drawRange.count === Infinity || g.drawRange.count === triangles * 3)
    && a.position?.count === count && a.position.itemSize === 3 && a.uv?.itemSize === 2 && a.uv.count === count
    && a.skinIndex?.itemSize === 4 && a.skinIndex.count === count && a.skinWeight?.itemSize === 4 && a.skinWeight.count === count
    && g.index?.count === triangles * 3 && g.index.itemSize === 1 && !g.index.normalized, 'primitive dimensions');
  for (let i = 0; i < g.index.count; i++) {
    const v = g.index.getX(i);
    check(Number.isInteger(v) && v >= 0 && v < count, 'triangle index');
  }
  return g;
}

function surface(mesh, triangles, boneName, parents, side) {
  const { attributes, index } = mesh.geometry;
  const indices = triangles.flatMap(t => [index.getX(t * 3), index.getX(t * 3 + 1), index.getX(t * 3 + 2)]);
  const vertices = [...new Set(indices)];
  for (const v of vertices) {
    check(side * attributes.position.getX(v) > 0, 'bind side');
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const w = attributes.skinWeight.getComponent(v, k);
      check(Number.isFinite(w) && w >= 0, 'skin weight'); sum += w;
      if (!w) continue;
      const bone = mesh.skeleton.bones[attributes.skinIndex.getComponent(v, k)];
      check(bone?.name === boneName && bone.parent?.name === parents[boneName], 'skin ancestry');
    }
    check(Math.abs(sum - 1) < .0001, 'skin normalization');
  }
  return { mesh, vertices, indices, side };
}

// Map each separate catchlight onto its own underlying iris in bind-local XY.
// Fading towards the actual texel keeps the painted iris under the glint.
// This lookup never moves the catchlight or changes its alpha/depth.
function uvUnderGlint(mesh, v, irises) {
  const p = mesh.geometry.attributes.position;
  const sample = new Vector3(p.getX(v), p.getY(v), 0);
  const triangle = new Triangle(), hit = new Vector3(), bary = new Vector3();
  const uv = new Vector2(); let nearest = Infinity;
  for (const iris of irises) {
    const { position, uv: atlas } = iris.mesh.geometry.attributes;
    for (let i = 0; i < iris.indices.length; i += 3) {
      const a = iris.indices[i], b = iris.indices[i + 1], c = iris.indices[i + 2];
      triangle.a.set(position.getX(a), position.getY(a), 0);
      triangle.b.set(position.getX(b), position.getY(b), 0);
      triangle.c.set(position.getX(c), position.getY(c), 0);
      triangle.closestPointToPoint(sample, hit);
      const distance = hit.distanceToSquared(sample);
      if (distance >= nearest || !triangle.getBarycoord(hit, bary)) continue;
      nearest = distance;
      uv.set(atlas.getX(a)*bary.x + atlas.getX(b)*bary.y + atlas.getX(c)*bary.z,
        atlas.getY(a)*bary.x + atlas.getY(b)*bary.y + atlas.getY(c)*bary.z);
    }
  }
  check(Number.isFinite(nearest), 'catchlight underlay');
  return uv;
}

function pack(id, irises, glints) {
  const [u0, v0, u1, v1] = irisAtlas[id];
  const atlas = new Vector4(u0, v0, u1 - u0, v1 - v0);
  const attributes = new Map();
  function fill(part, glint) {
    const { mesh, vertices, side } = part, uv = mesh.geometry.attributes.uv;
    if (!attributes.has(mesh)) attributes.set(mesh, new BufferAttribute(new Float32Array(uv.count * 4), 4));
    const attribute = attributes.get(mesh);
    const own = irises.filter(iris => iris.side === side);
    for (const v of vertices) {
      const point = glint ? uvUnderGlint(mesh, v, own) : new Vector2(uv.getX(v), uv.getY(v));
      const u = (point.x - u0) / atlas.z, t = (point.y - v0) / atlas.w;
      check(u >= -.0001 && u <= 1.0001 && t >= -.0001 && t <= 1.0001, 'iris UV chart');
      attribute.setXYZW(v, u, t, side, Number(glint));
    }
  }
  irises.forEach(part => fill(part, false)); glints.forEach(part => fill(part, true));
  return { attributes, atlas };
}

export function buildAdultIris({ mesh, modelIdentity, frontlitDetails }) {
  const assoc = modelIdentity.parserAssociations?.get(mesh), doc = modelIdentity.modelJson;
  check(modelIdentity.modelSha256 === FRONTLIT_DETAIL_MODEL && frontlitDetails?.enabled && frontlitDetails.kind === 'face'
    && mesh.material?.name === adultFace && assoc?.meshes === 1 && assoc.primitives === 1
    && doc?.meshes?.[1]?.name === 'Face' && doc.meshes[1].primitives[1].material === 5
    && doc.materials[5].name === adultFace, 'Face source, topology and UV fingerprints');
  const g = geometryOf(mesh, 3172, 4248), irises = [], glints = [];
  const parts = rawIndexIslands(g.index, 3172);
  check(parts.length === 97, 'Face island count');
  for (const triangles of parts) {
    const first = triangles[0];
    const iris = (first >= 2636 && first < 2726) || (first >= 3728 && first < 3818);
    const glint = first === 4188 || first === 4218;
    if (!iris && !glint) continue;
    const side = first < 2726 || first === 4188 ? 1 : -1;
    const boneName = (glint ? 'eyeEnd_01_' : 'eyeEnd_') + (side === 1 ? 'L' : 'R');
    check(triangles.every((t, offset) => t === first + offset), 'mixed Face island');
    (glint ? glints : irises).push(surface(mesh, triangles, boneName, irisBones, side));
  }
  for (const side of [1, -1]) {
    const count = parts => parts.filter(p => p.side === side).reduce((n, p) => n + p.indices.length / 3, 0);
    check(count(irises) === 90 && count(glints) === 12, 'iris/catchlight triangle counts');
  }
  return pack('cyrene', irises, glints);
}

/** The loader has checked the model bytes and PMX sidecar against independent pins.
 * Its bindings match the loader's mesh, primitive and original material objects. */
export function buildCompanionIris(id, bindings) {
  check(id === 'mini-cyrene' || id === 'mem', 'unknown companion');
  const mini = id === 'mini-cyrene';
  function bind(name, slot, vertices, triangles) {
    const rows = bindings.filter(b => b.record.materialName === name);
    const row = rows[0];
    check(rows.length === 1 && row.mesh.material === row.sourceMaterial && row.sourceMaterial.name === name
      && row.record.mesh === 0 && row.record.primitive === slot && row.record.material === slot
      && row.record.vertexCount === vertices && row.sourceMaterial.map?.isTexture, 'companion material ' + name);
    const g = geometryOf(row.mesh, vertices, triangles);
    const parts = rawIndexIslands(g.index, vertices);
    check(parts.length === 2, 'companion eye islands');
    const result = parts.map(t => {
      const side = Math.sign(g.attributes.position.getX(g.index.getX(t[0] * 3)));
      const bone = name === '目影' ? '頭' : side === 1 ? '左目先' : '右目先';
      const part = surface(row.mesh, t, bone, partnerBones, side);
      check(part.vertices.length === vertices / 2 && t.length === triangles / 2, 'companion eye halves');
      return part;
    });
    check(result[0].side === -result[1].side, 'companion eye side pair');
    return { parts: result, material: row.sourceMaterial };
  }
  const iris = bind('目', mini ? 7 : 10, mini ? 122 : 50, mini ? 200 : 48);
  const glint = mini ? bind('目光', 8, 34, 32) : null;
  const shadow = mini ? bind('目影', 35, 64, 60) : null;
  check(!mini || (glint.material.map === iris.material.map && shadow.material.transparent
    && Math.abs(shadow.material.opacity - .3) < 1e-6), 'companion catchlight atlas or shadow opacity');
  return { ...pack(id, iris.parts, glint?.parts ?? []), shadow: shadow?.material };
}
