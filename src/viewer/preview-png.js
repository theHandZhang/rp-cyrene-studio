import { renderPixelRatio } from '../rendering/render-policy.js';
import { drawStageBackdrop } from '../ui/stage-backdrop.js';
import { settleActorToCaptureFrame } from './capture-settle.js';

// Only the renderer and active actor borrow the export dimensions. The viewer's
// live viewport, quality budget and playback mode remain owned by the stage.
export function capturePreviewFrame({ actor, renderer, pipeline, cameraRig, scene, snapshot,
  shaderErrors, resize, redraw }, { width, height }) {
  const gl = renderer.getContext();
  const maxDim = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const ratio = Math.min(renderPixelRatio('high', 1), maxDim / Math.max(width, height));
  if (!(ratio > 0) || gl.isContextLost()) throw new Error('WebGL 上下文不可用。');
  const source = renderer.domElement;
  const frame = source.ownerDocument.createElement('canvas');
  frame.width = width;
  frame.height = height;
  const ctx = frame.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('无法创建图片画布。');
  drawStageBackdrop(ctx, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const action = snapshot.actionOptions.find(row => row.id === snapshot.posture);
  const sample = Number.isFinite(action?.sampleTime);
  try {
    cameraRig.resize(width, height);
    settleActorToCaptureFrame({
      actor, camera: cameraRig.camera, updateWorld: () => scene.updateMatrixWorld(true),
      exportState: { ...snapshot, actionSample: sample },
    });

    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    pipeline.resize(source.width, source.height, ratio, 'high');
    actor.materials.setQuality('high');
    actor.materials.setViewport(source.width, source.height, ratio);
    actor.materials.updateCamera(cameraRig.camera);
    pipeline.render(scene, cameraRig.camera);
    // preserveDrawingBuffer is false. Copy before yielding or restoring the stage.
    ctx.drawImage(source, 0, 0, width, height);
    if (shaderErrors.length || gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
      throw new Error('无法读取 WebGL 画面。');
    return frame;
  } finally {
    if (sample && !snapshot.actionSample) actor.setPosture(snapshot.posture);
    actor.setAutoBlink(snapshot.staticPreview ? snapshot.autoBlink : true);
    if (snapshot.cyreneForm === 'technique')
      actor.setCyreneFormStaticSample(snapshot.staticPreview ? snapshot.cyreneFormSampleTime ?? null : null);
    actor.setPaused(snapshot.paused);
    actor.materials.setQuality(snapshot.quality);
    resize({ afterExport: true });
    if (!gl.isContextLost()) redraw();
  }
}

export function encodePng(frame) {
  return new Promise((resolve, reject) => {
    frame.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('PNG 编码失败。'));
    }, 'image/png');
  });
}
