import { createHash, randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { projectFiles } from './project-files.mjs';

const web = fileURLToPath(new URL('../../', import.meta.url));

export function daemonInstance(browser, webRoot = web) {
  webRoot = path.resolve(webRoot);
  browser = path.resolve(browser);
  const instanceId = createHash('sha256').update(webRoot + '\0' + browser).digest('hex').slice(0, 16);
  const directory = path.join(tmpdir(), 'rp-assets-render-daemon');
  const prefix = path.join(directory, 'daemon-' + instanceId);
  return { instanceId, webRoot, browser, directory, file: prefix + '.json', lock: prefix + '.lock' };
}

export function sourceFingerprint(webRoot = web) {
  const files = ['render.html', 'package.json', 'scripts/render-daemon.mjs',
    ...projectFiles(path.join(webRoot, 'src')).map(name => 'src/' + name),
    ...projectFiles(path.join(webRoot, 'scripts/lib')).filter(name =>
      /^(?:render-daemon-.*|render-browser|character-renderer)\.mjs$/u.test(name)).map(name => 'scripts/lib/' + name)];
  const hash = createHash('sha256');
  for (const name of files) {
    const { mtimeMs, size } = statSync(path.join(webRoot, name));
    hash.update(JSON.stringify([name, mtimeMs, size]));
  }
  return hash.digest('hex');
}

function valid(instance, record) {
  return record?.version === 1 && record.webRoot === instance.webRoot && record.browser === instance.browser
    && Number.isInteger(record.pid) && record.pid > 0 && record.pid <= 0x7fffffff
    && Number.isInteger(record.port) && record.port > 0 && record.port <= 65535
    && typeof record.token === 'string' && /^[a-f0-9]{64}$/u.test(record.token)
    && typeof record.sourceFingerprint === 'string' && /^[a-f0-9]{64}$/u.test(record.sourceFingerprint)
    && typeof record.startedAt === 'string' && Number.isFinite(Date.parse(record.startedAt));
}

async function json(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}
export async function readDiscovery(instance) {
  if (process.getuid) {
    try {
      const dir = await lstat(instance.directory), file = await lstat(instance.file);
      if (!dir.isDirectory() || !file.isFile() || !privateToUser(dir) || !privateToUser(file)) return null;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  const record = await json(instance.file);
  return valid(instance, record) ? record : null;
}

function privateToUser(stat) {
  return !process.getuid || (stat.uid === process.getuid() && !(stat.mode & 0o077));
}

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid > 0x7fffffff) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

async function wait(ms, signal) {
  try { await delay(ms, undefined, { signal: signal ?? undefined }); }
  catch (error) { throw signal?.reason ?? error; }
}

async function removeEmpty(directory) {
  // A competing Windows client may still have the directory open while
  // inspecting the owner. Retry only empty-directory removal, never a marker.
  for (let attempt = 0; ; attempt++) {
    try { return await rmdir(directory); }
    catch (error) {
      if (['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) return;
      if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error.code) || attempt >= 4) throw error;
      await delay(10 * (attempt + 1));
    }
  }
}

// Serialize only metadata changes. In particular a daemon must be able to
// publish while its launching client still holds the longer-lived startup lock.
// Atomically install a nonempty directory. Two stale-owner removers can only
// unlink the observed marker, never a new owner's marker or nonempty directory.
async function mutate(instance, signal, work) {
  signal?.throwIfAborted();
  await mkdir(instance.directory, { recursive: true, mode: 0o700 });
  const dir = await lstat(instance.directory);
  if (!dir.isDirectory() || !privateToUser(dir))
    throw new Error('Render daemon discovery requires a private directory.');
  const guard = instance.lock + '.guard', staged = await mkdtemp(guard + '-');
  const marker = process.pid + '-' + randomUUID();
  const deadline = performance.now() + 5000;
  let owned = staged;
  try {
    await writeFile(path.join(staged, marker), '', { mode: 0o600, flag: 'wx' });
    for (;;) {
      signal?.throwIfAborted();
      try { await rename(staged, guard); owned = guard; break; }
      catch (error) {
        if (!['ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES'].includes(error.code) || performance.now() >= deadline) throw error;
      }
      try {
        const [other] = await readdir(guard);
        if (!other || !alive(Number(other.split('-')[0])) || Date.now() - (await lstat(path.join(guard, other))).mtimeMs > 30000) {
          if (other) await rm(path.join(guard, other), { force: true });
          await removeEmpty(guard);
          continue;
        }
      } catch (error) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
      }
      await wait(15, signal);
    }
    signal?.throwIfAborted();
    return await work();
  } finally {
    await rm(path.join(owned, marker), { force: true });
    await removeEmpty(owned);
  }
}

export async function publishDiscovery(instance, record) {
  if (!valid(instance, record)) throw new TypeError('Invalid render daemon discovery record.');
  return mutate(instance, null, async () => {
    const temp = instance.file + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, JSON.stringify(record), { mode: 0o600, flag: 'wx' });
      await rename(temp, instance.file);
    } finally { await rm(temp, { force: true }); }
  });
}

export async function removeDiscovery(instance, record) {
  return mutate(instance, null, async () => {
    const current = await readDiscovery(instance);
    if (!current || current.token !== record.token) return false;
    await rm(instance.file, { force: true });
    return true;
  });
}

export async function withStartupLock(instance, signal, work) {
  const owner = { pid: process.pid, id: randomUUID() };
  async function acquire() {
    const existing = await lstat(instance.lock).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing) {
      const previous = await json(instance.lock);
      if (alive(previous?.pid) && Date.now() - existing.mtimeMs < 120000) return false;
      await rm(instance.lock, { force: true });
    }
    await writeFile(instance.lock, JSON.stringify(owner), { mode: 0o600, flag: 'wx' });
    return true;
  }
  while (!await mutate(instance, signal, acquire)) await wait(50, signal);
  try {
    signal?.throwIfAborted();
    return await work();
  } finally {
    await mutate(instance, null, async () => {
      if ((await json(instance.lock))?.id === owner.id) await rm(instance.lock, { force: true });
    });
  }
}
