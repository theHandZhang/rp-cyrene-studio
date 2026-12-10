import * as THREE from 'three';
import { PostureController, POSTURE_IDS, HAND_GESTURE_IDS } from './posture-controller.js';
import { createCuppedEarClips } from './cupped-ear-pose.js';
import { verifiedAdultAnimationLibrary } from './animation-library.js';
import { createHandGestureClips } from './hand-gesture-poses.js';
import { skirtLiftFrame } from './hand-poses/skirt_lift.js';

const TALK_SAMPLE_SECONDS = 2.05;
const copyTRS = (node) => ({ position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone() });
const smoothstep = (x) => x * x * (3 - 2 * x);
const stageKey = (posture, stage) => stage === 'idle' ? 'idle' : `${posture}:${stage}`;
const activeStageKey = state => stageKey(state.activePosture, state.actionSample ? 'once' : state.bodyStage);
function bindingFor(track, root) {
  const binding = THREE.PropertyBinding.parseTrackName(track.name);
  let node = THREE.PropertyBinding.findNode(root, binding.nodeName);
  if (binding.objectName === 'bones') node = node?.skeleton?.getBoneByName(binding.objectIndex) ?? root.getObjectByName(binding.objectIndex);
  return { node, property: binding.propertyName, component: binding.propertyIndex };
}

/** Source local-TRS body playback, never a face or additive whole-body mixer.
 * Continuous idle fills only absent channels. New stages blend from the actual
 * last displayed body snapshot, including interrupted transition snapshots.
 */
export function createBodyAnimator(root, clips, manifest, { modelSha256, librarySha256 } = {}) {
  const faceNames = new Set(manifest.faceBoneNames ?? []);
  if (!faceNames.size) throw new Error('Body playback requires an exact face exclusion mask.');
  const clipByName = new Map(clips.map((clip) => [clip.name, clip]));
  if (clipByName.size !== clips.length) throw new Error('Duplicate animation clip names.');
  // The original adult bundles still declare back_hands; its hands clip the skirt.
  // Drop only that mapping so other unexpected or incomplete postures still fail validation.
  const mappings = { ...manifest.animations?.postures };
  delete mappings.back_hands;
  for (const id of ['cup_ear', ...HAND_GESTURE_IDS]) {
    if (Object.hasOwn(mappings, id)) throw new Error(`Reserved Web posture mapping: ${id}`);
  }
  if (!mappings.pray?.enter || !mappings.pray?.hold || !mappings.pray?.exit) throw new Error('Required native prayer body animations are missing.');
  const names = { idle: manifest.animations.idle };
  for (const [id, mapping] of Object.entries(mappings)) {
    if (id === 'idle' || !POSTURE_IDS.includes(id)) throw new Error(`Unknown posture mapping: ${id}`);
    const stages = mapping.once ? ['once'] : ['enter', 'hold', 'exit'];
    if (mapping.once && ['enter', 'hold', 'exit'].some((key) => mapping[key])) throw new Error(`Ambiguous one-shot body mapping: ${id}`);
    for (const stage of stages) {
      if (typeof mapping[stage] !== 'string') throw new Error(`Missing native body stage: ${id}:${stage}`);
      names[stageKey(id, stage)] = mapping[stage];
    }
  }
  const stages = {}, bodyNodes = new Map();
  function prepareStage(stage, name, clip, webAuthored = false) {
    if (!clip || !Number.isFinite(clip.duration) || clip.duration <= 0) throw new Error(`Required body clip is missing or has invalid duration: ${name}`);
    const rows = [], keys = new Set();
    let excluded = 0;
    for (const track of clip.tracks) {
      const { node, property, component } = bindingFor(track, root);
      if (!node) throw new Error(`Unresolved body animation binding: ${track.name}`);
      if (faceNames.has(node.name)) { excluded++; continue; }
      if (!['position', 'quaternion', 'scale'].includes(property) || component !== undefined) throw new Error(`Unsupported native body track: ${track.name}`);
      const key = node.uuid + ':' + property;
      if (keys.has(key)) throw new Error(`Duplicate native body channel: ${track.name}`);
      if (![...track.times, ...track.values].every(Number.isFinite)) throw new Error(`Nonfinite native body channel: ${track.name}`);
      keys.add(key);
      rows.push({ node, property, interpolant: track.createInterpolant() });
      bodyNodes.set(node.uuid, node);
    }
    if (!rows.length) throw new Error(`Empty face-masked body clip: ${name}`);
    stages[stage] = { clip, rows, keys, excluded, webAuthored };
  }
  for (const [stage, name] of Object.entries(names)) prepareStage(stage, name, clipByName.get(name));
  const rig = { root, modelSha256, librarySha256, library: manifest.animationLibrary, faceNames, idleRows: stages.idle.rows };
  const authored = { cup_ear: createCuppedEarClips(rig), ...createHandGestureClips(rig) };
  for (const [id, clips] of Object.entries(authored)) {
    if (!clips) continue;
    mappings[id] = {};
    for (const [stage, clip] of Object.entries(clips)) {
      mappings[id][stage] = clip.name;
      prepareStage(stageKey(id, stage), clip.name, clip, true);
    }
  }
  const supportedPostures = Object.freeze(['idle', ...Object.keys(mappings)]);
  const postureSampleTimes = Object.freeze(verifiedAdultAnimationLibrary(modelSha256, librarySha256)
    && mappings.talk?.once === 'body_talk' && stages['talk:once'].clip.duration >= TALK_SAMPLE_SECONDS
    ? { talk: TALK_SAMPLE_SECONDS } : {});
  for (const [stage, data] of Object.entries(stages)) for (const key of data.keys) {
    if (!stages.idle.keys.has(key)) throw new Error(`Posture channel absent from the idle baseline: ${stage}`);
  }
  const definitions = Object.fromEntries(Object.entries(mappings).map(([id, mapping]) => [id, mapping.once
    ? { onceDuration: stages[`${id}:once`].clip.duration, sampleTime: postureSampleTimes[id] }
    : Object.fromEntries(['enter', 'hold', 'exit'].map((stage) => [`${stage}Duration`, stages[`${id}:${stage}`].clip.duration]))]));
  const controller = new PostureController({ postures: definitions, blendDuration: manifest.postureTransitionDuration ?? .20 });
  const nodes = [...bodyNodes.values()];
  // The baked garment is in Root_M space. Keep its attachment chains and
  // the arm bases in their calibrated local frame during contact. Root_M,
  // legs, breathing, head and other unkeyed motion keep their live clocks.
  const attachments = mappings.skirt_lift ? stages.idle.rows.filter(({ node }) =>
    /^(Spine[12]_M|Chest_M|Skirt.*_JNT|Ribbon_JNT|RibbonShort[LR]_a_00_JNT)$/.test(node.name)
  ).map(({ node, property, interpolant }) => {
    const reference = node[property].clone().fromArray(interpolant.evaluate(0));
    if (property === 'quaternion') reference.normalize();
    return { node, property, reference };
  }) : [];
  const attachmentKeys = new Set(attachments.map(({ node, property }) => node.uuid + ':' + property));
  const rightShoulder = mappings.skirt_lift && root.getObjectByName('Shoulder_R');
  const outward = new THREE.Quaternion(), axis = new THREE.Vector3(), parentRotation = new THREE.Quaternion();
  let observedTransition = controller.getState().transitionId, blendFrom = null, applied = false;
  const targetRotation = new THREE.Quaternion();
  function sample(key, time, loop, influence = 1) {
    const data = stages[key];
    const t = loop ? ((time % data.clip.duration) + data.clip.duration) % data.clip.duration : Math.max(0, Math.min(data.clip.duration, time));
    for (const row of data.rows) {
      if (influence !== 1) {
        // Sparse quaternion gestures blend against live idle.
        row.node.quaternion.slerp(targetRotation.fromArray(row.interpolant.evaluate(t)).normalize(), influence);
        continue;
      }
      row.node[row.property].fromArray(row.interpolant.evaluate(t));
      if (row.property === 'quaternion') row.node.quaternion.normalize();
    }
  }
  function update(dt) {
    const state = controller.update(dt);
    if (state.transitionId !== observedTransition) {
      // Both sides of the authored hold share f052. A second crossfade here
      // would delay the wrists while the cloth is already on its way down.
      const joined = state.activePosture === 'skirt_lift' && state.previousPosture === 'skirt_lift';
      blendFrom = joined ? null : nodes.map(copyTRS);
      observedTransition = state.transitionId;
    }
    sample('idle', state.idleTime, true);
    if (state.bodyStage !== 'idle') {
      const key = activeStageKey(state);
      if (state.activePosture === 'skirt_lift') {
        const frame = skirtLiftFrame(state.bodyStage, state.stageTime);
        const weight = smoothstep(Math.max(0, Math.min(1, frame / 14, (96 - frame) / 6)));
        for (const { node, property, reference } of attachments) {
          if (property === 'quaternion') node.quaternion.slerp(reference, weight);
          else node[property].lerp(reference, weight);
        }
      }
      let influence = 1;
      if (HAND_GESTURE_IDS.includes(state.activePosture) && (state.bodyStage === 'enter' || state.bodyStage === 'exit')) {
        // The reviewed arm paths meet the moving idle (including skirt and
        // sleeves) over the first 26% of entry and the last 32% of exit.
        const u = state.stageTime / stages[key].clip.duration;
        const edge = state.bodyStage === 'enter' ? u / .26 : (1 - u) / .32;
        influence = smoothstep(THREE.MathUtils.clamp(edge, 0, 1));
      }
      sample(key, state.stageTime, state.bodyStage === 'hold' && !state.actionSample, influence);
      if (state.activePosture === 'skirt_lift' && influence > 0 && influence < 1) {
        // Sweep around the protruding right flounce while leaving/returning
        // to idle. This arc is zero throughout the authored grip.
        rightShoulder.parent.getWorldQuaternion(parentRotation);
        axis.set(0, 0, 1).applyQuaternion(parentRotation.invert());
        const arc = 4 * influence * (1 - influence);
        rightShoulder.quaternion.premultiply(outward.setFromAxisAngle(axis, -THREE.MathUtils.degToRad(6) * arc));
      }
    }
    if (blendFrom && state.blendProgress < 1) {
      const amount = smoothstep(Math.max(0, Math.min(1, state.blendProgress)));
      nodes.forEach((node, i) => {
        const from = blendFrom[i];
        if (amount === 0) {
          // Even slerp(q, 1) may negate or renormalize q; a paused/zero-time
          // handoff should preserve the displayed snapshot bit for bit.
          node.position.copy(from.position); node.quaternion.copy(from.quaternion); node.scale.copy(from.scale);
        } else {
          node.position.lerp(from.position, 1 - amount);
          node.quaternion.slerp(from.quaternion, 1 - amount);
          node.scale.lerp(from.scale, 1 - amount);
        }
      });
    } else blendFrom = null;
    applied = true;
    return state;
  }
  update(0);
  const sampleNames = ['Root_M', 'Spine1_M', 'Spine2_M', 'Chest_M', 'Head_M', 'Wrist_L', 'Wrist_R'];
  const landmarks = nodes.filter((node) => /^(Chest_M|Head_M|(?:Scapula|Shoulder|Elbow|Wrist)_[LR])$|(?:Finger|Thumb|Index|Middle|Ring|Pinky|Little)/i.test(node.name));
  const diagnostics = Object.fromEntries(Object.entries(stages).map(([id, data]) => [id, {
    sourceClip: data.clip.name, ...(data.webAuthored ? { origin: 'web-authored' } : {}), duration: data.clip.duration, bodyTracks: data.rows.length, faceTracksExcluded: data.excluded,
    drivenBoneNames: [...new Set(data.rows.map(row => row.node.name))].sort(),
    idleFallbackTracks: stages.idle.rows.filter(row => !data.keys.has(row.node.uuid + ':' + row.property)).length,
  }]));
  // Preserve the published original prayer diagnostic aliases.
  for (const stage of ['enter', 'hold', 'exit']) diagnostics[stage] = diagnostics[`pray:${stage}`];
  // Read-only diagnostic: sparse source clips retain the existing continuous idle
  // for absent channels. Nonzero error is expected while snapshot blending is active.
  function localChannelError(row, time) {
    const values = row.interpolant.evaluate(time);
    const norm = row.property === 'quaternion' ? Math.hypot(...values) : 1;
    const actual = row.node[row.property];
    let error = 0;
    for (let i = 0; i < values.length; i++) error = Math.max(error, Math.abs(actual[['x', 'y', 'z', 'w'][i]] - values[i] / norm));
    return error;
  }
  function idleFallback(data, idleTime, lifting) {
    const idle = stages.idle, time = ((idleTime % idle.clip.duration) + idle.clip.duration) % idle.clip.duration;
    let count = 0, maxError = 0;
    for (const row of idle.rows) {
      const key = row.node.uuid + ':' + row.property;
      if (data.keys.has(key) || (lifting && attachmentKeys.has(key))) continue;
      count++;
      maxError = Math.max(maxError, localChannelError(row, time));
    }
    return { bodyIdleFallbackTrackCount: count, bodyIdleFallbackMaxError: maxError };
  }
  return {
    supportedPostures, postureSampleTimes,
    resetForCapture() {
      controller.resetForCapture();
      observedTransition = controller.getState().transitionId;
      blendFrom = null;
      update(0);
    },
    setPosture(id) { return controller.setPosture(id); },
    setPostureSample(id) { return controller.setPostureSample(id); }, update,
    getState({ diagnostics: includeDiagnostics = true } = {}) {
      const state = controller.getState(), data = stages[activeStageKey(state)];
      const time = state.bodyStage === 'idle' ? state.idleTime % data.clip.duration : state.stageTime;
      const errors = includeDiagnostics ? { ...idleFallback(data, state.idleTime, state.activePosture === 'skirt_lift'), bodySourcePoseMaxError: Math.max(...data.rows.map(row => localChannelError(row, time))) } : {};
      return { ...state, ...errors, postureSupported: true, supportedPostures: [...supportedPostures],
        bodyOneShot: state.bodyStage === 'once', bodyTime: state.idleTime, bodyElapsed: state.idleTime,
        bodyClipTime: time, bodyPhase: time / data.clip.duration,
        idlePhase: (state.idleTime % stages.idle.clip.duration) / stages.idle.clip.duration,
        activeBodyClip: data.clip.name, bodyPoseApplied: applied };
    },
    getBodyBoneSample() {
      return Object.fromEntries([...bodyNodes.values()].map(node => [node.name, {
        position: node.position.toArray(), quaternion: node.quaternion.toArray(), scale: node.scale.toArray(),
      }]));
    },
    getBodyMotionSample() {
      return Object.fromEntries(sampleNames.map((name) => root.getObjectByName(name)).filter(Boolean).map((node) => [node.name, {
        position: node.position.toArray(), quaternion: node.quaternion.toArray(), scale: node.scale.toArray(),
      }]));
    },
    getLandmarks() { return Object.fromEntries(landmarks.map((node) => [node.name, node.getWorldPosition(new THREE.Vector3()).toArray()])); },
    diagnostics: {
      bodySourceClip: stages.idle.clip.name, bodyDuration: stages.idle.clip.duration,
      bodyTrackCount: stages.idle.rows.length, bodyFaceTracksExcluded: stages.idle.excluded, postureClips: diagnostics,
      bodyBlendPolicy: 'Source local TRS; exact face exclusion; continuous idle baseline; actual-pose snapshot smoothstep; finite native phases finish before latest destination; Talk plays once then returns to idle',
    },
  };
}
