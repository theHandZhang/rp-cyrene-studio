import * as THREE from 'three';

/** Hash pair of the adult rig and animation library used for pose calibration. */
export const verifiedAdultAnimationLibrary = (model, library) =>
  model === '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c' &&
  library === '32bfa5be682b02f01cb1c6f828e160e45080698709372670cf008644c2cc86b9';

/** Bind an animation-only library to the unchanged avatar, never its own skeleton.
 * The caller verifies the bytes/hash and base-model identity before parsing. All
 * nodes and tracks are checked before any clip is returned or pose is mutated.
 */
export function bindAnimationLibrary(root, existingClips, library, expectedNames) {
  if (!Array.isArray(expectedNames) || !expectedNames.length || new Set(expectedNames).size !== expectedNames.length) throw new Error('Invalid animation-library clip declaration.');
  const clips = library.animations;
  if (!Array.isArray(clips) || clips.length !== expectedNames.length || new Set(clips.map((c) => c.name)).size !== clips.length
    || clips.some((c) => !expectedNames.includes(c.name))) throw new Error('Animation-library clip set mismatch.');
  const known = new Set(existingClips.map((c) => c.name));
  if (clips.some((c) => known.has(c.name))) throw new Error('Animation library would replace an existing clip.');
  const lookup = (tree) => {
    const nodes = new Map();
    tree.traverse((node) => {
      if (!node.name) return;
      if (nodes.has(node.name)) throw new Error(`Ambiguous animation node name: ${node.name}`);
      nodes.set(node.name, node);
    });
    return nodes;
  };
  const targets = lookup(root), sources = lookup(library.scene);
  library.scene.traverse((node) => { if (node.isMesh || node.isSkinnedMesh) throw new Error('Animation library must not contain replacement geometry.'); });
  const checked = new Set(), boundNodes = new Set();
  function checkRestChain(source, target) {
    const seen = new Set();
    while (source || target) {
      if (!source || !target || seen.has(source)) throw new Error('Animation-library hierarchy mismatch or cycle.');
      seen.add(source);
      if ((source === library.scene) !== (target === root)) throw new Error('Animation-library hierarchy root mismatch.');
      if (source !== library.scene && source.name !== target.name) throw new Error(`Animation-library hierarchy mismatch: ${source.name}`);
      if (!checked.has(source)) {
        for (const node of [source, target]) {
          const values = [...node.position.toArray(), ...node.quaternion.toArray(), ...node.scale.toArray()];
          if (!values.every(Number.isFinite) || Math.abs(node.quaternion.lengthSq() - 1) > 1e-5) throw new Error(`Invalid animation-library rest transform: ${source.name}`);
        }
        // GLTF float32 quaternions can be a few ulps short of unit length. angleTo
        // assumes unit inputs and otherwise reports a false angle even for equal q.
        const angle = source.quaternion.clone().normalize().angleTo(target.quaternion.clone().normalize());
        if (source.position.distanceTo(target.position) > 1e-6 || angle > 1e-5 || source.scale.distanceTo(target.scale) > 1e-6) throw new Error(`Animation-library rest transform mismatch: ${source.name}`);
        checked.add(source);
      }
      if (source === library.scene && target === root) break;
      source = source.parent; target = target.parent;
    }
  }
  const result = clips.map((clip) => {
    if (!Number.isFinite(clip.duration) || clip.duration <= 0 || !clip.tracks.length) throw new Error(`Invalid library duration/tracks: ${clip.name}`);
    const bindings = new Set();
    const tracks = clip.tracks.map((track) => {
      const binding = THREE.PropertyBinding.parseTrackName(track.name);
      if (binding.objectName !== undefined || binding.propertyIndex !== undefined || !['position', 'quaternion', 'scale'].includes(binding.propertyName)) throw new Error(`Unsupported library binding: ${track.name}`);
      const source = sources.get(binding.nodeName), target = targets.get(binding.nodeName);
      if (!source || !target) throw new Error(`Missing animation-library node: ${binding.nodeName}`);
      checkRestChain(source, target);
      boundNodes.add(source.name);
      const key = source.name + ':' + binding.propertyName;
      if (bindings.has(key)) throw new Error(`Duplicate library track: ${key}`);
      bindings.add(key);
      const width = binding.propertyName === 'quaternion' ? 4 : 3;
      const cubic = track.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline === true;
      const stride = width * (cubic ? 3 : 1);
      if (!track.times.length || track.values.length !== track.times.length * stride) throw new Error(`Invalid library sample layout: ${track.name}`);
      if (!Array.from(track.times).every(Number.isFinite) || !Array.from(track.values).every(Number.isFinite)
        || track.times[0] < 0 || track.times.at(-1) > clip.duration + 1e-6) throw new Error(`Invalid library samples: ${track.name}`);
      for (let i = 1; i < track.times.length; i++) if (track.times[i] <= track.times[i - 1]) throw new Error(`Non-increasing library sample time: ${track.name}`);
      if (width === 4) for (let i = 0; i < track.times.length; i++) {
        const offset = i * stride + (cubic ? width : 0);
        const lengthSquared = Array.from(track.values.subarray(offset, offset + 4)).reduce((sum, value) => sum + value * value, 0);
        if (lengthSquared < 1e-12) throw new Error(`Invalid library quaternion: ${track.name}`);
      }
      const cloned = track.clone();
      cloned.name = target.name + '.' + binding.propertyName;
      return cloned;
    });
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  });
  return { clips: [...existingClips, ...result], diagnostics: { animationLibraryClipCount: result.length, animationLibraryBoundNodes: boundNodes.size, animationLibraryVerifiedRestNodes: checked.size,
    animationLibraryClipNames: result.map((c) => c.name), animationLibraryPolicy: 'Hash-verified animation-only sidecar; exact base-model identity, names, rest transforms and hierarchy; original mesh and original clips unchanged' } };
}
