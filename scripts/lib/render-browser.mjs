import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserExecutable } from '../local-config.mjs';
import { RENDER_DEFAULTS, renderError } from '../../src/app/render-contract.js';

const web = fileURLToPath(new URL('../../', import.meta.url));
function unpack(packet) {
  if (!packet.ok) throw renderError(packet.error.code, packet.error.message, packet.error.details);
  return packet.value;
}
export async function bridgeCall(page, method, ...args) {
  return unpack(await page.evaluate(async ({ method, args }) => {
    try { return { ok: true, value: await globalThis.__RP_CHARACTER_RENDER__[method](...args) }; }
    catch (error) { return { ok: false, error: { code: error.code ?? 'RENDER_FAILED', message: error.message, details: error.details } }; }
  }, { method, args }));
}

/** The capture page owns the entire viewport. selectCharacter synchronizes
 * CSS dimensions before resetting the camera, even on a cache hit. */
export async function capturePage(page, options, requestedEyeEffects, remaining) {
  const { width, height } = options;
  const current = page.viewportSize();
  if (current.width !== width || current.height !== height) await page.setViewportSize({ width, height });
  remaining();
  await bridgeCall(page, 'prepare', options, requestedEyeEffects);
  remaining();
  const applied = await bridgeCall(page, 'freezeWhenReady');
  const bytes = await page.screenshot({ type: 'png', timeout: remaining() });
  return { bytes, applied };
}

// Only request validation failures leave a known-good page. A cancelled
// evaluate can still be mutating the scene, so discard its entire session.
const rejected = new Set(['INVALID_ARGS', 'INCOMPATIBLE_OPTIONS', 'UNSUPPORTED_OPTION',
  'UNSUPPORTED_EXPRESSION', 'UNSUPPORTED_POSTURE']);

function createSession(executablePath, persistent) {
  const tempRoot = path.resolve(tmpdir());
  const errors = [], warnings = [];
  let cache, server, browser, page, serverClosing, browserClosing;

  async function closeResources() {
    if (browser && !browserClosing) browserClosing = browser.close();
    if (server && !serverClosing) serverClosing = server.close();
    const closed = await Promise.allSettled([browserClosing, serverClosing].filter(Boolean));
    const errors = closed.filter(row => row.status === 'rejected').map(row => row.reason);
    if (errors.length) throw new AggregateError(errors, 'Unable to release render resources.');
  }

  async function removeCache() {
    if (!cache) return;
    const directory = path.resolve(cache);
    if (path.dirname(directory) !== tempRoot || !/^rp-character-render-[\w-]+$/u.test(path.basename(directory)))
      throw new Error('Unexpected render cache directory.');
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    cache = null;
  }

  async function close() {
    try { await closeResources(); }
    finally { await removeCache(); }
  }

  async function start({ width, height }, remaining) {
    const localDev = !persistent && process.env.RP_ASSETS_RENDER_DEV_SERVER === '1';
    const [{ chromium }, vite] = await Promise.all([import('playwright-core'), localDev ? null : import('vite')]);
    remaining();
    let origin = 'http://127.0.0.1:4175';
    // A long-lived asset server must not expose the project on a second
    // unauthenticated port. The daemon API token never enters Chromium.
    const assetKey = persistent ? randomBytes(32).toString('hex') : null;
    if (vite) {
      cache = await mkdtemp(path.join(tempRoot, 'rp-character-render-'));
      remaining();
      const startingServer = await vite.createServer({
        configFile: false, root: web, publicDir: path.join(web, 'public'), cacheDir: path.join(cache, 'vite'),
        logLevel: 'silent', clearScreen: false,
        plugins: assetKey ? [{
          name: 'private-capture-assets',
          configureServer(viteServer) {
            const expected = Buffer.from(assetKey);
            viteServer.middlewares.use((req, res, next) => {
              const supplied = Buffer.from(req.headers['x-render-asset-key'] ?? '');
              if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) return next();
              res.writeHead(403).end();
            });
          },
        }] : [],
        server: { cors: false, host: '127.0.0.1', port: 0, strictPort: true, hmr: false, watch: null, open: false },
        optimizeDeps: { noDiscovery: true, include: [] },
      });
      // Vite can still bind its socket after close() returns during startup.
      // Transfer ownership to the abort handler only once listen has settled.
      try {
        remaining();
        await startingServer.listen();
      } finally {
        server = startingServer;
      }
      remaining();
      const address = server.httpServer.address();
      if (!address || typeof address === 'string') throw renderError('SERVER_START_FAILED', 'No loopback render port was allocated.');
      origin = `http://127.0.0.1:${address.port}`;
    }
    browser = await chromium.launch({ executablePath, headless: true,
      handleSIGINT: !persistent, handleSIGTERM: !persistent, timeout: Math.min(30000, remaining()),
      args: ['--no-first-run', '--no-default-browser-check', '--enable-unsafe-swiftshader'] });
    remaining();
    page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    page.on('crash', () => errors.push('Render page crashed.'));
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => warnings.push(`${request.method()} ${new URL(request.url()).pathname}: ${request.failure()?.errorText}`));
    page.on('response', response => { if (response.status() >= 400) warnings.push(`${response.status()} ${new URL(response.url()).pathname}`); });
    // A local rendering job never needs an external server, analytics or model API.
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (assetKey && url.origin === origin)
        return route.continue({ headers: { ...route.request().headers(), 'x-render-asset-key': assetKey } });
      return url.origin === origin || ['data:', 'blob:'].includes(url.protocol) ? route.continue() : route.abort('blockedbyclient');
    });
    await page.goto(`${origin}/render.html`, { waitUntil: 'domcontentloaded', timeout: remaining() });
    const ready = await page.waitForFunction(() => globalThis.__RP_CHARACTER_RENDER__?.version === 1, null, { timeout: remaining() });
    await ready.dispose();
  }

  function healthy() {
    return page && !page.isClosed() && browser.isConnected() && !errors.length && !browserClosing;
  }

  async function execute(options, work, signal) {
    signal?.throwIfAborted();
    const timeoutMs = options.timeoutMs ?? RENDER_DEFAULTS.timeoutMs;
    const deadline = performance.now() + timeoutMs;
    const controller = new AbortController();
    const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    const timeout = () => renderError('RENDER_TIMEOUT', `Render exceeded ${timeoutMs} ms.`);
    const timer = setTimeout(() => controller.abort(timeout()), timeoutMs);
    function remaining() {
      active.throwIfAborted();
      const ms = Math.ceil(deadline - performance.now());
      if (ms <= 0) throw timeout();
      return ms;
    }
    // Closing the browser interrupts Playwright waits, including page.evaluate.
    // A late launch or bind is collected by close() once startup has unwound.
    const onAbort = () => { void closeResources().catch(() => {}); };
    active.addEventListener('abort', onAbort, { once: true });
    warnings.length = 0;
    try {
      if (!page) await start(options, remaining);
      remaining();
      const value = await work(page, remaining);
      remaining();
      if (errors.length) throw renderError('PAGE_ERROR', errors.join('\n'));
      if (warnings.length) value.warnings = [...new Set(warnings)].slice(0, 20);
      return value;
    } catch (error) {
      const failure = active.aborted ? active.reason
        : error.name === 'TimeoutError' ? renderError('RENDER_TIMEOUT', error.message) : error;
      if (persistent && !active.aborted && healthy() && rejected.has(failure.code)) throw failure;
      try { await close(); }
      catch (cleanup) { throw new AggregateError([failure, cleanup], failure.message, { cause: failure }); }
      throw failure;
    } finally {
      clearTimeout(timer);
      active.removeEventListener('abort', onAbort);
    }
  }
  return { execute, close, healthy };
}

/** Isolated mode owns a fresh session for one callback, including QA batches. */
export async function withRenderer(options, work, { signal } = {}) {
  signal?.throwIfAborted();
  const session = createSession(browserExecutable(options.browser), false);
  const result = await session.execute(options, work, signal);
  await session.close();
  return result;
}

/** The daemon serializes jobs and awaits the current operation before close. */
export function createRenderBrowser(browserPath) {
  let session;
  const loaded = new Set();
  async function close() {
    const previous = session;
    session = null;
    loaded.clear();
    await previous?.close();
  }
  return {
    async run(method, { options, requestedEyeEffects }, { signal } = {}) {
      signal?.throwIfAborted();
      if (session && !session.healthy()) await close();
      session ??= createSession(browserPath, true);
      const list = method === 'list';
      const viewport = list ? { ...options, width: 256, height: 256 } : options;
      try {
        return await session.execute(viewport, async (page, remaining) => {
          if (list) return bridgeCall(page, 'describe', options.character);
          const { bytes, applied } = await capturePage(page, options, requestedEyeEffects, remaining);
          return { applied, pngBase64: bytes.toString('base64') };
        }, signal);
      } finally {
        // Catalog validation happens after loading, even for a rejected pose.
        if (session.healthy()) loaded.add(options.character);
      }
    },
    close,
    get loadedCharacters() { return session?.healthy() ? [...loaded] : []; },
  };
}
