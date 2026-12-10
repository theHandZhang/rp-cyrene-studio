import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCharacterCamera } from '../../src/viewer/character-camera.js';
import { renderCameraOptions, resolveDemoStartup } from '../../src/app/demo-startup.js';
import { normalizeRenderOptions, RENDER_DEFAULTS } from '../../src/app/render-contract.js';

function canvas() {
  const root = new EventTarget();
  return Object.assign(new EventTarget(), { ownerDocument: root, style: {}, clientWidth: 800, clientHeight: 600,
    getRootNode() { return root; }, getBoundingClientRect() { return { width: 800, height: 600, left: 0, top: 0 }; } });
}
function actor(height = 2, bottom = 0, width = .8) {
  const bounds = new THREE.Box3(new THREE.Vector3(-width / 2, bottom, -.1), new THREE.Vector3(width / 2, bottom + height, .1));
  return { bounds, bodyHeight: height,
    portraitTarget: new THREE.Vector3(0, bottom + height * .78, 0), closeupTarget: new THREE.Vector3(0, bottom + height * .86, 0) };
}
function close(a, b, tolerance = 1e-10) { assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`); }
function vectorClose(a, b) { assert.equal(a.length, b.length); a.forEach((value, index) => close(value, b[index])); }
function compare(a, b) {
  assert.equal(a.view, b.view); assert.equal(a.camera.projection, b.camera.projection);
  for (const field of ['position', 'target', 'cursor']) vectorClose(a.camera[field], b.camera[field]);
  for (const field of ['zoom', 'viewHeight', 'azimuth', 'elevation', 'distance', 'panX', 'panY']) close(a.camera[field], b.camera[field]);
}

test('camera defaults use own actor close-up target and keep perspective/.85 framing', () => {
  const rig = createCharacterCamera({ canvas: canvas() }); rig.resize(800, 600);
  const small = actor(.62, .6, .30); rig.activate(small);
  const state = rig.debug(); assert.equal(state.view, 'closeup'); assert.equal(state.camera.projection, 'perspective'); close(state.camera.zoom, .85);
  vectorClose(state.camera.target, small.closeupTarget.toArray()); close(state.camera.viewHeight, .62 * .30);
  assert.ok(state.camera.cameraDistance < 2); rig.dispose();
});

test('demo starts each actor in close-up, restores saved views and resets to close-up', () => {
  const startup = resolveDemoStartup();
  const rig = createCharacterCamera({ canvas: canvas(), initialView: startup.view, initialProjection: startup.projection, initialZoom: startup.zoom });
  rig.resize(800, 600);
  const actors = [actor(), actor(1.6), actor(.62, .6, .3)], saved = [];
  for (const current of actors) {
    rig.activate(current);
    const initial = rig.debug();
    assert.equal(initial.view, 'closeup'); assert.equal(initial.camera.projection, 'orthographic'); close(initial.camera.zoom, 1);
    assert.deepEqual(normalizeRenderOptions(renderCameraOptions(initial)), RENDER_DEFAULTS);
    vectorClose(initial.camera.target, current.closeupTarget.toArray());
    rig.setView('full'); rig.setZoom(1.3);
    saved.push(rig.deactivate());
  }
  for (const [index, current] of actors.entries()) {
    rig.activate(current, saved[index].snapshot); compare(rig.debug(), saved[index].debug);
    rig.deactivate(); rig.activate(current);
    assert.equal(rig.debug().view, 'closeup'); close(rig.debug().camera.zoom, 1);
    vectorClose(rig.debug().camera.target, current.closeupTarget.toArray());
    rig.deactivate();
  }
  rig.dispose();
});

test('Skill preview can be replayed after pan, orbit, zoom and projection changes', () => {
  const preview = createCharacterCamera({ canvas: canvas(), previewCamera: true, initialProjection: 'orthographic', initialZoom: 1 });
  const capture = createCharacterCamera({ canvas: canvas(), limitPanToActor: false });
  for (const rig of [preview, capture]) { rig.resize(768, 1024); rig.activate(actor()); }
  const replay = () => {
    const options = normalizeRenderOptions(renderCameraOptions(preview.debug()));
    capture.setView(options.view); capture.setProjection(options.projection);
    capture.setOrbitView(THREE.MathUtils.degToRad(options.azimuth), THREE.MathUtils.degToRad(options.elevation));
    capture.setZoom(options.zoom); capture.panView(options.panX, options.panY);
    compare(preview.debug(), capture.debug());
    return options;
  };
  for (const projection of ['orthographic', 'perspective']) {
    preview.setProjection(projection); preview.setView('full');
    preview.panView(.2, -.1); preview.rotateView(Math.PI / 2, Math.PI / 6);
    const rotated = replay();
    assert.equal(rotated.panX, .2); assert.equal(rotated.panY, -.1);
    assert.equal(rotated.azimuth, 90); assert.equal(rotated.elevation, 30);
    preview.setZoom(4);
    assert.equal(replay().panX, .35); assert.equal(replay().panY, -.35);
    preview.setZoom(.5); preview.rotateView(Math.PI * .75, -Math.PI); preview.panView(-1, 1);
    const extreme = replay();
    assert.equal(extreme.panX, -.35); assert.equal(extreme.panY, .35);
    assert.equal(extreme.elevation, -35); assert.equal(extreme.azimuth, -135);
    const saved = preview.deactivate();
    preview.activate(actor(.6)); preview.rotateView(.2, .4); preview.deactivate();
    preview.activate(actor(), saved.snapshot); compare(saved.debug, preview.debug()); replay();
  }
  preview.dispose(); capture.dispose();
});

test('all three independent presets exist; group and character-ID views are rejected atomically', () => {
  const rig = createCharacterCamera({ canvas: canvas() }); rig.resize(800, 600); rig.activate(actor());
  const heights = {};
  for (const view of ['full', 'portrait', 'closeup']) {
    assert.equal(rig.setView(view), true); heights[view] = rig.debug().camera.viewHeight; assert.equal(rig.debug().view, view);
  }
  assert.ok(heights.full > heights.portrait); assert.ok(heights.portrait > heights.closeup);
  const prior = rig.debug();
  for (const invalid of ['group', 'mem', 'mini-cyrene', '', null]) assert.equal(rig.setView(invalid), false);
  compare(rig.debug(), prior); rig.dispose();
});

test('headpieces fit above all front-facing presets and keep normal framing intact', () => {
  for (const initialProjection of ['orthographic', 'perspective']) {
    const rig = createCharacterCamera({ canvas: canvas(), initialProjection });
    const model = actor(1.68);
    for (const [w, h] of [[1200, 540], [540, 900]]) {
      rig.resize(w, h); rig.activate(model);
      for (const view of ['closeup', 'portrait', 'full']) {
        rig.setView(view);
        const normal = rig.debug();
        model.framingHeadroom = .115;
        rig.refreshFraming();
        const equipped = rig.debug();
        close(equipped.camera.azimuth, 0); close(equipped.camera.elevation, 0);
        rig.camera.updateMatrixWorld();
        const haloTop = new THREE.Vector3(0, model.bounds.max.y + model.framingHeadroom, model.bounds.max.z);
        assert.ok(haloTop.project(rig.camera).y < 1, `${view}/${initialProjection} crops the halo`);
        assert.ok(equipped.camera.viewHeight > normal.camera.viewHeight);
        rig.resetView(); compare(rig.debug(), equipped);
        model.framingHeadroom = 0; rig.refreshFraming(); compare(rig.debug(), normal);
      }
      rig.deactivate();
    }
    rig.dispose();
  }
});

test('equipped perspective full shots keep the near edge of the feet in frame', () => {
  const rig = createCharacterCamera({ canvas: canvas(), initialView: 'full', initialZoom: 1 });
  const model = actor(1.68);
  model.bounds.max.z = .45;
  rig.resize(768, 1024); rig.activate(model);
  const normal = rig.debug();
  model.framingHeadroom = .115; rig.refreshFraming();
  rig.camera.updateMatrixWorld();
  const projected = y => new THREE.Vector3(0, y, model.bounds.max.z).project(rig.camera).y;
  assert.ok(projected(model.bounds.min.y) > -1);
  assert.ok(projected(model.bounds.max.y + model.framingHeadroom) < 1);
  model.framingHeadroom = 0; rig.refreshFraming(); compare(rig.debug(), normal);
  rig.dispose();
});

function adultCyrene() {
  const model = actor(1.67913);
  model.id = 'cyrene';
  model.posture = 'idle';
  model.getViewState = () => ({ posture: model.posture });
  model.bounds.min.set(-.58447, 0, -.67892);
  model.bounds.max.set(.61571, model.bodyHeight, .18762);
  return model;
}

test('capture reactivation after reach_out restores idle waist framing and drops the old pan', () => {
  const rig = createCharacterCamera({ canvas: canvas(), initialProjection: 'orthographic', limitPanToActor: false });
  const model = adultCyrene();
  model.framingHeadroom = .115;
  rig.resize(512, 640);
  rig.activate(model);
  rig.setView('full');
  const cold = rig.debug();
  rig.panView(.21, -.16);
  model.posture = 'reach_out';
  rig.refreshFraming();
  assert.notEqual(rig.debug().camera.viewHeight, cold.camera.viewHeight);
  close(rig.debug().camera.panX, .21);
  model.posture = 'idle';
  rig.activate(model);
  rig.setView('full');
  assert.deepEqual(rig.debug(), cold);
  rig.dispose();
});

test('technique full shots centre Cyrene and fit both corrected tails through a level orbit', () => {
  // World-space witnesses from the runtime at the 1.45 s accessory sample.
  // Keep each extremum with its own posture. Opposite sweeps rarely occur
  // together, and combining them would shrink the resting actor unnecessarily.
  const poses = {
    idle: [[-1.1012, -.2479, -1.8792], [-.6773, -.3542, -1.4078], [.9633, -.2372, -2.033]],
    wave: [[.3229, 1.4308, .2464]],
    think: [[-1.1862, -.2698, -1.9296], [-.756, -.3791, -1.4424]],
    pray: [[1.0219, -.2365, -2.0549]],
    worry: [[-.1522, 1.1703, .2606]],
    reach_out: [[.2926, 1.0962, .4404]],
    spread: [[1.0123, -.2391, -2.0285], [.0311, 1.8153, .0008]],
  };
  for (const initialProjection of ['orthographic', 'perspective']) {
    const rig = createCharacterCamera({ canvas: canvas(), initialProjection, initialView: 'full', initialZoom: 1 });
    const model = adultCyrene();
    model.framingHeadroom = .11475;
    rig.activate(model);
    for (const [posture, points] of Object.entries(poses)) for (const [w, h] of [[768, 1024], [512, 640], [1200, 540], [540, 900]]) {
      model.posture = posture;
      rig.resize(w, h);
      rig.resetView(); rig.camera.updateMatrixWorld();
      const original = rig.debug().camera;
      close(original.target[0], 0);
      const front = y => new THREE.Vector3(0, y, 0).project(rig.camera);
      close(front(model.bodyHeight).x, 0);
      if (w === 768) {
        const occupied = (front(model.bodyHeight).y - front(0).y) / 2;
        assert.ok(occupied >= (posture === 'idle' ? .445 : .42), 'Keep the standing body large enough in the full preset');
      }
      const witnesses = [...points, [.059, 0, .096], [-.017, 1.796, -.125]];
      for (let degrees = -180; degrees <= 180; degrees += 5) {
        rig.setOrbitView(THREE.MathUtils.degToRad(degrees));
        rig.camera.updateMatrixWorld();
        const state = rig.debug().camera;
        close(state.viewHeight, original.viewHeight); close(state.zoom, 1);
        vectorClose(state.target, original.target);
        for (const point of witnesses) {
          const p = new THREE.Vector3(...point).project(rig.camera);
          assert.ok(Math.abs(p.x) < .98 && Math.abs(p.y) < .97 && Math.abs(p.z) < 1,
            `${posture} ${initialProjection} ${w}x${h} at ${degrees}° clips ${point}`);
        }
      }
    }
    rig.dispose();
  }
});

test('the waist pivot preserves manual framing through equip, actor switches and normal restoration', () => {
  for (const initialProjection of ['orthographic', 'perspective']) {
    const rig = createCharacterCamera({ canvas: canvas(), initialProjection, initialView: 'full', previewCamera: true });
    const model = adultCyrene();
    rig.resize(768, 1024); rig.activate(model);
    rig.setOrbitView(2.3, -.17); rig.setZoom(1.27); rig.panView(.17, -.12);
    const normal = rig.debug();
    for (let i = 0; i < 3; i++) {
      model.framingHeadroom = .11475; rig.refreshFraming();
      const equipped = rig.debug();
      for (const key of ['zoom', 'azimuth', 'elevation', 'panX', 'panY']) close(equipped.camera[key], normal.camera[key]);
      for (const posture of ['heart_chest', 'hug_self', 'skirt_lift', 'think', 'reach_out', 'talk', 'idle']) {
        model.posture = posture; rig.refreshFraming();
        const next = rig.debug();
        for (const key of ['zoom', 'azimuth', 'elevation', 'panX', 'panY']) close(next.camera[key], normal.camera[key]);
        if (['heart_chest', 'hug_self', 'skirt_lift', 'idle'].includes(posture)) compare(next, equipped);
        else assert.ok(next.camera.viewHeight > equipped.camera.viewHeight);
      }
      const saved = rig.deactivate();
      rig.activate(actor(.62)); rig.deactivate(); rig.activate(model, saved.snapshot);
      compare(rig.debug(), equipped);
      model.framingHeadroom = 0; rig.refreshFraming(); compare(rig.debug(), normal);
    }
    rig.dispose();
  }
});

test('adult waist framing leaves close-up, portrait and normal full presets unchanged', () => {
  for (const initialProjection of ['orthographic', 'perspective']) {
    const rig = createCharacterCamera({ canvas: canvas(), initialProjection });
    rig.resize(768, 1024);
    for (const view of ['full', 'portrait', 'closeup']) {
      const model = adultCyrene();
      model.framingHeadroom = view === 'full' ? 0 : .11475;
      rig.activate(model); rig.setView(view);
      const expected = rig.deactivate().debug;
      model.id = 'mini-cyrene';
      rig.activate(model); rig.setView(view); compare(rig.debug(), expected);
      rig.deactivate();
    }
    rig.dispose();
  }
});

test('changing headroom preserves manual pan fractions, orbit and zoom, including after switching actors', () => {
  for (const initialProjection of ['orthographic', 'perspective']) {
    const rig = createCharacterCamera({ canvas: canvas(), initialProjection });
    const model = actor();
    rig.resize(860, 600); rig.activate(model);
    rig.rotateView(.6, -.22); rig.setZoom(1.53); rig.panView(.2, -.12);
    const normal = rig.debug();
    const saved = rig.deactivate();
    // Equipping may finish in the background while a companion is selected.
    model.framingHeadroom = .115;
    rig.activate(actor(.62)); rig.deactivate(); rig.activate(model, saved.snapshot);
    const equipped = rig.debug();
    for (const key of ['zoom', 'azimuth', 'elevation', 'panX', 'panY']) close(equipped.camera[key], normal.camera[key]);
    assert.ok(equipped.camera.cursor[1] > normal.camera.cursor[1]);
    const cached = rig.deactivate(); rig.activate(model, cached.snapshot); compare(rig.debug(), equipped);
    model.framingHeadroom = 0; rig.refreshFraming(); compare(rig.debug(), normal);
    rig.dispose();
  }
});

test('camera snapshots restore full preset, projection, pan, orbit and zoom independently', () => {
  const rig = createCharacterCamera({ canvas: canvas() }); rig.resize(800, 600);
  const adult = actor(), small = actor(.62, .6, .3);
  rig.activate(adult); rig.setView('portrait'); rig.setProjection('orthographic'); rig.rotateView(.4, .15); rig.panView(.12, -.06); rig.setZoom(1.75);
  const expectedAdult = rig.debug(), savedAdult = rig.deactivate();
  rig.activate(small); rig.setView('closeup'); rig.rotateView(-.3, -.1); rig.setZoom(2.2); rig.panView(-.1, .05);
  const expectedSmall = rig.debug(), savedSmall = rig.deactivate();
  rig.activate(adult, savedAdult.snapshot); compare(rig.debug(), expectedAdult);
  rig.deactivate(); rig.activate(small, savedSmall.snapshot); compare(rig.debug(), expectedSmall); rig.dispose();
});

test('switching back to a freshly reset actor restores constructor camera defaults only', () => {
  const rig = createCharacterCamera({ canvas: canvas(), initialProjection: 'orthographic', initialView: 'portrait', initialZoom: .7 });
  rig.resize(800, 600); const adult = actor(); rig.activate(adult); const initial = rig.debug();
  rig.setView('closeup'); rig.setProjection('perspective'); rig.rotateView(.9); rig.panView(.2, -.1); rig.setZoom(3);
  rig.deactivate(); rig.activate(actor(.62, .6, .3)); const small = rig.deactivate();
  rig.activate(adult, null); compare(rig.debug(), initial);
  rig.deactivate(); rig.activate(actor(.62, .6, .3), small.snapshot); assert.equal(rig.debug().view, 'portrait'); rig.dispose();
});

test('resize preserves active zoom, target, cursor, orbit and projection', () => {
  const rig = createCharacterCamera({ canvas: canvas() }); rig.resize(800, 600); rig.activate(actor());
  rig.setView('portrait'); rig.rotateView(.3, .2); rig.panView(.14, -.08); rig.setZoom(2);
  const before = rig.debug(); rig.resize(390, 720); const after = rig.debug();
  close(before.camera.zoom, after.camera.zoom); close(before.camera.azimuth, after.camera.azimuth); close(before.camera.elevation, after.camera.elevation);
  vectorClose(before.camera.target, after.camera.target); vectorClose(before.camera.cursor, after.camera.cursor);
  assert.equal(after.camera.projection, 'perspective');
  rig.setProjection('orthographic'); const ortho = rig.debug(); rig.resize(1200, 800);
  close(rig.debug().camera.zoom, ortho.camera.zoom); vectorClose(rig.debug().camera.target, ortho.camera.target); rig.dispose();
});

test('a narrow perspective full view retains the entire actor through zoom and resize', () => {
  const rig = createCharacterCamera({ canvas: canvas(), initialView: 'full', initialProjection: 'perspective', initialZoom: .5 });
  const model = actor(.62, .6, .8);
  const assertVisibleDepth = () => {
    rig.camera.updateMatrixWorld();
    for (const x of [model.bounds.min.x, model.bounds.max.x]) for (const y of [model.bounds.min.y, model.bounds.max.y]) {
      for (const z of [model.bounds.min.z, model.bounds.max.z]) {
        const depth = new THREE.Vector3(x, y, z).project(rig.camera).z;
        assert.ok(depth > -1 && depth < 1, `Clipped model corner: ${depth}`);
      }
    }
  };
  rig.resize(128, 2048); rig.activate(model); assertVisibleDepth();
  const far = rig.camera.far; assert.ok(far > model.bodyHeight * 15);
  rig.setZoom(4); assertVisibleDepth(); close(rig.camera.far, model.bodyHeight * 15);
  rig.controls.dollyOut(1 / 8); rig.update(1 / 60); assertVisibleDepth(); close(rig.camera.far, far);
  rig.resize(800, 600); assertVisibleDepth(); close(rig.camera.far, model.bodyHeight * 15);
  rig.dispose();
});

test('deterministic legacy orbit fixtures reset current actor framing and reject out-of-range inputs', () => {
  const rig = createCharacterCamera({ canvas: canvas() }); rig.resize(800, 600); rig.activate(actor(.62, .6, .3));
  rig.setView('closeup'); rig.setZoom(3); rig.panView(.1, -.2);
  assert.equal(rig.setOrbitView(.5, .2), true); const expected = rig.debug();
  close(expected.camera.zoom, 1); close(expected.camera.azimuth, .5); close(expected.camera.elevation, .2);
  rig.setZoom(2); rig.panView(.1, .2); rig.setOrbitView(.5, .2); compare(rig.debug(), expected);
  for (const [x, y] of [[Math.PI + .01, 0], [0, .66], [0, -.66], [NaN, 0], [0, Infinity]]) assert.equal(rig.setOrbitView(x, y), false);
  compare(rig.debug(), expected); rig.dispose();
});

test('camera operations refuse inactive/disposed actor; zoom and pan bounds stay finite', () => {
  const rig = createCharacterCamera({ canvas: canvas() }); rig.resize(800, 600);
  assert.equal(rig.setView('full'), false); assert.equal(rig.setZoom(2), false);
  rig.activate(actor()); rig.setZoom(1e100); close(rig.debug().camera.zoom, 4); rig.setZoom(-1); close(rig.debug().camera.zoom, .5);
  rig.panView(Number.MAX_VALUE, -Number.MAX_VALUE);
  const state = rig.debug(); assert.ok([...state.camera.position, ...state.camera.target].every(Number.isFinite));
  const distance = new THREE.Vector3(...state.camera.target).distanceTo(new THREE.Vector3(...state.camera.cursor));
  assert.ok(distance <= 2.0000001);
  assert.equal(rig.setZoom(NaN), false); assert.equal(rig.panView(Infinity, 0), false); assert.equal(rig.setProjection('group'), false);
  rig.deactivate(); assert.equal(rig.rotateView(.2), false); assert.equal(rig.resetView(), false);
  rig.dispose(); rig.dispose(); assert.equal(rig.setZoom(2), false);
});

test('capture pan measures viewport fractions after orbit and zoom even on extreme aspect ratios', () => {
  for (const initialProjection of ['orthographic', 'perspective']) {
    const rig = createCharacterCamera({ canvas: canvas(), initialProjection, initialView: 'full', limitPanToActor: false });
    rig.activate(actor());
    for (const [w, h] of [[128, 4096], [128, 2048], [768, 1024], [2048, 128], [4096, 128]]) {
      rig.resize(w, h); rig.setOrbitView(.7, -.3); rig.setZoom(.5);
      close(rig.debug().camera.panX, 0); close(rig.debug().camera.panY, 0);
      const center = rig.controls.target.clone();
      assert.equal(rig.panView(.35, -.35), true);
      const camera = rig.debug().camera;
      close(camera.panX, .35); close(camera.panY, -.35);
      rig.camera.updateMatrixWorld();
      const screen = center.project(rig.camera);
      close(screen.x, -.7); close(screen.y, .7); // NDC spans two units per viewport.
      rig.setZoom(1);
      close(rig.debug().camera.panX, .7); close(rig.debug().camera.panY, -.7);
    }
    rig.dispose();
  }
});
