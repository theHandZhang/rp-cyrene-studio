import * as THREE from 'three';
import { POSE_IDS } from './expression-controller.js';
import { blendTowardPose, createDoubtRuntimePose, DOUBT_EYE_TUNING } from './face-pose-tuning.js';
import { createFaceRegions, regionSourceClip, verifiedFaceLibrary } from './face-regions.js';
import { createSulkyRuntimePose, SULKY_TUNING } from './sulky-expression.js';
import { createHoldTearsRuntimePose, HOLD_TEARS_TUNING } from './hold-tears-expression.js';
import { createMicroExpressions, MICRO_EXPRESSION_IDS } from './micro-expressions.js';

const copyTRS = (source) => ({ position: source.position.clone(), quaternion: source.quaternion.clone(), scale: source.scale.clone() });

function trackBinding(track, root) {
  const binding = THREE.PropertyBinding.parseTrackName(track.name);
  let node = THREE.PropertyBinding.findNode(root, binding.nodeName);
  if (binding.objectName === 'bones') {
    node = node?.skeleton?.getBoneByName(binding.objectIndex) ?? root.getObjectByName(binding.objectIndex);
  }
  return { node, property: binding.propertyName, component: binding.propertyIndex };
}

/** Never let exporter-generated pose tracks touch the body, or idle touch the face. */
export function prepareAnimation(root, clips, manifest, { modelSha256, librarySha256 } = {}) {
  const faceNames = new Set(manifest.faceBoneNames ?? []);
  if (manifest.postureFace && manifest.postureFace.pose !== 'pray_closed') throw new Error('Unknown posture-owned facial pose.');
  if (!manifest.animations?.poses?.wink) throw new Error('Required Wink pose is missing from manifest.');
  const availablePoseIds = POSE_IDS.filter((id) => id !== 'sulky' && id !== 'hold_tears' && !MICRO_EXPRESSION_IDS.includes(id)
    && Object.hasOwn(manifest.animations?.poses ?? {}, id));
  const facePoseIds = manifest.postureFace ? [...availablePoseIds, 'pray_closed'] : availablePoseIds;
  const eyeNames = new Set(manifest.eyeBoneNames ?? []);
  if (faceNames.size === 0) throw new Error('Manifest faceBoneNames is empty; refusing an unmasked face animation.');
  const bones = [...faceNames].map((name) => {
    const bone = root.getObjectByName(name);
    if (!bone) throw new Error(`Exact manifest face bone is missing from GLTF: ${name}`);
    return bone;
  });
  for (const name of eyeNames) {
    if (!faceNames.has(name)) throw new Error(`Blink bone is outside the allowed face mask: ${name}`);
  }
  const byName = new Map(clips.map((clip) => [clip.name, clip]));
  const idleSource = byName.get(manifest.animations?.idle);
  if (!idleSource) throw new Error(`Required body idle clip is missing: ${manifest.animations?.idle}`);
  let excludedIdleTracks = 0;
  const idleTracks = idleSource.tracks.filter((track) => {
    const { node } = trackBinding(track, root);
    if (node && faceNames.has(node.name)) { excludedIdleTracks += 1; return false; }
    return true;
  });
  if (!idleTracks.length) throw new Error('No body idle tracks remain after exact face masking.');
  const idle = new THREE.AnimationClip('runtime_body_idle_FACE_EXCLUDED', idleSource.duration, idleTracks);
  const rest = new Map(bones.map((bone) => [bone.name, copyTRS(bone)]));
  const poseCounts = {};
  const poseDifferences = {};
  const sourceTracks = Object.create(null);
  const regionLibrary = verifiedFaceLibrary(modelSha256, librarySha256);
  function extract(id, reference, allowed = faceNames, optional = false) {
    const name = manifest.animations?.poses?.[id];
    const clip = byName.get(name);
    if (!clip && optional) return null;
    if (!clip) throw new Error(`Required constant face pose is missing: ${id} (${name})`);
    const pose = new Map([...reference].map(([bone, trs]) => [bone, copyTRS(trs)]));
    // Optional author targets need proven source channels, not a manifest alias
    // or the neutral/rest fallback above. The legacy path keeps no extra sets.
    const tracked = (modelSha256 === HOLD_TEARS_TUNING.modelSha256 && HOLD_TEARS_TUNING.referenceClips[id] === clip.name)
      || (regionLibrary && (regionSourceClip(id, clip.name) || (id === 'closed_smile' && clip.name === 'face_closed_smile')))
      ? (sourceTracks[id] = new Set()) : null;
    let kept = 0, excluded = 0;
    for (const track of clip.tracks) {
      const { node, property, component } = trackBinding(track, root);
      if (!node || !allowed.has(node.name) || !['position', 'quaternion', 'scale'].includes(property) || component !== undefined) {
        excluded += 1;
        continue;
      }
      // GLTFLoader supplies the correct cubic/linear interpolant (including glTF
      // coordinate corrections). Pose clips are constant; no unmasked mixer runs.
      const values = track.createInterpolant().evaluate(track.times[0] ?? 0);
      const length = property === 'quaternion' ? 4 : 3;
      if (!Array.from(values).slice(0, length).every(Number.isFinite)) {
        if (optional) return null;
        throw new Error(`Invalid pose TRS: ${track.name}`);
      }
      pose.get(node.name)[property].fromArray(values);
      if (property === 'quaternion') pose.get(node.name).quaternion.normalize();
      if (tracked && node.isBone && values.length === length) tracked.add(`${node.name}.${property}`);
      kept += 1;
    }
    if (!kept && optional) return null;
    if (!kept) throw new Error(`Face pose has no allowed local TRS tracks: ${id}`);
    if (!optional) poseCounts[id] = { kept, excluded, sourceClip: clip.name };
    return pose;
  }
  const neutral = extract('neutral', rest);
  const poses = { neutral };
  for (const id of facePoseIds.filter((id) => id !== 'neutral')) poses[id] = extract(id, neutral);
  const blink = eyeNames.size ? extract('blinkClosed', neutral, eyeNames) : null;
  // Keep exported references intact. Web-only targets are prepared once before
  // the existing intensity / gesture / Blink layers; no source clip is replaced.
  const runtimePoses = { ...poses };
  if (poses.doubt) runtimePoses.doubt = createDoubtRuntimePose(neutral, poses.doubt, eyeNames, { faceNames, mouthPose: poses.trouble });
  const sulky = createSulkyRuntimePose(poses, faceNames, eyeNames);
  if (sulky) { runtimePoses.sulky = sulky; facePoseIds.push('sulky'); }
  // Only the lip-ink renderer consumes this additive scale. The real bone and
  // its non-ink vertices always follow the ordinary mouth pose.
  const crease = SULKY_TUNING.cornerCrease;
  const inkDeltaY = sulky ? sulky.get(crease.bone).scale.y * (crease.inkScaleY - 1) : 0;
  const holdTears = createHoldTearsRuntimePose({ modelSha256, root, faceNames, eyeNames, poses, sourceTracks });
  if (holdTears) { runtimePoses.hold_tears = holdTears; facePoseIds.push('hold_tears'); }
  const micro = createMicroExpressions({ root, modelSha256, librarySha256, faceNames, eyeNames, poses, sourceTracks });
  Object.assign(runtimePoses, micro);
  facePoseIds.push(...Object.keys(micro));
  const openSmile = regionLibrary && regionSourceClip('open_smile', manifest.animations.poses.open_smile)
    ? extract('open_smile', neutral, faceNames, true) : null;
  const faceRegions = createFaceRegions({ root, modelSha256, librarySha256, faceNames, eyeNames,
    poses: { ...runtimePoses, open_smile: openSmile }, sourceTracks });
  for (const id of facePoseIds) {
    let maxPosition = 0, maxAngle = 0;
    for (const bone of bones) {
      const a = neutral.get(bone.name), b = (poses[id] ?? runtimePoses[id]).get(bone.name);
      maxPosition = Math.max(maxPosition, a.position.distanceTo(b.position));
      maxAngle = Math.max(maxAngle, a.quaternion.angleTo(b.quaternion));
    }
    poseDifferences[id] = { maxLocalPositionDelta: maxPosition, maxLocalAngleRadians: maxAngle };
  }
  // Arrays avoid bone-name searches and intermediate Three allocations per frame.
  const rows = bones.map((bone) => ({ bone, neutral: neutral.get(bone.name),
    cheek: bone.name === 'chhek_L' || bone.name === 'chhek_R',
    poses: facePoseIds.map((id) => runtimePoses[id].get(bone.name)),
    eyeSide: bone.name.endsWith('_L') ? 'left' : bone.name.endsWith('_R') ? 'right' : null,
    blink: eyeNames.has(bone.name) ? blink?.get(bone.name) : null,
    wink: eyeNames.has(bone.name) ? poses.wink.get(bone.name) : null }));
  const bodySampleBones = ['Root_M', 'Spine1_M', 'Spine2_M', 'Chest_M', 'Head_M']
    .map((name) => root.getObjectByName(name)).filter((node) => node && !faceNames.has(node.name));
  function faceErrors(targets) {
    return Object.fromEntries(['pray_closed', 'closed_smile', 'doubt', 'pout', 'calm_closed', 'aggrieved', 'awkward', 'serious', 'playful', 'open_smile', 'sleepy', 'expectant', 'resigned', 'disdain', 'nervous', 'sulky', 'hold_tears', ...MICRO_EXPRESSION_IDS].filter((id) => targets[id]).map((id) => {
      let position = 0, angle = 0, scale = 0;
      for (const bone of bones) {
        const target = targets[id].get(bone.name);
        position = Math.max(position, bone.position.distanceTo(target.position));
        angle = Math.max(angle, bone.quaternion.angleTo(target.quaternion));
        scale = Math.max(scale, bone.scale.distanceTo(target.scale));
      }
      return [id, { position, angle, scale }];
    }));
  }
  return {
    idle,
    faceRegions,
    // Weight passed separately so both the elongation and surface clearance
    // track exactly the pose the user sees, including mid-transition.
    sulkyLipInkDeltaY: inkDeltaY,
    eyeOverlayAvailable: Boolean(blink && ['_L', '_R'].every(side => [...eyeNames].some(name => name.endsWith(side)))),
    supportedExpressions: facePoseIds.filter(id => id !== 'wink' && id !== 'pray_closed'),
    getFaceReferenceErrors: () => faceErrors(poses),
    getFaceTargetErrors: () => faceErrors(runtimePoses),
    getFaceMotionSample(all = false) {
      return Object.fromEntries((all ? bones : ['eyeup_M_L', 'eyeup_M_R', 'eyedn_M_L', 'eyedn_M_R', 'brow_M', 'lipConner_L', 'lipConner_R', 'lipUpper_M', 'lipLower_M']
        .map((name) => root.getObjectByName(name)).filter(Boolean)).map((bone) => [bone.name, {
          position: bone.position.toArray(), quaternion: bone.quaternion.toArray(), scale: bone.scale.toArray(),
        }]));
    },
    getBodyMotionSample() {
      return Object.fromEntries(bodySampleBones.map((bone) => [bone.name, {
        position: bone.position.toArray(), quaternion: bone.quaternion.toArray(), scale: bone.scale.toArray(),
      }]));
    },
    applyFace(state) {
      const weights = facePoseIds.map((id) => state.poseWeights[id] ?? 0);
      // Replace just pout's share of the cheeks with neutral as the lips open.
      // Other active faces retain their cheek contribution during a crossfade.
      const released = (state.poseWeights.pout ?? 0) * faceRegions.openMouthWeight;
      const cheekWeights = released ? facePoseIds.map((id, i) => id === 'neutral' ? weights[i] + released
        : id === 'pout' ? weights[i] - released : weights[i]) : weights;
      for (const row of rows) {
        const { bone, neutral: reference } = row;
        const localWeights = row.cheek ? cheekWeights : weights;
        let px = 0, py = 0, pz = 0, sx = 0, sy = 0, sz = 0, qx = 0, qy = 0, qz = 0, qw = 0;
        for (let i = 0; i < weights.length; i++) {
          const weight = localWeights[i];
          if (weight <= 0) continue;
          const { position, scale, quaternion } = row.poses[i];
          px += position.x * weight; py += position.y * weight; pz += position.z * weight;
          sx += scale.x * weight; sy += scale.y * weight; sz += scale.z * weight;
          // Hemisphere-correct normalized quaternion blend. Full weight reproduces
          // the prepared target (exported pose or explicit Web-only target).
          const signWeight = reference.quaternion.dot(quaternion) < 0 ? -weight : weight;
          qx += quaternion.x * signWeight; qy += quaternion.y * signWeight;
          qz += quaternion.z * signWeight; qw += quaternion.w * signWeight;
        }
        bone.position.set(px, py, pz);
        bone.scale.set(sx, sy, sz);
        bone.quaternion.set(qx, qy, qz, qw).normalize();
        if (!row.blink) continue;
        // Resolve the live face/blink first. The open eye and all non-eye bones
        // keep following their own animation while a held side fades in or out.
        if (state.gesture !== 'wink') blendTowardPose(bone, row.blink, state.blinkWeight ?? 0);
        const held = state.heldEyeWeights;
        if (held) {
          const closure = held[row.eyeSide] ?? 0;
          if (closure < 1) {
            // Reserve `closure` for the lid. Normalize the sampled Wink over
            // the remainder so switching Wink -> closed side blends endpoints
            // directly, without briefly reopening the eye through the base face.
            const sample = Math.min(1, held.wink / (1 - closure));
            blendTowardPose(bone, row.wink, sample + (1 - sample) * state.winkWeight);
          }
          blendTowardPose(bone, row.blink, closure);
        }
      }
      faceRegions.apply();
    },
    diagnostics: { bodySourceClip: idleSource.name, bodyDuration: idle.duration,
      bodyTrackCount: idleTracks.length, bodyFaceTracksExcluded: excludedIdleTracks,
      faceBoneCount: faceNames.size, eyeBoneCount: eyeNames.size,
      faceTrackCounts: poseCounts, poseDifferences,
      facePoseTuning: { ...(poses.doubt ? { doubt: DOUBT_EYE_TUNING } : {}), ...(sulky ? { sulky: SULKY_TUNING } : {}),
        ...(holdTears ? { hold_tears: HOLD_TEARS_TUNING } : {}) },
      faceBlendPolicy: 'Exact faceBoneNames local TRS; hemisphere-normalized quaternion weights; independent native body/posture sampler',
      blinkMaskPolicy: 'Exact eyeBoneNames only; no brow/mouth overwrite; disabled for entire Wink gesture',
    },
  };
}
