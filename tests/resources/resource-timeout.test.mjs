import test from 'node:test';
import assert from 'node:assert/strict';
import { withResourceTimeout } from '../../src/resources/resource-timeout.js';
import { loadHairOutlineSource } from '../../src/resources/hair-outline-source.js';
import { loadCompanionRenderSource, COMPANION_RENDER_SOURCES } from '../../src/resources/companion-render-source.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
test('deadline rejects a transport ignoring AbortSignal and still aborts its signal', async () => {
  let signal;
  await assert.rejects(withResourceTimeout(s => { signal = s; return new Promise(() => {}); }, { timeoutMs: 10 }), { name: 'TimeoutError' });
  assert.equal(signal.aborted, true);
});
test('parent cancellation, pre-cancellation, successful cleanup and invalid timeout', async () => {
  const c = new AbortController(); let child;
  const pending = withResourceTimeout(s => { child = s; return new Promise(() => {}); }, { signal: c.signal });
  await Promise.resolve(); c.abort(); await assert.rejects(pending, { name: 'AbortError' }); assert.equal(child.aborted, true);
  let called = false;
  await assert.rejects(withResourceTimeout(() => { called = true; }, { signal: c.signal })); assert.equal(called, false);
  let completed;
  assert.equal(await withResourceTimeout(s => { completed = s; return 42; }, { timeoutMs: 10 }), 42);
  await wait(20); assert.equal(completed.aborted, false);
  await assert.rejects(withResourceTimeout(() => 1, { timeoutMs: -1 }), TypeError);
});
test('optional hair manifest stall degrades; aborted owner rejects rather than hanging', async () => {
  const options = { sidecarUrl: 'http://localhost/hair/manifest.json', timeoutMs: 10, fetchImpl: () => new Promise(() => {}) };
  const result = await loadHairOutlineSource(options);
  assert.equal(result.status, 'disabled'); assert.match(result.reason, /timed out/);
  const c = new AbortController(); const pending = loadHairOutlineSource({ ...options, timeoutMs: 1000, signal: c.signal });
  c.abort(); await assert.rejects(pending, { name: 'AbortError' });
});
test('optional companion response-body stall also has a deadline', async () => {
  const result = await loadCompanionRenderSource({ id: 'mem', modelSha256: COMPANION_RENDER_SOURCES.mem.modelSha256,
    baseUrl: 'http://localhost/', timeoutMs: 10, fetchImpl: async () => ({ ok: true, arrayBuffer: () => new Promise(() => {}) }) });
  assert.equal(result.status, 'fallback'); assert.match(result.reason, /timed out/);
});
