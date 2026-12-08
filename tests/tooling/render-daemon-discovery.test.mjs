import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  daemonInstance, publishDiscovery, readDiscovery, removeDiscovery, sourceFingerprint, withStartupLock,
} from '../../scripts/lib/render-daemon-discovery.mjs';

const results = fileURLToPath(new URL('../../test-results/', import.meta.url));
async function fixture(t) {
  await mkdir(results, { recursive: true });
  const directory = await mkdtemp(path.join(results, 'discovery-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const instance = daemonInstance(path.join(directory, 'browser'), directory);
  const file = path.join(directory, path.basename(instance.file)), lock = path.join(directory, path.basename(instance.lock));
  const record = { version: 1, pid: process.pid, port: 12345, token: randomBytes(32).toString('hex'),
    webRoot: instance.webRoot, browser: instance.browser, sourceFingerprint: 'a'.repeat(64), startedAt: new Date().toISOString() };
  return { instance: { ...instance, directory, file, lock }, record };
}

test('discovery identity uses both absolute paths and rejects malformed or mismatched records', async t => {
  const { instance, record } = await fixture(t);
  const { webRoot, browser, instanceId, file } = instance;
  assert.equal(instanceId, createHash('sha256').update(webRoot + '\0' + browser).digest('hex').slice(0, 16));
  assert.notEqual(instanceId, daemonInstance(browser + '-other', webRoot).instanceId);
  assert.notEqual(instanceId, daemonInstance(browser, webRoot + '-other').instanceId);
  assert.equal(await readDiscovery(instance), null);
  await writeFile(file, '{');
  assert.equal(await readDiscovery(instance), null);
  for (const bad of [{ port: 0 }, { port: 65536 }, { pid: -1 }, { version: 2 }, { webRoot: 'other' },
    { browser: 'other' }, { token: 'short' }, { sourceFingerprint: '' }, { startedAt: null }]) {
    await writeFile(file, JSON.stringify({ ...record, ...bad }));
    assert.equal(await readDiscovery(instance), null);
  }
  await publishDiscovery(instance, record);
  assert.deepEqual(await readDiscovery(instance), record);
  if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777, 0o600);
  const next = { ...record, token: randomBytes(32).toString('hex') };
  await Promise.all([publishDiscovery(instance, next), removeDiscovery(instance, record)]);
  assert.equal(await removeDiscovery(instance, record), false);
  assert.deepEqual(await readDiscovery(instance), next);
  assert.equal(await removeDiscovery(instance, next), true);
  assert.deepEqual(await readdir(instance.directory), []);
});

test('fingerprint follows runtime additions, deletions, size and mtime, ignoring generated output', async t => {
  const { instance: { webRoot } } = await fixture(t);
  const files = ['package.json', 'render.html', 'src/characters/cyrene-waist.js', 'src/rendering/cyrene-waist-material.js',
    'scripts/render-daemon.mjs', 'scripts/lib/render-daemon-protocol.mjs', 'scripts/lib/render-daemon-http.mjs',
    'scripts/lib/render-daemon-discovery.mjs', 'scripts/lib/render-browser.mjs', 'scripts/lib/character-renderer.mjs'];
  for (const file of files) {
    await mkdir(path.dirname(path.join(webRoot, file)), { recursive: true });
    await writeFile(path.join(webRoot, file), 'one');
  }
  let previous = sourceFingerprint(webRoot);
  await writeFile(path.join(webRoot, 'shot.png'), 'ignored');
  assert.equal(sourceFingerprint(webRoot), previous);
  for (const file of files) {
    const target = path.join(webRoot, file);
    const original = (await stat(target)).mtime;
    await utimes(target, original, new Date(original.getTime() + 5000));
    const updated = sourceFingerprint(webRoot);
    assert.notEqual(updated, previous, file);
    const fixed = (await stat(target)).mtime;
    await writeFile(target, 'more bytes');
    await utimes(target, fixed, fixed);
    previous = sourceFingerprint(webRoot);
    assert.notEqual(previous, updated, file);
  }
  const extra = path.join(webRoot, 'src/another.js');
  await writeFile(extra, 'new');
  assert.notEqual(sourceFingerprint(webRoot), previous);
  await rm(extra);
  assert.equal(sourceFingerprint(webRoot), previous);
});

test('parallel cold clients recover a dead owner and publish exactly one instance', async t => {
  const { instance, record } = await fixture(t);
  await writeFile(instance.lock, JSON.stringify({ pid: 0x7fffffff }));
  const url = new URL('../../scripts/lib/render-daemon-discovery.mjs', import.meta.url);
  const worker = `
    import { withStartupLock, readDiscovery, publishDiscovery } from ${JSON.stringify(url.href)};
    import { setTimeout as delay } from 'node:timers/promises';
    const instance = JSON.parse(process.argv[1]);
    await withStartupLock(instance, AbortSignal.timeout(5000), async () => {
      const prior = await readDiscovery(instance);
      if (prior) return console.log(prior.pid);
      await delay(80);
      await publishDiscovery(instance, { ...JSON.parse(process.argv[2]), pid: process.pid });
      console.log(process.pid);
    });`;
  const workers = await Promise.all(Array.from({ length: 5 }, () => promisify(execFile)(process.execPath,
    ['--input-type=module', '-e', worker, JSON.stringify(instance), JSON.stringify(record)], { windowsHide: true, timeout: 10000 })));
  const ids = new Set(workers.map(worker => Number(worker.stdout)));
  assert.deepEqual([...ids], [(await readDiscovery(instance)).pid]);
  assert.deepEqual(await readdir(instance.directory), [path.basename(instance.file)]);
});

test('aborting a waiter preserves the owner, failed work releases it, expired locks can be reclaimed', async t => {
  const { instance } = await fixture(t);
  await assert.rejects(withStartupLock(instance, undefined, async () => {
    const owner = await readFile(instance.lock, 'utf8');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('cancelled waiter')), 25);
    try {
      await assert.rejects(withStartupLock(instance, controller.signal, () => assert.fail('double startup')), /cancelled waiter/);
    } finally { clearTimeout(timer); }
    assert.equal(await readFile(instance.lock, 'utf8'), owner);
    throw new Error('failed startup');
  }), /failed startup/);
  assert.deepEqual(await readdir(instance.directory), []);
  await writeFile(instance.lock, JSON.stringify({ pid: process.pid }));
  await utimes(instance.lock, 1, 1);
  assert.equal(await withStartupLock(instance, AbortSignal.timeout(2000), () => 'recovered'), 'recovered');
  assert.deepEqual(await readdir(instance.directory), []);
});
