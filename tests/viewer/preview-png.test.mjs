import test from 'node:test';
import assert from 'node:assert/strict';
import { capturePreviewFrame, encodePng } from '../../src/viewer/preview-png.js';

const size = { width: 3072, height: 4096 };

function stage({ maxBuffer = 8192, maxTexture = 8192, frozen = false } = {}) {
  const events = [];
  const gl = {
    MAX_RENDERBUFFER_SIZE: 'buffer', MAX_TEXTURE_SIZE: 'texture', NO_ERROR: 0,
    getParameter: key => ({ buffer: maxBuffer, texture: maxTexture })[key],
    isContextLost: () => false, getError: () => 0,
  };
  const ctx = {
    save() {}, restore() {}, translate() {}, scale() {}, fillRect() {}, beginPath() {}, arc() {}, stroke() {},
    setLineDash() {}, createRadialGradient: () => ({ addColorStop() {} }),
    drawImage(source, ...rect) { events.push(['copy', source.width, source.height, ...rect]); },
  };
  const frame = { getContext: () => ctx };
  const canvas = { width: 390, height: 520, ownerDocument: { createElement: () => frame } };
  const renderer = {
    domElement: canvas, getContext: () => gl,
    setPixelRatio(ratio) { this.ratio = ratio; },
    setSize(w, h, css) {
      assert.equal(css, false);
      canvas.width = w * this.ratio;
      canvas.height = h * this.ratio;
    },
  };
  const snapshot = {
    viewport: { width: 390, height: 520 }, pixelRatio: 1, quality: 'economy',
    staticPreview: frozen, paused: frozen, autoBlink: !frozen, expression: 'neutral',
    posture: 'talk', actionOptions: [{ id: 'talk', sampleTime: 2.05 }], actionSample: frozen,
    cyreneForm: 'technique', cyreneFormSampleTime: frozen ? 1.45 : null,
  };
  const live = { ...snapshot };
  const actor = {
    id: 'cyrene',
    getViewState: () => ({ ...live }),
    resetForCapture() {
      Object.assign(live, { paused: false, autoBlink: false, posture: 'idle', actionSample: false, bodyElapsed: 0 });
    },
    setPosture(id) { Object.assign(live, { posture: id, activePosture: id, actionSample: false }); },
    setPostureSample(id) {
      Object.assign(live, { posture: id, activePosture: id, bodyStage: 'hold', actionSample: true });
      return true;
    },
    advance(dt) { live.bodyElapsed += dt; },
    setExpression(value) { live.effectiveExpression = value; },
    setPaused(value) { live.paused = value; },
    setAutoBlink(value) { live.autoBlink = value; },
    setCyreneFormStaticSample(value) { live.cyreneFormSampleTime = value; },
    materials: {
      setQuality(value) { live.quality = value; },
      setViewport(...args) { events.push(['viewport', ...args]); },
      updateCamera() { events.push(['camera']); },
    },
  };
  const cameraRig = { camera: {}, resize(w, h) { events.push(['framing', w, h]); } };
  const pipeline = {
    resize(...args) { events.push(['pipeline', ...args]); },
    render() {
      assert.equal(live.cyreneFormSampleTime, 1.45);
      assert.equal(live.autoBlink, false);
      assert.equal(live.actionSample, true);
      assert.equal(live.quality, 'high');
      events.push(['render']);
    },
  };
  const target = {
    actor, snapshot, renderer, cameraRig, pipeline, scene: { updateMatrixWorld() {} }, shaderErrors: [],
    resize({ afterExport }) {
      assert.equal(afterExport, true);
      const { viewport, pixelRatio } = snapshot;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(viewport.width, viewport.height, false);
      cameraRig.resize(viewport.width, viewport.height);
      actor.materials.setViewport(canvas.width, canvas.height, pixelRatio);
    },
    redraw() { events.push(['redraw']); },
  };
  function checkRestored() {
    for (const key of ['autoBlink', 'paused', 'quality', 'cyreneFormSampleTime', 'actionSample', 'posture'])
      assert.equal(live[key], snapshot[key], key);
    assert.deepEqual([canvas.width, canvas.height], [390, 520]);
    assert.deepEqual(events.slice(-3), [['framing', 390, 520], ['viewport', 390, 520, 1], ['redraw']]);
  }
  return { target, gl, events, ctx, checkRestored };
}

test('live export captures the sampled action synchronously and restores playback before PNG encoding', async () => {
  const { target, events, ctx, checkRestored } = stage();
  const frame = capturePreviewFrame(target, size);
  assert.deepEqual([frame.width, frame.height], [3072, 4096]);
  assert.deepEqual(events.slice(0, 6), [
    ['framing', 3072, 4096], ['pipeline', 4608, 6144, 1.5, 'high'], ['viewport', 4608, 6144, 1.5],
    ['camera'], ['render'], ['copy', 4608, 6144, 0, 0, 3072, 4096],
  ]);
  assert.equal(ctx.imageSmoothingEnabled, true);
  assert.equal(ctx.imageSmoothingQuality, 'high');
  checkRestored();
  frame.toBlob = (done, type) => done(new Blob(['png'], { type }));
  assert.equal((await encodePng(frame)).type, 'image/png');
  frame.toBlob = done => done(null);
  await assert.rejects(encodePng(frame), /PNG/u);
});

test('both GPU limits cap supersampling while the frozen pose and paused state survive', () => {
  for (const limit of [{ maxBuffer: 4096 }, { maxTexture: 4096 }]) {
    const { target, events, checkRestored } = stage({ ...limit, frozen: true });
    capturePreviewFrame(target, size);
    assert.deepEqual(events[1], ['pipeline', 3072, 4096, 1, 'high']);
    checkRestored();
  }
});

test('failed renders, shader faults and failed synchronous copies restore the stage', () => {
  for (const fault of ['render', 'shader', 'copy', 'read']) {
    const { target, ctx, gl, checkRestored } = stage();
    if (fault === 'render') target.pipeline.render = () => { throw new Error('render'); };
    if (fault === 'shader') target.shaderErrors.push('shader');
    if (fault === 'copy') ctx.drawImage = () => { throw new Error('copy'); };
    if (fault === 'read') gl.getError = () => 1285;
    assert.throws(() => capturePreviewFrame(target, size), /render|copy|WebGL/u);
    checkRestored();
  }
});

test('a capture that never settles restores playback without publishing a transitional frame', () => {
  const { target, events, checkRestored } = stage();
  target.actor.advance = () => {};
  assert.throws(() => capturePreviewFrame(target, size), /截图帧/u);
  assert.equal(events.some(([event]) => event === 'render' || event === 'copy'), false);
  checkRestored();
});

test('a context lost during rendering prevents publication and defers the redraw', () => {
  const { target, gl, events } = stage();
  target.pipeline.render = () => { gl.isContextLost = () => true; };
  assert.throws(() => capturePreviewFrame(target, size), /WebGL/u);
  assert.equal(target.actor.getViewState().autoBlink, true);
  assert.deepEqual(events.at(-1), ['viewport', 390, 520, 1]);
});
