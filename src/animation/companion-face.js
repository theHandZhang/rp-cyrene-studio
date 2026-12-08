import { Float32BufferAttribute } from 'three';
import { createEyeEffectLayer, sweatAdapter } from './eye-effect-layer.js';
import { EXPRESSION_INTENSITIES, closedFace, resolveExpression, validExpressionIntensity } from './expression-selection.js';
import { verifiedMotions } from './companion-postures.js';
import { COMPANION_EYE_MORPHS, COMPANION_EXPRESSION_PROFILES, COMPANION_SWEAT_MORPH, MINI_CHEEK_PUFF, resolveCompanionExpressions } from './companion-expressions.js';
import { bindCompanionFaceRegions } from './companion-face-regions.js';

const WINKS = Object.freeze([
  Object.freeze({ id: 'wink_left', label: '左眼闭合', layer: 'eye', morph: 'ウィンク２' }),
  Object.freeze({ id: 'wink_right', label: '右眼闭合', layer: 'eye', morph: 'ｳｨﾝｸ２右' }),
]);
const unit = value => Math.max(0, Math.min(1, value));
const smoothstep = (lo, hi, value) => {
  const t = unit((value - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
};

function addMorph(mesh, name, build) {
  const index = mesh.morphTargetInfluences.length;
  for (const [kind, attributes] of Object.entries(mesh.geometry.morphAttributes)) {
    const attribute = build(kind, attributes);
    attribute.name = name;
    attributes.push(attribute);
  }
  mesh.morphTargetDictionary[name] = index;
  mesh.morphTargetInfluences.push(0);
  return index;
}

/** Smooth displacement of the character's left lower cheek and a small
 * opposite shift at the closed lips, shared across the matching face surfaces.
 */
function addMiniCheekPuff(meshes, morphs) {
  const counts = { '颜': 1405, '颜+': 1405, '口': 203, '舌': 94, '齿': 112 };
  const surfaces = Object.entries(counts).map(([name, count]) => meshes.filter(mesh =>
    mesh.isSkinnedMesh && mesh.material?.name === name && mesh.geometry?.morphTargetsRelative
    && mesh.geometry.attributes.position?.count === count
    && mesh.geometry.morphAttributes.position?.length
    && mesh.skeleton?.bones?.some(bone => bone.name === '頭' && bone.parent?.name === '首')));
  if (surfaces.some(matches => matches.length !== 1)) return;
  const [a, b] = surfaces.slice(0, 2).map(([mesh]) => mesh.geometry.attributes.position);
  for (let i = 0; i < a.count; i++) {
    if (Math.abs(a.getX(i) - b.getX(i)) + Math.abs(a.getY(i) - b.getY(i)) + Math.abs(a.getZ(i) - b.getZ(i)) > 1e-6)
      return;
  }
  morphs.set(MINI_CHEEK_PUFF, surfaces.map(([node], surface) => {
    const positions = node.geometry.attributes.position;
    const values = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
      const cheek = surface < 2 ? smoothstep(.018, .043, x) * (1 - smoothstep(.058, .077, x))
        * (1 - smoothstep(.009, .029, Math.abs(y - 1.207))) * smoothstep(.016, .043, z) : 0;
      const lips = (1 - smoothstep(.011, .026, Math.abs(x)))
        * (1 - smoothstep(.006, .020, Math.abs(y - 1.203))) * smoothstep(.034, .069, z);
      values[i * 3] = .0102 * cheek - .0017 * lips;
      values[i * 3 + 2] = .0036 * cheek;
    }
    const index = addMorph(node, MINI_CHEEK_PUFF, (kind, attributes) => {
      const { count, itemSize } = attributes[0];
      return new Float32BufferAttribute(kind === 'position' ? values : new Float32Array(count * itemSize), itemSize);
    });
    return { node, index };
  }));
}

/** The verified GLBs put the character's left eye at positive bind-space X.
 * Keep the original morph for any shared weight. Per-side deltas are needed
 * only when a blink, wink or an eye effect contributes unequally.
 */
function bindEyeMorph(rows, name) {
  const bindings = [];
  for (const { node, index } of rows) {
    const geometry = node.geometry;
    const positions = geometry?.attributes.position;
    const delta = geometry?.morphAttributes.position?.[index];
    if (!geometry?.morphTargetsRelative || !delta || !positions || delta.count !== positions.count)
      return null;
    const sides = [false, false];
    for (let i = 0; i < delta.count; i++) {
      if (delta.getX(i) || delta.getY(i) || delta.getZ(i)) sides[positions.getX(i) > 0 ? 0 : 1] = true;
    }
    bindings.push({ node, index, sides, positions });
  }
  if (!bindings.some(row => row.sides.some(Boolean))) return null;
  return bindings.map(({ node, index, sides, positions }) => {
    const leftOnly = sides[0] && !sides[1];
    const variants = sides.every(Boolean) ? ['left', 'right'].map((side, slot) =>
      addMorph(node, 'web:' + name + ':' + side, (_kind, attributes) => {
        const source = attributes[index];
        const values = new Float32Array(source.count * source.itemSize);
        for (let i = 0; i < source.count; i++) {
          if ((positions.getX(i) > 0 ? 0 : 1) !== slot) continue;
          for (let k = 0; k < source.itemSize; k++) values[i * source.itemSize + k] = source.getComponent(i, k);
        }
        return new Float32BufferAttribute(values, source.itemSize);
      })) : null;
    return { node, index, leftOnly, variants };
  });
}

export function createCompanionFace(root, manifest, earOptions = [], darkEyes) {
  const morphs = new Map(), meshes = [];
  root.traverse(node => {
    if (!node.morphTargetDictionary || !node.morphTargetInfluences) return;
    meshes.push(node);
    for (const [name, index] of Object.entries(node.morphTargetDictionary)) {
      if (!morphs.has(name)) morphs.set(name, []);
      morphs.get(name).push({ node, index });
    }
  });
  for (const expression of manifest.expressions) {
    for (const name of Object.keys(expression.weights)) if (!morphs.has(name)) throw new Error('伙伴原生表情缺失：' + name);
  }
  if (manifest.blink && !morphs.has(manifest.blink.morph)) throw new Error('伙伴原生眨眼缺失');
  const profile = COMPANION_EXPRESSION_PROFILES[manifest.id];
  const verified = Boolean(profile && profile.modelSha256 === manifest.modelSha256);
  if (verified && manifest.id === 'mini-cyrene') addMiniCheekPuff(meshes, morphs);
  const eyes = new Map();
  function bindEye(name) {
    const rows = morphs.get(name);
    const binding = rows && bindEyeMorph(rows, name);
    if (binding) eyes.set(name, binding);
  }
  const effectMorphs = Object.values(COMPANION_EYE_MORPHS);
  if (verified) effectMorphs.forEach(bindEye);
  const expressionSet = resolveCompanionExpressions(manifest, morphs.keys(), eyes.keys());
  const eyeMorphs = new Set(expressionSet.eyeMorphs);
  for (const name of eyeMorphs) if (!morphs.has(name)) throw new Error('伙伴眼部表情缺失：' + name);
  if (verified) {
    for (const name of eyeMorphs) if (!effectMorphs.includes(name)) bindEye(name);
  }
  const winks = verified && [...eyeMorphs].every(name => eyes.has(name))
    && WINKS.every(row => morphs.has(row.morph) && !expressionSet.expressions.some(e => e.id === row.id))
    ? WINKS : [];
  const expressions = new Map(expressionSet.expressions.map(e => [e.id, e]));
  const options = expressionSet.expressions.map(({ id, label, category, description, authored, blocksEyeOverlay, autoEffects }) => ({
    id, label, ...(authored ? { category, description, authored: true } : {}),
    ...(blocksEyeOverlay || (winks.length && id === 'wink') ? { blocksEyeOverlay: true } : {}),
    ...(autoEffects ? { autoEffects: Object.freeze(Object.keys(autoEffects).filter(effect => autoEffects[effect] > 0)) } : {}),
  }));
  for (const { id, label, layer } of winks) options.push({ id, label, layer, category: 'local' });
  const regions = bindCompanionFaceRegions({ manifest, morphs, meshes, eyeMorphs, addMorph });
  options.push(...regions.options, ...earOptions);
  const controlled = new Set(expressionSet.expressions.flatMap(e => Object.keys(e.weights)));
  if (manifest.blink) controlled.add(manifest.blink.morph);
  for (const recipe of regions.weights.values()) for (const name of Object.keys(recipe)) controlled.add(name);
  const hasSweat = verified && morphs.has(COMPANION_SWEAT_MORPH);
  if (hasSweat) controlled.delete(COMPANION_SWEAT_MORPH);
  const diagnosticMorphs = [...controlled, ...winks.map(row => row.morph), ...(hasSweat ? [COMPANION_SWEAT_MORPH] : [])];
  const current = Object.fromEntries([...controlled].map(name => [name, 0]));
  const held = { wink_left: 0, wink_right: 0 };
  const autoWeights = { tears: 0, stars: 0, hearts: 0, baseExpression: 'neutral' };
  const morphAdapters = Object.fromEntries(
    Object.entries(COMPANION_EYE_MORPHS).filter(([, name]) => eyes.has(name)).map(([id, name]) => [id, {
      autoWeight: pose => pose[id],
      update: ({ left, right, closedLeft = 0, closedRight = 0 }) =>
        writeEyes(name, unit(left + closedLeft), unit(right + closedRight)),
    }]),
  );
  const morphEffectIds = Object.keys(morphAdapters);
  const eyeEffects = createEyeEffectLayer({
    ...morphAdapters,
    ...(verified && darkEyes ? { darkEyes } : {}),
    ...(hasSweat ? { sweat: sweatAdapter(manifest.id, weight => write(COMPANION_SWEAT_MORPH, weight)) } : {}),
  });
  const blinkMorph = manifest.blink?.morph;
  let requested = 'neutral', selection = resolveExpression(requested, options), effective = requested;
  const intensityAvailable = verifiedMotions(manifest);
  let intensity = 'normal';
  let autoBlink = true, blinkClock = 0, blinkTime = -1, nextBlink = 3.2, blinkWeight = 0, blinkDurationScale = 1;
  let closedWeight = 0, sustainedClosure = 0, openness = { left: 1, right: 1, closedLeft: 0, closedRight: 0, unblinkedLeft: 1, unblinkedRight: 1 }, disposed = false;

  function write(name, value) {
    for (const { node, index } of morphs.get(name)) node.morphTargetInfluences[index] = value;
  }
  function writeEyes(name, left, right) {
    if (!eyes.has(name)) {
      write(name, right);
      return;
    }
    const shared = Math.min(left, right);
    for (const { node, index, leftOnly, variants } of eyes.get(name)) {
      const weights = node.morphTargetInfluences;
      weights[index] = variants ? shared : leftOnly ? left : right;
      if (variants) {
        weights[variants[0]] = left - shared;
        weights[variants[1]] = right - shared;
      }
    }
  }
  function sampleBlink(step, elapsed, expression, factor) {
    const targetScale = expressionSet.diagnostics.enabled.includes(expression.id) ? expression.blinkDurationScale : 1;
    blinkDurationScale += (targetScale - blinkDurationScale) * factor;
    if (!autoBlink || !manifest.blink || expression.suppressBlink) {
      blinkTime = -1; blinkWeight = 0; blinkClock = 0;
      return;
    }
    const blinkStep = step / blinkDurationScale;
    blinkClock += blinkStep;
    if (blinkTime < 0 && blinkClock >= nextBlink) {
      blinkTime = 0; blinkClock = 0;
      nextBlink = 3.2 + (Math.sin(elapsed * 7.3) + 1) * .65;
    }
    if (blinkTime >= 0) {
      blinkTime += blinkStep;
      const t = blinkTime / manifest.blink.duration;
      blinkWeight = t < 1 ? Math.sin(Math.PI * t) ** 2 : 0;
      if (t >= 1) blinkTime = -1;
    }
  }
  function syncEyeEffects() {
    eyeEffects.update(autoWeights, openness);
  }
  function update(step, elapsed) {
    const expression = expressions.get(selection.base);
    const factor = Math.min(1, step / .16);
    let settled = true;
    function approach(value, target, exactEndpoint = false) {
      const next = value + (target - value) * factor;
      if (Math.abs(target - next) > 1e-5) settled = false;
      else if (exactEndpoint) return target;
      return next;
    }
    const brow = regions.weights.get(selection.brow), mouth = regions.weights.get(selection.mouth);
    const strength = EXPRESSION_INTENSITIES[intensity], neutral = expressions.get('neutral').weights;
    for (const name of controlled) {
      const layer = regions.channels.get(name);
      const target = (layer === 'brow' && brow) || (layer === 'mouth' && mouth) || expression.weights;
      const value = target[name] ?? 0, rest = neutral[name] ?? 0;
      const weight = strength === 1 ? value : rest + (value - rest) * strength;
      current[name] = approach(current[name], weight);
    }
    for (const { id } of winks) held[id] = approach(held[id], Number(selection.eye === id));
    for (const id of morphEffectIds) autoWeights[id] = approach(autoWeights[id], expression.autoEffects?.[id] ?? 0);
    if (step > 0) autoWeights.baseExpression = selection.base;
    closedWeight = approach(closedWeight, Number(closedFace(selection.base) || expression.blocksEyeOverlay === true));
    // Only a sustained lid or an explicitly compatible eye glyph keeps tears.
    // Flustered, squeeze_eyes and passing blinks still mask eye effects.
    sustainedClosure = approach(sustainedClosure, Number(closedFace(selection.base) || expression.closedTears === true), true);
    effective = settled ? requested : null;
    sampleBlink(step, elapsed, expression, factor);
    const left = held.wink_left, right = held.wink_right, open = 1 - blinkWeight;
    const legacyWinkLeft = (current['ウィンク２'] ?? 0) * (1 - left);
    const unblinkedLeft = unit((1 - closedWeight) * (1 - left) * (1 - legacyWinkLeft));
    const unblinkedRight = unit((1 - closedWeight) * (1 - right));
    openness = {
      left: unblinkedLeft * open, right: unblinkedRight * open, unblinkedLeft, unblinkedRight,
      closedLeft: unit(sustainedClosure + (1 - closedWeight) * (1 - (1 - left) * (1 - legacyWinkLeft))),
      closedRight: unit(sustainedClosure + (1 - closedWeight) * right),
    };

    for (const name of controlled) {
      // Winks have one-sided native deltas. Their legacy recipe and held
      // overlay are combined below so crossing between the two stays smooth.
      if (winks.some(row => row.morph === name)) continue;
      const base = current[name];
      if (name === blinkMorph) {
        const common = base + (1 - base) * blinkWeight;
        writeEyes(name, common * (1 - left), common * (1 - right));
      } else if (eyeMorphs.has(name)) {
        const weight = base * open;
        writeEyes(name, weight * (1 - left), weight * (1 - right));
      } else write(name, base);
    }
    for (const { id, morph } of winks) {
      const own = held[id], opposite = id === 'wink_left' ? right : left;
      write(morph, own + (1 - own) * (1 - opposite) * (current[morph] ?? 0) * open);
    }
    syncEyeEffects();
  }

  function select(value, mode) {
    if (disposed || !validExpressionIntensity(mode) || (mode === 'subtle' && !intensityAvailable)) return false;
    try { selection = resolveExpression(value, options, mode); } catch { return false; }
    if (mode !== intensity) effective = null;
    requested = value; intensity = mode;
    return true;
  }
  return {
    update, syncEyeEffects, intensityAvailable,
    resetForCapture() {
      if (disposed) return false;
      select('neutral', 'normal');
      autoBlink = false;
      blinkClock = blinkWeight = closedWeight = sustainedClosure = 0;
      blinkTime = -1; nextBlink = 3.2; blinkDurationScale = 1;
      for (const name of controlled) current[name] = 0;
      held.wink_left = held.wink_right = 0;
      for (const id of morphEffectIds) autoWeights[id] = 0;
      autoWeights.baseExpression = 'neutral';
      eyeEffects.resetForCapture();
      // Also clear the split, one-sided morphs without touching unrelated mesh channels.
      update(0, 0);
      return true;
    },
    get selection() { return selection; },
    setExpression: (value, mode = intensity) => select(value, mode),
    setExpressionIntensity: mode => select(requested, mode),
    setAutoBlink(value) {
      if (disposed || typeof value !== 'boolean') return false;
      autoBlink = value;
      return true;
    },
    setEyeEffects: value => eyeEffects.set(value),
    getState({ diagnostics }) {
      return {
        expression: requested, baseExpression: selection.base, expressionLayers: selection, eyeOverlay: selection.eye,
        expressionIntensity: intensity, intensity: EXPRESSION_INTENSITIES[intensity],
        effectiveExpression: effective, transitioning: effective !== requested, autoBlink, blinkWeight,
        expressions: options.map(row => ({ ...row })),
        expressionProfile: { ...expressionSet.diagnostics, enabled: [...expressionSet.diagnostics.enabled],
          unavailable: expressionSet.diagnostics.unavailable.map(row => ({ ...row, missing: [...row.missing] })) },
        eyeEffectIds: eyeEffects.ids, eyeEffects: eyeEffects.getState(), ...(verified ? { eyeOpenness: { ...openness } } : {}),
        blinkTimeScale: 1 / blinkDurationScale, meshCount: meshes.length,
        ...(diagnostics ? {
          morphValues: Object.fromEntries(diagnosticMorphs.map(name => {
            const [{ node, index }] = morphs.get(name);
            return [name, node.morphTargetInfluences[index]];
          })),
        } : {}),
      };
    },
    dispose() { disposed = true; eyeEffects.dispose(); },
  };
}
