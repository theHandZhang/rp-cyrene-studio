import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { browserExecutable } from './local-config.mjs';
import { createRenderBrowser } from './lib/render-browser.mjs';
import { createDaemonServer } from './lib/render-daemon-http.mjs';
import { daemonInstance, publishDiscovery, removeDiscovery, sourceFingerprint, withStartupLock } from './lib/render-daemon-discovery.mjs';
import { probe, shutdown, withDeadline } from './lib/render-daemon-protocol.mjs';
import { renderError } from '../src/app/render-contract.js';

const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  browser: { type: 'string' }, port: { type: 'string' }, 'idle-ms': { type: 'string' }, background: { type: 'boolean' },
} });
const [command = 'start'] = positionals;
const instance = daemonInstance(browserExecutable(values.browser));
const output = value => process.stdout.write(JSON.stringify(value) + '\n');

async function serve() {
  const port = Number(values.port ?? 0);
  const idleMs = Number(values['idle-ms'] ?? process.env.RP_ASSETS_RENDER_DAEMON_IDLE_MS ?? 600000);
  if (!Number.isInteger(port) || port < 0 || port > 65535 || port === 4175) throw new Error('Invalid or reserved daemon port.');
  if (!Number.isInteger(idleMs) || idleMs < 1 || idleMs > 2147483647) throw new Error('Invalid idle timeout.');
  const fingerprint = sourceFingerprint();
  const token = randomBytes(32).toString('hex');
  const browser = createRenderBrowser(instance.browser);
  const stale = () => sourceFingerprint() !== fingerprint;
  let record, published;
  const { server, stop } = createDaemonServer({
    token, idleMs,
    health: () => ({ pid: process.pid, sourceFingerprint: fingerprint, stale: stale(), loadedCharacters: browser.loadedCharacters }),
    run(method, input, context) {
      // Check again at the front of the FIFO. Sources may have changed since
      // discovery or while this job was waiting behind another render.
      if (stale()) throw renderError('DAEMON_STALE', 'Renderer sources changed. Restart the daemon.');
      return browser.run(method, input, context);
    },
    async onStop() {
      try { await browser.close(); }
      finally {
        await published;
        if (record) await removeDiscovery(instance, record);
      }
    },
  });
  const fail = error => { console.error(error.message); process.exitCode = 1; };
  const quit = () => { void stop().catch(fail); };
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  server.on('error', fail);
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
  record = { version: 1, pid: process.pid, port: server.address().port, token, webRoot: instance.webRoot,
    browser: instance.browser, sourceFingerprint: fingerprint, startedAt: new Date().toISOString() };
  try {
    if (values.background) {
      if (!process.connected) return quit();
      let accepted = false;
      process.once('message', message => { accepted = message === 'accept'; });
      process.once('disconnect', () => { if (!accepted) quit(); });
      process.send({ record }, error => { if (error) quit(); });
    } else {
      published = publishDiscovery(instance, record);
      await published;
      output({ running: true, pid: record.pid, port: record.port, idleMs });
    }
  } catch (error) {
    await stop();
    throw error;
  }
}

async function manage(budget) {
  const state = await probe(instance, budget);
  if (command === 'start') {
    if (state) throw new Error('Render daemon already running. Use status or stop.');
    return serve();
  }
  if (!state) return output({ running: false });
  if (command === 'status') return output({ running: true, port: state.record.port, ...state.health });
  await shutdown(instance, state.record, budget);
  output({ running: false, stopped: state.record.pid });
}

try {
  if (positionals.length > 1 || !['start', 'status', 'stop'].includes(command))
    throw new Error('Expected start, status or stop.');
  if (values.background) {
    if (!process.send) throw new Error('Background startup requires a parent IPC channel.');
    // The parent holds the per-instance startup lock until the health probe.
    await serve();
  } else {
    await withDeadline(command === 'stop' ? 600000 : 10000, undefined, budget =>
      command === 'status' ? manage(budget) : withStartupLock(instance, budget.signal, () => manage(budget)));
  }
} catch (error) {
  if (process.connected) process.send({ error: error.message });
  else console.error(error.message);
  process.exitCode = 1;
}
