// @ts-check
import { AnimationClip, AnimationMixer, MathUtils, PropertyBinding, Quaternion, Vector3 } from 'three';

// The six mount bones already belong to the standing actor. Only the original
// local tracks of the other 30 ribbon joints come from StandBy_Fly (variant B).
const mounts = new Set(['Skirt_JNT', 'Spine1_M', 'Ribbon_JNT', 'Spine2_M', 'RibbonShortL_a_00_JNT', 'RibbonShortR_a_00_JNT']);

// waist.glb begins below Root_M. Its missing flight rotation is almost a
// single-axis motion. This periodic Web fit to the 4.6.0 root keys (60 Hz)
// is exact at frame 87 and within 0.0004 degrees across the 167-frame loop.
const flightRoot87 = new Quaternion(.58910346, .5854203, .46843767, .30134073).normalize();
const swingAxis = new Vector3(.91341385713, -.00998551532, -.4069095908).normalize();
/** @param {number} t */
function smooth(t) { return t * t * (3 - 2 * t); }
/** @param {number} time */
function flightSwing(time) {
  const f = Math.min(167, time * 60);
  const span = 1.0085, high = span * smooth((87 - 33) / 98), low = high - span, start = -.0025;
  if (f < 33) {
    const t = f / 33;
    return start + (high - start) * smooth(t) + .923 * t * (1 - t) ** 2;
  }
  if (f < 131) return high - span * smooth((f - 33) / 98);
  const t = (f - 131) / 36;
  return low + (start - low) * smooth(t) + .865 * t * t * (t - 1);
}

// The standing skirt bow intersects the aligned sheet near joints 01–02.
// Offset them 32 mm back and 20 mm out to clear the bow as it sways.
// Keep the attachment, tip and all flight rotations intact.
const clearance = [0, 1, 1, 2 / 3, 1 / 3, 0, 0, 0];

/**
 * @param {import('three').Object3D} root
 * @param {import('three/addons/loaders/GLTFLoader.js').GLTF} gltf
 * @param {ReturnType<typeof import('../rendering/cyrene-waist-material.js').createWaistMaterial>} surface
 */
export function bindCyreneWaist(root, gltf, surface) {
  const parent = root.getObjectByName('Root_M');
  const anchor = gltf.scene.getObjectByName('WaistVeilAnchor');
  const mesh = anchor?.getObjectByName('Effect_02');
  const clip = gltf.animations.find(item => item.name === 'WaistVeil_StandBy_Fly');
  if (!parent || !anchor || !mesh || !('isSkinnedMesh' in mesh) || !mesh.isSkinnedMesh || !clip) {
    throw new Error('秘技形态的腰纱网格或动作不完整。');
  }
  const ribbon = /** @type {import('three').SkinnedMesh} */ (mesh);
  const bones = ribbon.skeleton.bones;
  const shared = bones.filter(bone => mounts.has(bone.name)).map(bone => {
    const live = root.getObjectByName(bone.name);
    if (!live || !('isBone' in live) || !live.isBone) throw new Error('腰纱缺少身体挂点 ' + bone.name);
    return { bone, live };
  });
  const tracks = clip.tracks.filter(track => !mounts.has(PropertyBinding.parseTrackName(track.name).nodeName));
  if (bones.length !== 36 || shared.length !== mounts.size || tracks.length !== 90 ||
    !ribbon.geometry.getAttribute('uv') || !ribbon.geometry.getAttribute('uv1')) {
    throw new Error('秘技形态的腰纱骨架、动画或贴图坐标不完整。');
  }
  ribbon.material = surface.material;
  ribbon.frustumCulled = false;
  const mixer = new AnimationMixer(anchor);
  const sampled = new Set();
  // Read the original rotations even for the two mounts overridden by the
  // standing pose. Never feed a corrected transform back into the next frame.
  /** @param {string} name */
  function channel(name) {
    const track = clip?.tracks.find(t => t.name === name);
    if (!track) throw new Error('Missing waist animation track: ' + name);
    sampled.add(track);
    return track.InterpolantFactoryMethodLinear();
  }
  const skirt = channel('Skirt_JNT.quaternion'), flyRibbon = channel('Ribbon_JNT.quaternion');
  const mount = ribbon.skeleton.getBoneByName('Ribbon_JNT');
  const chains = ['L', 'R'].map(side => clearance.map((gap, index) => {
    const name = 'RibbonLong' + side + '_a_0' + index + '_JNT';
    const bone = ribbon.skeleton.getBoneByName(name);
    if (!bone || (!index && bone.parent !== mount)) throw new Error('Invalid long ribbon joint: ' + name);
    const shift = gap - (clearance[index - 1] ?? 0);
    return { bone, outward: side === 'L' ? .020 : -.020, shift, rotation: channel(name + '.quaternion'), position: shift ? channel(name + '.position') : null };
  }));
  const action = mixer.clipAction(new AnimationClip('Waist ribbons', clip.duration, tracks.filter(track => !sampled.has(track)))).play();
  const fly = new Quaternion(), inverseLive = new Quaternion(), basis = new Quaternion(), local = new Quaternion();
  const delta = new Vector3(), inverseBasis = new Quaternion();
  function sync() {
    for (const { bone, live } of shared) {
      bone.position.copy(live.position);
      bone.quaternion.copy(live.quaternion);
      bone.scale.copy(live.scale);
    }
    const time = action.time;
    fly.setFromAxisAngle(swingAxis, MathUtils.degToRad(flightSwing(time))).multiply(flightRoot87)
      .multiply(local.fromArray(skirt.evaluate(time))).multiply(local.fromArray(flyRibbon.evaluate(time))).normalize();
    // Actor space excludes scene placement. Compose locals after body animation,
    // before the renderer has refreshed world matrices for the current frame.
    inverseLive.identity();
    /** @type {import('three').Object3D | null | undefined} */
    let node = mount;
    for (; node && node !== root; node = node.parent) {
      inverseLive.premultiply(node.quaternion);
    }
    inverseLive.normalize().invert().multiply(fly);
    for (const chain of chains) {
      basis.copy(fly);
      for (const [i, { bone, rotation, position, shift, outward }] of chain.entries()) {
        local.fromArray(rotation.evaluate(time)).normalize();
        bone.quaternion.copy(local);
        if (!i) bone.quaternion.premultiply(inverseLive);
        if (position) {
          delta.set(outward * shift, 0, -.032 * shift).applyQuaternion(inverseBasis.copy(basis).invert());
          bone.position.fromArray(position.evaluate(time)).add(delta);
        }
        basis.multiply(local);
      }
    }
    surface.setTime(mixer.time);
  }
  return {
    anchor,
    attach() { parent.add(anchor); sync(); },
    /** @param {number} seconds */
    setStaticSample(seconds) { mixer.setTime(seconds); sync(); },
    /** @param {number} dt */
    advance(dt) { if (dt) mixer.update(dt); sync(); },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(anchor);
      anchor.removeFromParent();
    },
  };
}
