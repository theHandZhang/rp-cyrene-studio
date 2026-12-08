import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { browserExecutable, localConfig } from '../../scripts/local-config.mjs';

test('local configuration supports BOM, environment override, explicit priority and clear missing-path errors', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rp-local-config-'));
  const previousConfig = process.env.RP_ASSETS_CONFIG, previousBrowser = process.env.RP_ASSETS_BROWSER;
  try {
    const config = path.join(root, 'config.json'), local = path.join(root, 'local.exe'), env = path.join(root, 'env.exe'), explicit = path.join(root, 'explicit.exe');
    for (const filename of [local, env, explicit]) await writeFile(filename, 'fixture');
    process.env.RP_ASSETS_CONFIG = config; delete process.env.RP_ASSETS_BROWSER;
    assert.deepEqual(localConfig(), {});
    await writeFile(config, '\uFEFF' + JSON.stringify({ browser: local }));
    assert.equal(browserExecutable(), local);
    process.env.RP_ASSETS_BROWSER = env; assert.equal(browserExecutable(), env);
    assert.equal(browserExecutable(explicit), explicit);
    process.env.RP_ASSETS_BROWSER = path.join(root, 'missing'); assert.throws(() => browserExecutable(), /missing/);
    assert.equal(browserExecutable(explicit), explicit, 'explicit CLI path must not evaluate a failing fallback');
    assert.throws(() => browserExecutable(root), /missing/);
    await writeFile(config, '[]'); delete process.env.RP_ASSETS_BROWSER; assert.throws(() => localConfig(), /JSON object/);
  } finally {
    if (previousConfig === undefined) delete process.env.RP_ASSETS_CONFIG; else process.env.RP_ASSETS_CONFIG = previousConfig;
    if (previousBrowser === undefined) delete process.env.RP_ASSETS_BROWSER; else process.env.RP_ASSETS_BROWSER = previousBrowser;
    await rm(root, { recursive: true, force: true });
  }
});

test('Windows autodetection finds the per-user Chrome installation without configuration', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rp-local-chrome-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const chrome = path.join(root, 'Google/Chrome/Application/chrome.exe');
  await mkdir(path.dirname(chrome), { recursive: true });
  await writeFile(chrome, 'fixture');
  const env = { ...process.env, PROGRAMFILES: path.join(root, 'programs'), 'PROGRAMFILES(X86)': path.join(root, 'x86'), LOCALAPPDATA: root,
    RP_ASSETS_CONFIG: path.join(root, 'no-config.json') };
  delete env.RP_ASSETS_BROWSER;
  t.mock.property(process, 'env', env);
  t.mock.property(process, 'platform', 'win32');
  assert.equal(browserExecutable(), chrome);
});
