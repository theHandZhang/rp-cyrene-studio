import { createHash } from 'node:crypto';
import { browserExecutable } from '../local-config.mjs';
import { normalizeRenderOptions, renderCatalog, renderError } from '../../src/app/render-contract.js';
import { EYE_EFFECT_DEFAULTS } from '../../src/animation/eye-effect-layer.js';
import { assertOutputAvailable, pngDimensions, renderOutputPath, renderResultPaths, writeUniquePng } from './render-output.mjs';
import { bridgeCall, capturePage, withRenderer } from './render-browser.mjs';
import { dispatch, withDeadline } from './render-daemon-protocol.mjs';

/** Importable function for a future native function tool; no CLI parsing or printing. */
export async function renderCharacter(raw = {}, { signal, cwd = process.cwd() } = {}) {
  const options = normalizeRenderOptions(raw);
  // Distinguish an explicit "auto" request from defaults on an unavailable binding.
  const requestedEyeEffects = Object.keys(EYE_EFFECT_DEFAULTS).filter(id => Object.hasOwn(raw, id));
  const output = renderOutputPath(options, cwd);
  const paths = renderResultPaths(output);
  // Serialize only validated data properties. Omitted keys must stay omitted
  // because the schema distinguishes an explicit default from an absent flag.
  const wire = Object.fromEntries(Object.keys(options)
    .filter(key => key !== 'output' && key !== 'browser' && Object.hasOwn(raw, key))
    .map(key => [key, options[key]]));
  return withDeadline(options.timeoutMs, signal, async budget => {
    await assertOutputAvailable(output);
    budget.remaining();
    const capture = await dispatch(browserExecutable(options.browser), 'render',
      { options: wire, requestedEyeEffects }, budget, () => withRenderer({ ...options, timeoutMs: budget.remaining() },
        (page, remaining) => capturePage(page, options, requestedEyeEffects, remaining), budget));
    const bytes = capture.bytes ?? Buffer.from(capture.pngBase64, 'base64');
    const dimensions = pngDimensions(bytes);
    if (dimensions.width !== options.width || dimensions.height !== options.height)
      throw renderError('SIZE_MISMATCH', 'PNG dimensions differ from the requested pixel dimensions.');
    budget.remaining();
    await writeUniquePng(output, bytes, budget);
    return { ...paths, mimeType: 'image/png', width: options.width, height: options.height,
      sha256: createHash('sha256').update(bytes).digest('hex'), applied: capture.applied,
      ...(capture.warnings ? { warnings: capture.warnings } : {}) };
  });
}

/** Top-level roster is offline; per-character results come from actual loaded assets. */
export async function listCharacters(raw = {}, { signal } = {}) {
  const options = normalizeRenderOptions(raw);
  if (Reflect.ownKeys(raw).some(key => !['character', 'browser', 'timeoutMs'].includes(key)))
    throw renderError('INVALID_ARGS', 'list accepts only character, browser and timeoutMs.');
  return withDeadline(options.timeoutMs, signal, async budget => {
    if (!Object.hasOwn(raw, 'character')) return renderCatalog();
    return dispatch(browserExecutable(options.browser), 'list', { character: options.character }, budget,
      () => withRenderer({ ...options, width: 256, height: 256, timeoutMs: budget.remaining() },
        page => bridgeCall(page, 'describe', options.character), budget));
  });
}
