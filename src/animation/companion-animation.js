import * as THREE from 'three';
import { createCompanionFace } from './companion-face.js';
import { companionPostures } from './companion-postures.js';
import { createMemEarAttitude } from './mem-ear-attitude.js';

/** Bind only finite, explicitly named bone TRS from a source-derived sidecar. */
export function bindCompanionMotions(root, library, modelSha256) {
  if (!library || library.schemaVersion !== 1 || library.modelSha256 !== modelSha256 || !Array.isArray(library.clips) || !library.clips.length) throw new Error('伙伴动作库与模型不匹配');
  const bones = new Map();
  root.traverse(node => {
    if (!node.isBone) return;
    const name = typeof node.userData.name === 'string' && node.userData.name ? node.userData.name : node.name;
    if (bones.has(name)) throw new Error(`伙伴骨名重复：${name}`);
    bones.set(name, node);
  });
  const names = new Set();
  return library.clips.map(source => {
    if (typeof source.name !== 'string' || !source.name || names.has(source.name) || !Number.isFinite(source.duration) || source.duration <= 0 || !Array.isArray(source.tracks) || !source.tracks.length) throw new Error('伙伴动作定义无效');
    names.add(source.name);
    const targets = new Set();
    const tracks = source.tracks.map(row => {
      const node = bones.get(row.bone);
      const size = row.property === 'quaternion' ? 4 : 3;
      const key = `${row.bone}:${row.property}`;
      if (!node || !['position', 'quaternion', 'scale'].includes(row.property) || targets.has(key)) throw new Error(`伙伴动作目标无效：${key}`);
      targets.add(key);
      if (!Array.isArray(row.times) || !row.times.length || !Array.isArray(row.values) || row.values.length !== row.times.length * size || !row.values.every(Number.isFinite)
        || row.times.some((t, i) => !Number.isFinite(t) || t < 0 || t > source.duration + 1e-5 || (i > 0 && t <= row.times[i - 1]))) throw new Error(`伙伴动作采样无效：${key}`);
      const values = [...row.values];
      if (size === 4) {
        for (let i = 0; i < values.length; i += 4) {
          const length = Math.hypot(...values.slice(i, i + 4));
          if (length < 1e-6) throw new Error(`伙伴旋转为零：${key}`);
          for (let j = 0; j < 4; j++) values[i + j] /= length;
        }
      }
      const Track = size === 4 ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
      // UUID binding avoids PMX Japanese punctuation being interpreted as paths.
      return new Track(`${node.uuid}.${row.property}`, row.times, values);
    });
    return new THREE.AnimationClip(source.name, source.duration, tracks);
  });
}

/** Independent body mixer and PMX morph layer. Playback and capture variants
 * share a normalized crossfade without restarting the face or blink clocks.
 */
export function createCompanionAnimator(root, clips, manifest, darkEyes, extraClips = []) {
  const postures = companionPostures(root, clips, manifest, extraClips);
  const ears = createMemEarAttitude(root, manifest, postures);
  const face = createCompanionFace(root, manifest, ears?.options, darkEyes);
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map();
  for (const { definition, clip, sample } of postures) {
    actions.set(definition.id, { definition, action: mixer.clipAction(clip), sampled: false });
    if (sample) actions.set(definition.id + ':sample', { definition, action: mixer.clipAction(sample), sampled: true });
  }
  let actionKey = null, active = null, disposed = false, elapsed = 0, actionCount = 0, blend = null;
  const actionWeights = new Map([...actions.keys()].map(id => [id, 0]));
  function setAction(id, sample = false) {
    if (disposed || typeof id !== 'string' || !postures.some(row => row.definition.id === id)) return false;
    const key = sample ? id + ':sample' : id;
    const target = actions.get(key);
    if (!target) return false;
    if (key === actionKey) return true;
    const initial = actionKey === null;
    const weight = actionWeights.get(key);
    // A finished one-shot is still fading out briefly. Do not revive its paused
    // endpoint or reset it while it contributes; it becomes selectable at zero.
    if (!initial && weight > 0 && target.action.paused) return false;
    active = target;
    const { action } = target;
    if (initial || weight === 0) action.reset();
    action.setEffectiveTimeScale(1).setEffectiveWeight(initial ? 1 : weight);
    const loop = target.sampled || target.definition.loop;
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.play();
    // Three.fadeOut starts at 1 even if a previous fadeIn is only at .25.
    // Snapshot the actual normalized mixture instead; rapid requests stay continuous.
    if (initial) actionWeights.set(key, 1);
    else blend = { from: new Map(actionWeights), target: key, elapsed: 0 };
    actionKey = key;
    actionCount++;
    return true;
  }
  function updateBlend(dt) {
    if (!blend) return;
    blend.elapsed = Math.min(.2, blend.elapsed + dt);
    const t = blend.elapsed / .2;
    for (const [id, row] of actions) {
      const weight = (blend.from.get(id) ?? 0) * (1 - t) + (id === blend.target ? t : 0);
      actionWeights.set(id, weight);
      if (weight > 0 || id === blend.target) {
        row.action.enabled = true;
        row.action.setEffectiveWeight(weight);
      } else row.action.stop();
    }
    if (t === 1) blend = null;
  }
  const finished = event => { if (event.action === active?.action) setAction('idle'); };
  mixer.addEventListener('finished', finished);
  setAction('idle');
  mixer.update(0);
  const sampleBones = [];
  const important = new Set(['センター', 'グルーブ', '腰', '上半身', '上半身1', '上半身2', '首', '頭', '左腕', '右腕', '左ひじ', '右ひじ', '左手首', '右手首', '左足D', '右足D']);
  root.traverse(node => { if (node.isBone && important.has(node.name)) sampleBones.push(node); });
  if (!sampleBones.length) root.traverse(node => { if (node.isBone && sampleBones.length < 12) sampleBones.push(node); });
  return {
    resetForCapture() {
      if (disposed) return false;
      ears?.resetForCapture();
      mixer.stopAllAction();
      elapsed = mixer.time = actionCount = 0;
      actionKey = active = blend = null;
      for (const key of actionWeights.keys()) actionWeights.set(key, 0);
      setAction('idle');
      mixer.update(0);
      face.resetForCapture();
      return true;
    },
    update(dt) {
      if (disposed) return;
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(dt, .1)) : 0;
      // Three can skip writing an unchanged action sample. Always give the
      // mixer its exact native quaternions back, including on a paused redraw.
      ears?.restore();
      if (step === 0) {
        face.syncEyeEffects();
      } else {
        elapsed += step; updateBlend(step); mixer.update(step); face.update(step, elapsed);
      }
      ears?.update(step);
    },
    setExpression(value, mode) {
      if (!face.setExpression(value, mode)) return false;
      ears?.select(face.selection.ears);
      return true;
    },
    setExpressionIntensity: face.setExpressionIntensity,
    intensityAvailable: face.intensityAvailable,
    setAction,
    setAutoBlink: face.setAutoBlink,
    setEyeEffects: face.setEyeEffects,
    getState({ diagnostics = true } = {}) {
      const weights = Object.fromEntries(postures.map(({ definition }) => [definition.id, 0]));
      for (const [key, row] of actions) weights[row.definition.id] += actionWeights.get(key);
      const sampleTime = active.sampled ? active.definition.sampleTime : active.definition.sourceSampleTime;
      return { ...face.getState({ diagnostics }),
        ...(ears?.transitioning ? { transitioning: true, effectiveExpression: null } : {}),
        action: active.definition.id, actionTime: sampleTime ?? active.action.time, actionSampleTime: sampleTime ?? null,
        actionSample: active.sampled, actionCount, elapsed,
        actionWeights: weights, actionTransitioning: blend !== null,
        actions: postures.map(({ definition }) => ({ ...definition })),
        ...(diagnostics ? {
          boneSample: sampleBones.map(node => ({ name: node.name, position: node.position.toArray(), quaternion: node.quaternion.toArray(), scale: node.scale.toArray() })),
          motionSource: manifest.motionSource ?? null,
        } : {}) };
    },
    dispose() { if (disposed) return; disposed = true; ears?.restore(); face.dispose(); mixer.removeEventListener('finished', finished); mixer.stopAllAction(); mixer.uncacheRoot(root); },
  };
}
