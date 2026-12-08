import assert from 'node:assert/strict';
import { appendFile, cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { daemonInstance, readDiscovery } from '../../scripts/lib/render-daemon-discovery.mjs';
import { dispatch, withDeadline } from '../../scripts/lib/render-daemon-protocol.mjs';

const web = fileURLToPath(new URL('../../', import.meta.url));

test('oversized Node API IDs reach isolated catalog validation before daemon discovery', async () => {
  for (const key of ['posture', 'expression']) {
    const data = { options: { [key]: 'a'.repeat(65536) }, requestedEyeEffects: [] };
    const original = Object.assign(new Error('Unknown ID'), { details: { allowedValues: ['idle'] } });
    // A null browser would fail immediately if dispatch attempted discovery.
    await assert.rejects(dispatch(null, 'render', data, null, () => { throw original; }), error => error === original);
  }
});

test('one lazy startup, changed sources restart the process, idle exit removes discovery', { timeout: 30000 }, async t => {
  // Private source copy exercises a real restart without touching the developer's
  // files, 4175 server or normal browser instance. Health needs no Chromium.
  const results = path.resolve(web, 'test-results');
  await mkdir(results, { recursive: true });
  const root = await mkdtemp(path.join(results, 'daemon-lifecycle-'));
  assert.equal(path.dirname(root), results);
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }));
  for (const item of ['src', 'package.json', 'render.html', 'scripts/lib', 'scripts/local-config.mjs', 'scripts/render-daemon.mjs'])
    await cp(path.join(web, item), path.join(root, item), { recursive: true });
  const { ensureDaemon, probe, shutdown } = await import(pathToFileURL(path.join(root, 'scripts/lib/render-daemon-protocol.mjs')));
  const instance = daemonInstance(process.execPath, root);
  const run = work => withDeadline(15000, null, work);
  const previous = process.env.RP_ASSETS_RENDER_DAEMON_IDLE_MS;
  process.env.RP_ASSETS_RENDER_DAEMON_IDLE_MS = '2000';
  try {
    const start = () => run(budget => ensureDaemon(instance, budget));
    const records = await Promise.all(Array.from({ length: 5 }, start));
    assert.equal(new Set(records.map(record => record.pid)).size, 1);
    const [first] = records;
    assert.equal(first.pid, (await readDiscovery(instance)).pid);
    await appendFile(path.join(root, 'src/characters/cyrene-waist.js'), '\n// test source refresh\n');
    const stale = await run(budget => probe(instance, budget));
    assert.equal(stale.health.stale, true);
    const next = await start();
    assert.notEqual(first.pid, next.pid);
    assert.notEqual(first.token, next.token);
    assert.notEqual(first.sourceFingerprint, next.sourceFingerprint);
    for (let i = 0; i < 100 && await readDiscovery(instance); i++) await delay(50);
    assert.equal(await readDiscovery(instance), null);
  } finally {
    if (previous === undefined) delete process.env.RP_ASSETS_RENDER_DAEMON_IDLE_MS;
    else process.env.RP_ASSETS_RENDER_DAEMON_IDLE_MS = previous;
    const record = await readDiscovery(instance);
    if (record) await run(budget => shutdown(instance, record, budget));
  }
});

test('deadline aborts waiting work and maps a default caller abort to RENDER_CANCELLED', async () => {
  const caller = new AbortController();
  const wait = ({ signal }) => delay(5000, undefined, { signal });
  const pending = withDeadline(1000, caller.signal, wait);
  caller.abort();
  await assert.rejects(pending, { code: 'RENDER_CANCELLED' });
  await assert.rejects(withDeadline(1, null, wait), { code: 'RENDER_TIMEOUT' });
});
