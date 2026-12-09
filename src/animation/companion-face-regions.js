import { MEM_GRIN_WEIGHT, MINI_CHEEK_PUFF } from './companion-expressions.js';
import { CYRENE_FACE_REGION_OPTIONS, FACE_REGION_OPTIONS } from './expression-selection.js';
import { verifiedMotions } from './companion-postures.js';

// PMX panels 1 and 3, audited against both exports. Panel 2 belongs to the
// eyelid controller; panel 4 (including Mem's sweat) stays with effects/base.
const browMorphs = new Set('怒り 怒り右 真面目 困る 手前 手前2 やっかい 下 上 悲しい'.split(' '));
const mouthMorphs = new Set(('あ い う え お ん ムッ 怒った 怒った2 口 口角下げ 口角上げ い2 え2 口下 大口 お2 口横缩げ 倒ω 痛み 痛み2 痛み3 口横缩げ2 ' +
  'にやり にやり２ にやり３ ワ2 ワ1 ワ ∧ 口角下げ2 口上 口横広げ 心配する 心配する2 え3 えー').split(' '));
mouthMorphs.add(MINI_CHEEK_PUFF);
const memRaisedBrow = 'web:mem-raised-brow';
const smirk = 'web:companion-smirk';
const miniClench = 'web:mini-clench';
browMorphs.add(memRaisedBrow);

const surfaces = {
  'mini-cyrene': { brow: { '眉': 48, '颜': 1405, '颜+': 1405 },
    mouth: { '颜': 1405, '颜+': 1405, '口': 203, '齿': 112, '舌': 94 } },
  mem: { brow: { '眉睫': 290 }, mouth: { '颜': 1149, '嘴唇': 60, '口腔': 95, '齿': 120, '舌': 78 } },
};
const recipes = {
  brow_soft: { '困る': .16, '上': .18 }, brow_worried: { '悲しい': .85, '困る': .12 },
  brow_furrowed: { '怒り': .70 }, brow_raised: { '上': .88 },
  mouth_smile: { '口角上げ': .64, 'にやり３': .16 }, mouth_open: { 'あ': .58 },
  mouth_o: { 'お': .83, '口横缩げ': .42 }, mouth_tight: { 'ムッ': .80, '口角下げ': .20 },
  mouth_pout: { 'ムッ': .60, '口横缩げ': .68, '倒ω': .33 }, mouth_frown: { '口角下げ': .70, '心配する': .16 },
  mouth_grin: { 'ワ1': 1 }, mouth_smirk: { 'にやり': 1 },
  brow_knitted: { '困る': .93, 'やっかい': .57, '下': .94, '真面目': .56 },
  mouth_clenched: { '口角下げ': .56, 'ムッ': .10, '口横広げ': .15 },
};

function surfaceRig(meshes, expected) {
  const result = [];
  for (const [material, count] of Object.entries(expected)) {
    const matches = meshes.filter(node => node.material?.name === material);
    const [node] = matches;
    if (matches.length !== 1 || !node.isSkinnedMesh || !node.geometry.morphTargetsRelative
      || node.geometry.attributes.position?.count !== count
      || !node.skeleton?.bones.some(b => b.name === '頭' && b.parent?.name === '首')) return null;
    result.push(node);
  }
  return result;
}
const deltaFor = (node, name) => node.geometry.morphAttributes.position?.[node.morphTargetDictionary[name]];
const moved = (delta, i) => delta.getX(i) !== 0 || delta.getY(i) !== 0 || delta.getZ(i) !== 0;

// Only the 26 source brow vertices of the verified combined brow/lash mesh
// move in 上. Publish a single semantic preset, with no arbitrary side control.
function bindMemBrow(node, addMorph, morphs) {
  const positions = node.geometry.attributes.position, source = deltaFor(node, '上'), blink = deltaFor(node, 'まばたき');
  if (morphs.has(memRaisedBrow) || source?.count !== positions.count || blink?.count !== positions.count) return false;
  const right = new Set();
  let left = 0;
  for (let i = 0; i < positions.count; i++) {
    if (!moved(source, i)) continue;
    if (moved(blink, i) || !positions.getX(i)) return false;
    if (positions.getX(i) < 0) right.add(i);
    else left++;
  }
  if (left !== 13 || right.size !== 13) return false;
  const index = addMorph(node, memRaisedBrow, (_kind, attributes) => {
    const original = attributes[node.morphTargetDictionary['上']];
    const values = new Float32Array(original.count * original.itemSize);
    for (const i of right) for (let k = 0; k < original.itemSize; k++) values[i * original.itemSize + k] = original.getComponent(i, k);
    return new original.constructor(values, original.itemSize);
  });
  morphs.set(memRaisedBrow, [{ node, index }]);
  return true;
}

// Both native にやり targets raise the two corners equally. Use the same
// continuous bind-space mask on the skin, lip and cavity to keep seams closed.
// The unmodified, symmetric target remains available for the smug base face.
function bindSmirk(rig, addMorph, morphs) {
  const surfaces = rig.filter(node => !['齿', '舌'].includes(node.material.name));
  if (morphs.has(smirk) || !surfaces.every(node => {
    const delta = deltaFor(node, 'にやり'), positions = node.geometry.attributes.position;
    let left = false, right = false;
    for (let i = 0; i < delta.count; i++) {
      if (!moved(delta, i)) continue;
      if (positions.getX(i) > 0) left = true;
      if (positions.getX(i) < 0) right = true;
    }
    return left && right;
  })) return false;
  morphs.set(smirk, surfaces.map(node => {
    const positions = node.geometry.attributes.position;
    const index = addMorph(node, smirk, (_kind, attributes) => {
      const source = attributes[node.morphTargetDictionary['にやり']];
      const values = new Float32Array(source.count * source.itemSize);
      for (let i = 0; i < source.count; i++) {
        // Lip corners sit at ±10–14 mm. Positive X is the character's left.
        const t = Math.max(0, Math.min(1, .5 + positions.getX(i) / .020));
        const weight = t * t * (3 - 2 * t);
        for (let k = 0; k < source.itemSize; k++) values[i * source.itemSize + k] = source.getComponent(i, k) * weight;
      }
      return new source.constructor(values, source.itemSize);
    });
    return { node, index };
  }));
  return true;
}

// 怒った has no teeth or tongue displacement. Mask the matching skin and
// cavity deltas in bind space, keeping the centre shut and lifting the corners.
function bindMiniClench(rig, addMorph, morphs) {
  const lips = rig.filter(node => !['齿', '舌'].includes(node.material.name));
  if (morphs.has(miniClench) || !lips.every(node => {
    const index = node.morphTargetDictionary['怒った'];
    return Object.values(node.geometry.morphAttributes).every(attributes =>
      attributes[index]?.itemSize === 3 && attributes[index].count === node.geometry.attributes.position.count)
      && deltaFor(node, '怒った')?.array.some(value => value !== 0);
  })) return false;
  morphs.set(miniClench, lips.map(node => {
    const positions = node.geometry.attributes.position;
    const index = addMorph(node, miniClench, (kind, attributes) => {
      const source = attributes[node.morphTargetDictionary['怒った']];
      const values = new Float32Array(source.count * 3);
      for (let i = 0; i < source.count; i++) {
        const mm = Math.abs(positions.getX(i)) * 1000;
        const t = Math.min(1, Math.max(0, (mm - 1.4) / (8.5 - 1.4)));
        const opening = t * t * (3 - 2 * t);
        for (let k = 0; k < 3; k++) values[3 * i + k] = source.getComponent(i, k) * (.26 * opening);
        if (kind === 'position' && source.getY(i) !== 0)
          values[3 * i + 1] += .00068 * opening * (1 - Math.min(1, Math.max(0, (mm - 6) / 4)));
      }
      return new source.constructor(values, 3);
    });
    return { node, index };
  }));
  return true;
}

export function bindCompanionFaceRegions({ manifest, morphs, meshes, eyeMorphs, addMorph }) {
  const options = [], weights = new Map(), channels = new Map();
  if (!Object.hasOwn(surfaces, manifest.id) || !verifiedMotions(manifest)) return { options, weights, channels };
  const mini = manifest.id === 'mini-cyrene';
  const brow = surfaceRig(meshes, surfaces[manifest.id].brow), mouth = surfaceRig(meshes, surfaces[manifest.id].mouth);
  const cocked = mini ? { '怒り右': .78, '上': .20 }
    : brow && bindMemBrow(brow[0], addMorph, morphs) ? { [memRaisedBrow]: 1, '困る': .12 } : null;
  for (const name of morphs.keys()) {
    if (eyeMorphs.has(name) || name === manifest.blink?.morph) continue;
    if (browMorphs.has(name)) channels.set(name, 'brow');
    if (mouthMorphs.has(name)) channels.set(name, 'mouth');
  }
  for (const option of mini ? CYRENE_FACE_REGION_OPTIONS : FACE_REGION_OPTIONS) {
    const { id, layer } = option;
    const recipe = id === 'brow_cocked' ? cocked : id === 'mouth_grin' && !mini ? { 'ワ1': MEM_GRIN_WEIGHT } : recipes[id];
    const rig = layer === 'mouth' ? mouth : brow;
    if (!rig || !recipe || manifest.expressions.some(row => row.id === id)) continue;
    // A GLB lists zero targets on unrelated primitives. The visible primary
    // surface must actually have the named displacement with the right topology.
    if (!Object.keys(recipe).every(name => {
      return channels.get(name) === layer && rig.every(node => {
        const delta = deltaFor(node, name);
        return delta?.itemSize === 3 && delta.count === node.geometry.attributes.position.count
          && (id !== 'mouth_grin' || delta.array.some(v => v !== 0));
      }) && deltaFor(rig[0], name).array.some(v => v !== 0);
    })) continue;
    let weightsForOption = recipe;
    if (id === 'mouth_smirk') {
      if (!bindSmirk(rig, addMorph, morphs)) continue;
      channels.set(smirk, layer);
      weightsForOption = { [smirk]: 1 };
    } else if (id === 'mouth_clenched') {
      if (channels.get('怒った') !== layer || !bindMiniClench(rig, addMorph, morphs)) continue;
      channels.set(miniClench, layer);
      weightsForOption = { ...recipe, [miniClench]: 1 };
    }
    options.push(option);
    weights.set(id, weightsForOption);
  }
  return { options, weights, channels };
}
