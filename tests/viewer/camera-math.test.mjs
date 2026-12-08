import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PERSPECTIVE_FOV, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM, isProjection, avatarViewHeight, perspectiveDistance, perspectiveVisibleHeight, distanceZoom } from '../../src/viewer/camera-math.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test('projection accepts only the two explicit modes', () => {
  assert.equal(isProjection('orthographic'), true);
  assert.equal(isProjection('perspective'), true);
  for (const value of [undefined, null, '', 'Perspective', 'free', 1, {}, []]) assert.equal(isProjection(value), false);
});

test('portrait/full framing exactly preserves old bounds and aspect formulas', () => {
  for (const aspect of [390 / 844, 1, 1.6, 3]) for (const view of ['portrait', 'full']) {
    const expected = Math.max(view === 'full' ? 1.7 * 1.10 : 1.7 * .50, (view === 'full' ? .8 * 1.12 : 1.7 * .38) / aspect);
    assert.equal(avatarViewHeight(.8, 1.7, aspect, view), expected);
  }
});

test('42 degree base distance matches orthographic target-plane visible height at all zooms', () => {
  assert.equal(PERSPECTIVE_FOV, 42);
  for (const viewHeight of [.5, 1.25, 2.5, 20]) for (const zoom of [MIN_CAMERA_ZOOM, 1, 1.25, MAX_CAMERA_ZOOM]) {
    const base = perspectiveDistance(viewHeight), distance = base / zoom;
    near(distanceZoom(base, distance), zoom);
    near(perspectiveVisibleHeight(distance), viewHeight / zoom);
    const ortho = new THREE.OrthographicCamera(-viewHeight / 2, viewHeight / 2, viewHeight / 2, -viewHeight / 2, .001, 500);
    ortho.zoom = zoom; ortho.position.z = 10; ortho.updateProjectionMatrix(); ortho.updateMatrixWorld();
    const perspective = new THREE.PerspectiveCamera(PERSPECTIVE_FOV, 1, .001, 500);
    perspective.position.z = distance; perspective.updateMatrixWorld();
    near(new THREE.Vector3(0, .1, 0).project(ortho).y, new THREE.Vector3(0, .1, 0).project(perspective).y);
  }
});

test('real perspective shrinks same-size distant geometry; orthographic does not', () => {
  const distance = perspectiveDistance(2), camera = new THREE.PerspectiveCamera(PERSPECTIVE_FOV, 1, .01, 500);
  camera.position.z = distance; camera.updateMatrixWorld();
  const close = new THREE.Vector3(0, .5, 0).project(camera).y;
  const far = new THREE.Vector3(0, .5, -20).project(camera).y;
  near(far / close, distance / (distance + 20));
  assert.ok(far < close / 5);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 500);
  ortho.position.z = 10; ortho.updateMatrixWorld();
  near(new THREE.Vector3(0, .5, 0).project(ortho).y, new THREE.Vector3(0, .5, -20).project(ortho).y);
});

test('distance zoom clamps to original public 0.5..4 range', () => {
  assert.equal(distanceZoom(2, 100), .5);
  assert.equal(distanceZoom(2, .001), 4);
  for (const zoom of [.5, 1, 2, 4]) near(distanceZoom(2, 2 / zoom), zoom);
});

test('camera math rejects nonnumeric, nonfinite and degenerate input', () => {
  for (const value of [NaN, Infinity, -Infinity, undefined, null, '2', {}, [], 0, -1]) {
    assert.throws(() => perspectiveDistance(value));
    assert.throws(() => perspectiveVisibleHeight(value));
    assert.throws(() => distanceZoom(1, value));
    assert.throws(() => distanceZoom(value, 1));
    assert.throws(() => avatarViewHeight(1, 1, value, 'portrait'));
  }
  for (const fov of [0, -1, 180, 181, NaN, Infinity, '42']) assert.throws(() => perspectiveDistance(1, fov));
  assert.throws(() => avatarViewHeight(-1, 1, 1, 'full'));
  assert.throws(() => avatarViewHeight(1, 1, 1, 'invalid'));
  assert.throws(() => avatarViewHeight(Number.MAX_VALUE, 1, .001, 'full'));
});
