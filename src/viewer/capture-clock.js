/** Manual capture never advances a hidden, unready or lost context. The
 * interactive preview owns its own settling policy and cannot skip draws. */
export function createCaptureClock({ manualAdvance, staticPreview, ready, suspended, renderFrame }) {
  return function advanceFrame(dt, { render = true } = {}) {
    if (!manualAdvance || !ready() || suspended() || !Number.isFinite(dt) || dt <= 0 || dt > .1
      || typeof render !== 'boolean' || (!render && staticPreview)) return false;
    renderFrame(dt, render);
    return true;
  };
}
