// @ts-check
import { RENDER_DEFAULTS } from './render-contract.js';

/** An empty sceneManifestUrl in an old bookmark selects its original portrait framing.
 * @returns {{projection: 'perspective' | 'orthographic', view: 'portrait' | 'closeup', zoom: number}}
 */
export function resolveDemoStartup(search = '') {
  const params = new URLSearchParams(search);
  const legacyPortrait = params.get('sceneManifestUrl') === '';
  const projection = params.get('projection') === 'perspective' ? 'perspective' : RENDER_DEFAULTS.projection;
  return { projection, view: legacyPortrait ? 'portrait' : RENDER_DEFAULTS.view, zoom: RENDER_DEFAULTS.zoom };
}

/** Convert actual OrbitControls angles to CLI degrees, omitting floating-point noise.
 * @param {{view: string, camera: {projection: string, zoom: number, azimuth: number,
 *   elevation: number, panX: number, panY: number}}} state
 */
export function renderCameraOptions({ view, camera }) {
  /** @param {number} value */
  const round = value => Number(value.toFixed(6)) || 0;
  return {
    view, projection: camera.projection, zoom: round(camera.zoom),
    azimuth: round(camera.azimuth * 180 / Math.PI), elevation: round(camera.elevation * 180 / Math.PI),
    panX: round(camera.panX), panY: round(camera.panY),
  };
}
