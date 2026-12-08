import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { EYE_EFFECT_DEFAULTS } from '../../src/animation/eye-effect-layer.js';
import { normalizeRenderOptions, renderError } from '../../src/app/render-contract.js';

export const MAX_BODY = 64 * 1024;
const invalid = message => renderError('INVALID_ARGS', message);
const timeout = () => renderError('RENDER_TIMEOUT', 'Render request exceeded its time budget.');

function reply(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}

function fail(res, error, status) {
  const { code = 'RENDER_FAILED', message, details } = error;
  if (!status) {
    if (code === 'RENDER_TIMEOUT') status = 408;
    else if (code === 'RENDER_CANCELLED') status = 499;
    else if (code === 'PAYLOAD_TOO_LARGE') status = 413;
    else if (/^(INVALID_|UNSUPPORTED_|INCOMPATIBLE_|REQUEST_REJECTED)/u.test(code)) status = 400;
    else status = 500;
  }
  reply(res, status, { error: { code, message, details } });
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  const tooLarge = () => renderError('PAYLOAD_TOO_LARGE', 'Request exceeds 64 KiB.');
  if (Number(req.headers['content-length']) > MAX_BODY) throw tooLarge();
  // Preserve the socket long enough to return 413 for chunked uploads.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY) throw tooLarge();
    chunks.push(chunk);
  }
  if (!size) return null;
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw invalid('Expected a JSON request body.'); }
}

function validateJob(method, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid('Expected an object.');
  if (method === 'list') {
    if (Object.keys(body).length !== 1 || !Object.hasOwn(body, 'character')) throw invalid('Expected only character.');
    return { options: normalizeRenderOptions(body), requestedEyeEffects: [] };
  }
  const raw = body.options;
  if (Object.keys(body).some(key => !['options', 'requestedEyeEffects'].includes(key))
    || !raw || typeof raw !== 'object' || Object.hasOwn(raw, 'output') || Object.hasOwn(raw, 'browser'))
    throw invalid('Expected render options without file paths.');
  const options = normalizeRenderOptions(raw);
  const requestedEyeEffects = Object.keys(EYE_EFFECT_DEFAULTS).filter(id => Object.hasOwn(raw, id));
  const ids = body.requestedEyeEffects;
  if (ids !== undefined && (!Array.isArray(ids) || ids.length !== requestedEyeEffects.length
    || !requestedEyeEffects.every(id => ids.includes(id)))) throw invalid('Inconsistent requestedEyeEffects.');
  return { options, requestedEyeEffects };
}

/** The owner binds the server to loopback. One run() exclusively owns the page
 * until it has completed cancellation cleanup, even if the client left earlier. */
export function createDaemonServer({ token, idleMs, health, run, onStop }) {
  if (!token || typeof token !== 'string') throw new TypeError('A daemon token is required.');
  const expected = Buffer.from('Bearer ' + token);
  const queue = [], started = performance.now();
  let draining = null, stopping = null, idleTimer, idleAt;

  function stop() {
    if (!stopping) {
      clearTimeout(idleTimer);
      const closed = new Promise(resolve => server.close(resolve));
      stopping = Promise.all([closed, draining]).then(() => onStop());
    }
    return stopping;
  }
  function shutdown() { stop().catch(error => server.emit('error', error)); }
  function armIdle() {
    if (stopping) return;
    idleAt = performance.now() + idleMs;
    idleTimer = setTimeout(shutdown, idleMs);
  }
  async function drain() {
    while (queue.length) {
      const { method, input, signal, deadline, res, timer } = queue.shift();
      try {
        const left = Math.ceil(deadline - performance.now());
        if (left <= 0) throw timeout();
        input.options.timeoutMs = left;
        const result = await run(method, input, { signal });
        if (performance.now() >= deadline) throw timeout();
        reply(res, 200, result);
      } catch (error) { fail(res, error); }
      finally { clearTimeout(timer); }
    }
  }
  function enqueue(method, input, deadline, res) {
    const controller = new AbortController();
    const job = { method, input, deadline, res, signal: controller.signal };
    function cancel(error) {
      clearTimeout(job.timer);
      const index = queue.indexOf(job);
      if (index >= 0) queue.splice(index, 1);
      controller.abort(error);
      fail(res, error);
    }
    job.timer = setTimeout(() => cancel(timeout()), Math.max(1, Math.ceil(deadline - performance.now())));
    res.once('close', () => {
      if (!res.writableEnded) cancel(renderError('RENDER_CANCELLED', 'Client disconnected.'));
    });
    queue.push(job);
    if (!draining) {
      clearTimeout(idleTimer);
      draining = drain().finally(() => { draining = null; armIdle(); });
    }
  }
  async function handle(req, res) {
    const received = performance.now();
    if (Object.hasOwn(req.headers, 'origin')) return fail(res, renderError('FORBIDDEN', 'Origin is forbidden.'), 403);
    const auth = req.headersDistinct.authorization;
    const supplied = Buffer.from(auth?.length === 1 ? auth[0] : '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
      return fail(res, renderError('UNAUTHORIZED', 'Bearer token required.'), 401);
    const body = await readBody(req);
    if (res.destroyed) return;
    if (stopping) return fail(res, renderError('DAEMON_STOPPING', 'Daemon is shutting down.'), 503);
    const route = req.method + ' ' + req.url;
    if (route === 'GET /health' || route === 'POST /shutdown') {
      if (body !== null && (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length))
        throw invalid('Unexpected request fields.');
      if (route === 'POST /shutdown') {
        reply(res, 200, { ok: true });
        shutdown();
        return;
      }
      const now = performance.now();
      return reply(res, 200, { ...health(), ok: true, uptimeMs: Math.floor(now - started),
        queueDepth: queue.length, busy: Boolean(draining), idleRemainingMs: draining ? null : Math.max(0, Math.ceil(idleAt - now)) });
    }
    if (route !== 'POST /render' && route !== 'POST /list')
      return fail(res, renderError('NOT_FOUND', 'Unknown daemon endpoint.'), 404);
    const method = req.url.slice(1);
    const input = validateJob(method, body);
    const header = req.headers['x-render-timeout-ms'];
    if (header !== undefined && (!/^[1-9]\d{0,5}$/u.test(header) || Number(header) > 600000))
      throw invalid('Invalid render timeout.');
    enqueue(method, input, received + Number(header ?? input.options.timeoutMs), res);
  }
  const server = createServer({ requestTimeout: 10000, headersTimeout: 10000, connectionsCheckingInterval: 1000 }, (req, res) => {
    handle(req, res).catch(error => {
      if (!req.complete) { res.setHeader('Connection', 'close'); req.resume(); }
      fail(res, error);
    });
  });
  server.once('listening', armIdle);
  return { server, stop };
}
