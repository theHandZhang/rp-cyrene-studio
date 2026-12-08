import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { renderError } from '../../src/app/render-contract.js';
import { MAX_BODY } from './render-daemon-http.mjs';
import { daemonInstance, publishDiscovery, readDiscovery, removeDiscovery, sourceFingerprint, withStartupLock } from './render-daemon-discovery.mjs';

const entry = fileURLToPath(new URL('../render-daemon.mjs', import.meta.url));
const timeout = ms => renderError('RENDER_TIMEOUT', `Render exceeded ${ms} ms.`);

/** One budget covers discovery, the queue, rendering and local publication. */
export async function withDeadline(ms, caller, work) {
  const deadline = performance.now() + ms;
  const controller = new AbortController();
  const cancel = () => {
    const error = caller.reason;
    controller.abort(error instanceof Error && error.name !== 'AbortError' ? error
      : renderError('RENDER_CANCELLED', error?.message || 'Render interrupted by the caller.'));
  };
  if (caller?.aborted) cancel();
  else caller?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => controller.abort(timeout(ms)), ms);
  const { signal } = controller;
  const remaining = () => {
    const left = Math.ceil(deadline - performance.now());
    if (left <= 0) controller.abort(timeout(ms));
    signal.throwIfAborted();
    return left;
  };
  try {
    remaining();
    return await work({ signal, remaining });
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener('abort', cancel);
  }
}

// No proxy, URL parsing, redirects or caller-controlled hostname. Never put
// credentials on the command line or in a diagnostic.
export function daemonRequest({ port, token }, method, data, { signal, remaining }) {
  const body = data && JSON.stringify(data);
  const headers = { authorization: 'Bearer ' + token, 'x-render-timeout-ms': remaining() };
  if (body) {
    headers['content-type'] = 'application/json';
    headers['content-length'] = Buffer.byteLength(body);
  }
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, agent: false, signal, headers,
      method: method === 'health' ? 'GET' : 'POST', path: '/' + method }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          const packet = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (response.statusCode !== 200) {
            const { code, message, details } = packet.error ?? {};
            reject(renderError(code || 'DAEMON_HTTP_ERROR', message || 'Daemon request failed.', details));
          } else resolve(packet);
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

export async function probe(instance, budget) {
  const record = await readDiscovery(instance);
  if (!record) return null;
  try {
    const health = await daemonRequest(record, 'health', null, budget);
    return { record, health };
  } catch (error) {
    budget.signal.throwIfAborted();
    if (['ECONNREFUSED', 'ECONNRESET'].includes(error.code)) return null;
    throw error;
  }
}

export async function shutdown(instance, record, budget) {
  await daemonRequest(record, 'shutdown', {}, budget);
  while ((await readDiscovery(instance))?.token === record.token) {
    budget.remaining();
    await delay(25, undefined, { signal: budget.signal });
  }
}

async function launch(instance, budget) {
  const { signal, remaining } = budget;

  remaining();
  const child = spawn(process.execPath, [entry, '--background', '--browser', instance.browser], {
    cwd: instance.webRoot, windowsHide: true, detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  // Only the lock owner publishes. A late child of an aborted launcher
  // cannot overwrite the next launcher's discovery record.
  try {
    const record = await new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      const fail = error => { signal.removeEventListener('abort', abort); reject(error); };
      child.once('error', fail);
      child.once('exit', () => fail(new Error('Render daemon exited during startup.')));
      child.once('message', message => {
        signal.removeEventListener('abort', abort);
        if (message.record) resolve(message.record);
        else reject(new Error(message.error || 'Daemon startup failed.'));
      });
    });
    const health = await daemonRequest(record, 'health', null, budget);
    if (health.pid !== child.pid || health.stale || health.sourceFingerprint !== sourceFingerprint(instance.webRoot))
      throw new Error('New daemon failed its health check.');
    remaining();
    await publishDiscovery(instance, record);
    try {
      remaining();
      await new Promise((resolve, reject) => child.send('accept', error => error ? reject(error) : resolve()));
      return record;
    } catch (error) {
      await removeDiscovery(instance, record);
      throw error;
    }
  } finally {
    if (child.connected) child.disconnect();
    child.unref();
  }
}

export async function ensureDaemon(instance, budget) {
  const current = await probe(instance, budget);
  const fresh = state => state && !state.health.stale && state.health.sourceFingerprint === sourceFingerprint(instance.webRoot);
  if (fresh(current)) return current.record;
  return withStartupLock(instance, budget.signal, async () => {
    const state = await probe(instance, budget);
    if (fresh(state)) return state.record;
    if (state) await shutdown(instance, state.record, budget);
    else {
      const stale = await readDiscovery(instance);
      if (stale) await removeDiscovery(instance, stale);
    }
    return launch(instance, budget);
  });
}

export async function dispatch(browser, method, data, budget, isolated) {
  // An unbounded Node API ID can still require catalog validation. Preserve
  // its original error and allowedValues without relaxing the HTTP body cap.
  if (process.env.RP_ASSETS_RENDER_DAEMON === '0' || process.env.RP_ASSETS_RENDER_DEV_SERVER === '1'
    || Buffer.byteLength(JSON.stringify(data)) > MAX_BODY)
    return isolated();
  const instance = daemonInstance(browser);
  for (let attempt = 0; attempt < 2; attempt++) {
    let record;
    try { record = await ensureDaemon(instance, budget); }
    catch (error) {
      budget.remaining();
      if (['RENDER_TIMEOUT', 'RENDER_CANCELLED', 'RENDER_FALLBACK', 'INVALID_ARGS'].includes(error.code)) throw error;
      // Platform or launch restrictions must not make the offline CLI unusable.
      return isolated();
    }
    try { return await daemonRequest(record, method, data, budget); }
    catch (error) {
      budget.remaining();
      // A source edit or idle exit can race the health check. The service
      // never publishes files, so replaying a lost response is safe.
      if (attempt || !['DAEMON_STALE', 'ECONNREFUSED', 'ECONNRESET', 'DAEMON_STOPPING'].includes(error.code)) throw error;
    }
  }
}
