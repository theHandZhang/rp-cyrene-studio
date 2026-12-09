import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { prepareAnimation } from '../../src/animation/prepare-animation.js';
import { CYRENE_FACE_REGION_OPTIONS, ADULT_OVERLAYS } from '../../src/animation/expression-selection.js';
import { SULKY_BROW_BONES, SULKY_CHEEK_BONES, SULKY_MOUTH_BONES } from '../../src/animation/sulky-expression.js';

const verified = {
  modelSha256: '87735e1c2456b6b76e9bd790cb8583d8b476843b6d37a4b3346eb82435f1423c',
  librarySha256: '32bfa5be682b02f01cb1c6f828e160e45080698709372670cf008644c2cc86b9',
};
const tongue = ['tongue_01', 'tongue_02', 'tongue_03', 'tongue_04'];
const mouth = [...SULKY_MOUTH_BONES, ...tongue];
const eyes = ['eyeup_M_L', 'eyeup_M_R'];
const faces = ['joint_face', 'nosemid_M', ...eyes, ...SULKY_BROW_BONES, ...mouth, ...SULKY_CHEEK_BONES];
const ids = ['neutral', 'gentle', 'aggrieved', 'angry', 'surprise', 'doubt', 'happy', 'open_smile', 'serious', 'pout', 'trouble', 'wink', 'blinkClosed'];
function fixture(edit = () => {}, identity = verified) {
  const root = new T.Group();
  for (const name of ['joint_skin_GRP', ...faces]) {
    const bone = new T.Bone(); bone.name = name;
    const segment = tongue.indexOf(name);
    const parent = name === 'joint_skin_GRP' ? root : name === 'joint_face' ? root.getObjectByName('joint_skin_GRP')
      : root.getObjectByName(segment > 0 ? tongue[segment - 1] : 'joint_face');
    parent.add(bone);
  }
  const skin = new T.SkinnedMesh();
  root.add(skin); skin.bind(new T.Skeleton(faces.map(name => root.getObjectByName(name))));
  const manifest = { faceBoneNames: faces, eyeBoneNames: [...eyes], animations: {
    idle: 'idle', poses: Object.fromEntries(ids.map(id => [id, 'face_' + id])),
  } };
  const clips = ids.map((id, index) => new T.AnimationClip('face_' + id, 1, faces.flatMap((bone, j) => {
    const delta = index * .002;
    return [new T.VectorKeyframeTrack(bone + '.position', [0], [delta, j * .001 - delta, .03]),
      new T.QuaternionKeyframeTrack(bone + '.quaternion', [0], [0, Math.sin(delta), 0, Math.cos(delta)]),
      new T.VectorKeyframeTrack(bone + '.scale', [0], [1 + delta, 1, 1])];
  })));
  clips.push(new T.AnimationClip('idle', 1, [new T.VectorKeyframeTrack('joint_skin_GRP.position', [0], [0, 0, 0])]));
  edit({ root, clips, manifest });
  const animation = prepareAnimation(root, clips, manifest, identity), regions = animation.faceRegions;
  function sample(poseWeights = { pout: 1 }, blinkWeight = 0) {
    animation.applyFace({ poseWeights, blinkWeight, winkWeight: 0 });
    return animation.getFaceMotionSample(true);
  }
  return { regions, sample };
}
const changed = (a, b) => faces.filter(name => JSON.stringify(a[name]) !== JSON.stringify(b[name]));

test('22 mouth bones and the tongue chain, 13 brows, and the open-pout cheek exception have separate ownership', () => {
  const { regions, sample } = fixture();
  assert.deepEqual(regions.options, CYRENE_FACE_REGION_OPTIONS);
  // The actor filters overlays by object identity against the bound options.
  assert.ok(regions.options.every(option => ADULT_OVERLAYS.includes(option)));
  const base = sample(), neutral = sample({ neutral: 1 });
  for (const { id, layer } of regions.options) {
    regions.select({ [layer]: id }); regions.update(.2);
    const current = sample();
    const opens = ['mouth_o', 'mouth_open', 'mouth_grin', 'mouth_clenched'].includes(id);
    const allowed = layer === 'brow' ? SULKY_BROW_BONES : opens ? [...mouth, ...SULKY_CHEEK_BONES] : mouth;
    assert.deepEqual(changed(base, current).sort(), [...allowed].sort(), id);
    for (const cheek of SULKY_CHEEK_BONES) assert.deepEqual(current[cheek], (opens ? neutral : base)[cheek]);
    assert.deepEqual(changed(current, sample({ pout: 1 }, 1)), eyes);
  }
  regions.select({}); regions.update(.2);
  assert.deepEqual(sample(), base);
});

test('knitted brows and clenched lips compose independently with a sealed centre and narrow side openings', () => {
  const { regions, sample } = fixture();
  const neutral = sample({ neutral: 1 }), angry = sample({ angry: 1 });
  const pose = slots => {
    regions.select(slots); regions.update(.2);
    return sample({ happy: 1 });
  };
  const brow = 'brow_knitted', mouthId = 'mouth_clenched';
  const brows = pose({ brow }), lips = pose({ mouth: mouthId }), both = pose({ brow, mouth: mouthId });
  for (const name of SULKY_BROW_BONES) assert.deepEqual(both[name], brows[name]);
  for (const name of mouth) assert.deepEqual(both[name], lips[name]);
  // Approved brow B and mouth C, in millimetres relative to their own
  // source poses. The fixture assigns a different rest height to each bone.
  const offset = (name, source, expected) => {
    const mm = both[name].position.map((v, i) => (v - source[name].position[i]) * 1000);
    assert.ok(mm.every((v, i) => Math.abs(v - expected[i]) < 1e-6), name + ': ' + mm);
  };
  offset('brow_M', neutral, [0, -8.8, -1.6]);
  assert.deepEqual(both.brow_M.quaternion, neutral.brow_M.quaternion);
  for (const edge of ['Upper', 'Lower']) offset('lip' + edge + '_M', angry, [0, -.14, 0]);
  offset('UpTeeth', angry, [0, -1.1, -.15]);
  offset('DownTeeth', angry, [0, -3.25, -.75]);
  for (const side of ['L', 'R']) {
    const sign = side === 'L' ? 1 : -1;
    offset('lipConner_' + side, angry, [sign * 2.4, -1.15, -.4]);
    offset('lipUpper_01_' + side, angry, [sign * 2.016, 1.625, -.25]);
    offset('lipLower_01_' + side, angry, [sign * 2.016, -.725, -.25]);
    offset('lipUpper_00_' + side, angry, [sign * 1.056, .7, 0]);
    offset('lipLower_00_' + side, angry, [sign * 1.056, .3, 0]);
    for (const [part, y, z, angle] of [['Inn', -8.8, -1.6, -18], ['Mid', -11.6, -1.8, 3], ['Out', -10.3, -1.85, -8]]) {
      for (const strip of ['brow', 'eyebrow']) {
        const name = [strip, part, side].join('_');
        offset(name, neutral, [0, y, z]);
        const rotation = new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(both[name].quaternion));
        assert.ok(Math.abs(T.MathUtils.radToDeg(rotation.z) - sign * angle) < 1e-6, name);
      }
    }
  }
  regions.resetForCapture();
  assert.deepEqual(sample({ neutral: 1 }), neutral);
  assert.deepEqual(sample({ angry: 1 }), angry);
});

test('capture clears subtle mouth and brow overlays without fading them into the next face', () => {
  const { regions, sample } = fixture();
  const neutral = sample({ neutral: 1 });
  regions.select({ mouth: 'mouth_grin', brow: 'brow_worried' }, .55);
  regions.update(.12);
  assert.notDeepEqual(sample({ neutral: 1 }), neutral);
  regions.resetForCapture();
  assert.equal(regions.transitioning, false);
  assert.equal(regions.baseMouthWeight, 1);
  assert.equal(regions.openMouthWeight, 0);
  assert.deepEqual(sample({ neutral: 1 }), neutral);
});

test('mouth, ink and brow follow animation time across interrupted transitions and a changed base', () => {
  const { regions, sample } = fixture();
  const base = sample();
  regions.select({ mouth: 'mouth_open', brow: 'brow_raised' }); regions.update(0);
  assert.deepEqual(sample(), base);
  regions.update(.1);
  const mid = sample();
  assert.equal(regions.baseMouthWeight, .5);
  assert.equal(regions.openMouthWeight, .5);
  regions.select({ mouth: 'mouth_o', brow: 'brow_cocked' }); regions.update(0);
  assert.deepEqual(sample(), mid); assert.equal(regions.transitioning, true);
  regions.update(.2);
  const end = sample(); assert.notDeepEqual(end, mid); assert.equal(regions.baseMouthWeight, 0);
  assert.equal(regions.transitioning, false);
  const mixed = sample({ pout: .5, angry: .5 });
  for (const cheek of SULKY_CHEEK_BONES) assert.deepEqual(mixed[cheek], sample({ neutral: .5, angry: .5 })[cheek]);
  const newBase = sample({ angry: 1 });
  for (const name of [...mouth, ...SULKY_BROW_BONES]) assert.deepEqual(newBase[name], end[name]);
  regions.select({ brow: 'brow_cocked' }); regions.update(.1);
  assert.equal(regions.baseMouthWeight, .5); regions.update(.1); assert.equal(regions.baseMouthWeight, 1);
  regions.select({}); regions.update(.2); assert.deepEqual(sample(), base);
});

test('hashes, unique skinned parents, disjoint masks and real TRS channels gate each offered preset', () => {
  for (const key of Object.keys(verified)) assert.deepEqual(fixture(undefined, { ...verified, [key]: 'wrong' }).regions.options, []);
  for (const edit of [
    ({ root }) => root.getObjectByName('joint_face').add(root.getObjectByName('tongue_03')),
    ({ root }) => { const other = new T.Bone(); other.name = 'DownTeeth'; root.add(other); },
    ({ manifest }) => manifest.eyeBoneNames.push('lipUpper_M'),
  ]) assert.deepEqual(fixture(edit).regions.options, CYRENE_FACE_REGION_OPTIONS.filter(row => row.layer === 'brow'));
  for (const edit of [
    ({ clips }) => { const clip = clips.find(c => c.name === 'face_open_smile'); clip.tracks = clip.tracks.filter(t => t.name !== 'UpTeeth.scale'); },
    ({ manifest }) => { manifest.animations.poses.open_smile = 'face_wink'; },
  ]) assert.deepEqual(fixture(edit).regions.options, CYRENE_FACE_REGION_OPTIONS.filter(row => !['mouth_open', 'mouth_grin'].includes(row.id)));
  const partialHappy = fixture(({ clips }) => {
    const clip = clips.find(row => row.name === 'face_happy');
    clip.tracks = clip.tracks.filter(t => t.name !== 'tongue_04.quaternion');
  });
  assert.deepEqual(partialHappy.regions.options, CYRENE_FACE_REGION_OPTIONS.filter(row => !['mouth_smile', 'mouth_grin'].includes(row.id)));
});

test('an incomplete source hides only overlays that need the missing channel', () => {
  for (const [source, track, keep] of [
    ['angry', 'UpTeeth.scale', row => row.id !== 'mouth_clenched'],
    ['angry', 'brow_Inn_L.position', row => row.id !== 'brow_furrowed'],
    ['neutral', 'eyebrow_Mid_R.quaternion', row => row.layer !== 'brow'],
  ]) {
    const { regions } = fixture(({ clips }) => {
      const clip = clips.find(row => row.name === 'face_' + source);
      clip.tracks = clip.tracks.filter(row => row.name !== track);
    });
    assert.deepEqual(regions.options, CYRENE_FACE_REGION_OPTIONS.filter(keep), track);
  }
});

test('grin, smirk and clenched lips fade the base lip stroke and own all mouth bones even at subtle strength', () => {
  for (const mouthId of ['mouth_grin', 'mouth_smirk', 'mouth_clenched']) {
    const { regions, sample } = fixture();
    const neutral = sample({ neutral: 1 });
    regions.select({ mouth: mouthId }); regions.update(.1);
    assert.equal(regions.baseMouthWeight, .5);
    regions.update(.1); const target = sample();
    regions.select({ mouth: mouthId }, .55); regions.update(.2);
    const subtle = sample();
    assert.equal(regions.baseMouthWeight, 0);
    assert.equal(regions.openMouthWeight, Number(mouthId !== 'mouth_smirk'));
    for (const name of mouth) for (const [i, v] of neutral[name].position.entries()) {
      assert.ok(Math.abs(subtle[name].position[i] - (v + .55 * (target[name].position[i] - v))) < 1e-12, name);
    }
    regions.select({}); regions.update(.2);
    assert.equal(regions.baseMouthWeight, 1);
  }
});

test('subtle region targets interpolate from neutral and still fully release open-mouth cheeks and lip ink', () => {
  const { regions, sample } = fixture();
  const neutral = sample({ neutral: 1 }), slots = { mouth: 'mouth_o', brow: 'brow_cocked' };
  regions.select(slots); regions.update(.2); const normal = sample();
  regions.select(slots, .55); regions.update(0); assert.deepEqual(sample(), normal);
  regions.update(.2); const subtle = sample();
  for (const name of [...mouth, ...SULKY_BROW_BONES]) for (let i = 0; i < 3; i++) {
    const a = neutral[name].position[i], b = normal[name].position[i];
    assert.ok(Math.abs(subtle[name].position[i] - (a + .55 * (b - a))) < 1e-12, name);
  }
  for (const name of SULKY_CHEEK_BONES) assert.deepEqual(subtle[name], neutral[name]);
  assert.equal(regions.baseMouthWeight, 0);
  assert.equal(regions.openMouthWeight, 1);
});
