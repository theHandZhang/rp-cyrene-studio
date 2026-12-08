import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createDaemonServer } from '../../scripts/lib/render-daemon-http.mjs';
import { renderError } from '../../src/app/render-contract.js';

async function fixture(t, run, overrides = {}) {
  const { server, stop } = createDaemonServer({
    token: 'local-secret', idleMs: 10000, onStop: () => {}, health: () => ({ sourceFingerprint: 'abc' }), run, ...overrides,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(stop);
  const { port } = server.address();
  function call(path, body, { auth = 'Bearer local-secret', headers = {}, signal } = {}) {
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method: path === '/health' ? 'GET' : 'POST',
        headers: { ...(auth && { Authorization: auth }), ...headers }, signal, agent: false }, res => {
        let json = '';
        res.setEncoding('utf8');
        res.on('data', chunk => { json += chunk; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, body: JSON.parse(json) }); } catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      if (Array.isArray(body)) for (const part of body) req.write(part);
      else if (body !== undefined) req.write(JSON.stringify(body));
      req.end();
    });
  }
  async function waitDepth(depth) {
    for (let i = 0; i < 100; i++) {
      const { body } = await call('/health');
      if (body.queueDepth === depth) return body;
      await delay(5);
    }
    assert.fail('Queue did not reach depth ' + depth);
  }
  return { call, waitDepth, server, stop };
}

test('daemon protects every route, forbids even empty Origin and limits both declared and streamed bodies', async t => {
  let jobs = 0;
  const { call } = await fixture(t, () => { jobs++; });
  for (const path of ['/health', '/list', '/render', '/shutdown', '/unknown']) {
    for (const auth of [null, 'Bearer fake', 'Bearer local-secreX', ['Bearer local-secret', 'Bearer local-secret']])
      assert.equal((await call(path, undefined, { auth })).status, 401);
    for (const Origin of ['', 'null', 'http://127.0.0.1'])
      assert.equal((await call(path, undefined, { headers: { Origin } })).status, 403);
  }
  assert.equal((await call('/list', undefined, { headers: { 'Content-Length': 65537 } })).status, 413);
  assert.equal((await call('/render', ['x'.repeat(65536), 'x'])).status, 413);
  assert.equal((await call('/list', ['{'])).status, 400);
  assert.equal((await call('/unknown')).status, 404);
  assert.equal(jobs, 0);
});

test('daemon validates paths and explicit eye fields before enqueuing and keeps render error details', async t => {
  const jobs = [];
  const details = { allowedValues: ['idle'], suggestion: '--posture idle' };
  const { call } = await fixture(t, (method, input) => {
    jobs.push({ method, ...input });
    if (input.options.posture === 'missing') throw renderError('UNSUPPORTED_POSTURE', 'Unknown posture', details);
    return { applied: { character: input.options.character }, pngBase64: 'png' };
  });
  for (const body of [{}, { options: [] }, { options: { output: 'out.png' } }, { options: { browser: 'chrome' } },
    { options: {}, path: 'file.png' }, { options: { brightEyes: 'auto' }, requestedEyeEffects: [] },
    { options: {}, requestedEyeEffects: ['darkEyes'] }, { options: { character: 'mem', form: 'normal' } }])
    assert.equal((await call('/render', body)).status, 400);
  assert.equal((await call('/list', { character: 'mem', output: 'out.png' })).status, 400);
  assert.equal((await call('/list', { character: 'mem' }, { headers: { 'x-render-timeout-ms': 0 } })).status, 400);
  assert.equal(jobs.length, 0);
  const ok = await call('/render', { options: { character: 'mem', sweat: 'auto', darkEyes: .4 } });
  assert.equal(ok.body.pngBase64, 'png');
  assert.deepEqual(jobs[0].requestedEyeEffects, ['darkEyes', 'sweat']);
  assert.equal(jobs[0].options.darkEyes, 1);
  assert.equal(jobs[0].options.width, 768);
  await call('/list', { character: 'mem' }, { headers: { 'x-render-timeout-ms': 600000 } });
  assert.ok(jobs[1].options.timeoutMs > 120000 && jobs[1].options.timeoutMs <= 600000);
  const failed = await call('/render', { options: { posture: 'missing' } });
  assert.equal(failed.status, 400);
  assert.deepEqual(failed.body.error, { code: 'UNSUPPORTED_POSTURE', message: 'Unknown posture', details });
});

test('daemon removes queued cancellations and timeouts and drains remaining jobs in FIFO order on shutdown', async t => {
  const gate = Promise.withResolvers(), entered = Promise.withResolvers(), jobs = [];
  t.after(() => gate.resolve());
  const { call, waitDepth, stop } = await fixture(t, async (method, { options }) => {
    jobs.push([method, options.character]);
    if (jobs.length === 1) { entered.resolve(); await gate.promise; }
    return { character: options.character };
  }, { onStop: () => jobs.push('stopped') });
  const first = call('/list', { character: 'cyrene' });
  await entered.promise;
  const controller = new AbortController();
  const second = call('/list', { character: 'mem' }, { signal: controller.signal });
  const state = await waitDepth(1);
  assert.equal(state.sourceFingerprint, 'abc');
  assert.equal(state.busy, true);
  assert.equal(state.idleRemainingMs, null);
  const third = call('/render', { options: { character: 'mini-cyrene' } });
  await waitDepth(2);
  controller.abort();
  await assert.rejects(second, { name: 'AbortError' });
  await waitDepth(1);
  const expired = await call('/list', { character: 'mem' }, { headers: { 'x-render-timeout-ms': 25 } });
  assert.equal(expired.status, 408);
  assert.equal(expired.body.error.code, 'RENDER_TIMEOUT');
  await waitDepth(1);
  const last = call('/list', { character: 'mem' });
  await waitDepth(2);
  assert.equal((await call('/shutdown')).status, 200);
  assert.deepEqual(jobs, [['list', 'cyrene']]);
  gate.resolve();
  for (const response of await Promise.all([first, third, last])) assert.equal(response.status, 200);
  await Promise.all([stop(), stop()]);
  assert.deepEqual(jobs, [['list', 'cyrene'], ['render', 'mini-cyrene'], ['list', 'mem'], 'stopped']);
});

test('disconnecting an active request signals abort and the next job waits for cleanup', async t => {
  const started = Promise.withResolvers(), cleanup = Promise.withResolvers(), aborted = Promise.withResolvers();
  t.after(() => cleanup.resolve());
  const jobs = [];
  const { call, waitDepth } = await fixture(t, async (_method, { options }, { signal }) => {
    jobs.push(options.character);
    if (jobs.length === 1) {
      started.resolve();
      await once(signal, 'abort');
      aborted.resolve(signal.reason);
      await cleanup.promise;
      signal.throwIfAborted();
    }
    return { character: options.character };
  });
  const controller = new AbortController();
  const first = call('/list', { character: 'mem' }, { signal: controller.signal });
  await started.promise;
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal((await aborted.promise).code, 'RENDER_CANCELLED');
  const next = call('/list', { character: 'cyrene' });
  await waitDepth(1);
  assert.deepEqual(jobs, ['mem']);
  cleanup.resolve();
  assert.deepEqual((await next).body, { character: 'cyrene' });
});

test('an active timeout aborts the worker and returns an error instead of publishing its late result', { timeout: 5000 }, async t => {
  const aborted = Promise.withResolvers();
  const { call } = await fixture(t, async (_method, { options }, { signal }) => {
    if (options.character === 'mem') {
      await once(signal, 'abort');
      aborted.resolve(signal.reason);
    }
    return { character: options.character };
  });
  const expired = await call('/render', { options: { character: 'mem' } }, { headers: { 'x-render-timeout-ms': 100 } });
  assert.equal(expired.status, 408);
  assert.equal(expired.body.error.code, 'RENDER_TIMEOUT');
  assert.equal((await aborted.promise).code, 'RENDER_TIMEOUT');
  assert.deepEqual((await call('/list', { character: 'cyrene' })).body, { character: 'cyrene' });
});

test('idle shutdown waits for the last task to finish and invokes cleanup exactly once', { timeout: 5000 }, async t => {
  const stopped = Promise.withResolvers();
  let stops = 0;
  const { call, server, stop } = await fixture(t, async () => {
    await delay(180);
    return { ready: true };
  }, { idleMs: 100, onStop: () => { stops++; stopped.resolve(); } });
  assert.equal((await call('/list', { character: 'mem' })).status, 200);
  assert.equal(stops, 0);
  await stopped.promise;
  assert.equal(server.listening, false);
  await stop();
  assert.equal(stops, 1);
});
