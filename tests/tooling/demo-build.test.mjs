import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import config from '../../vite.config.js';
import { projectRoot } from '../../scripts/local-config.mjs';
import { demoHtml, privateHtml } from '../../scripts/demo-html.mjs';
import { demoJson, prepareDemoAssets } from '../../scripts/demo-assets.mjs';
import { demoMode, motionDigest, optionalResourceTimeoutMs } from '../../src/resources/build-profile.js';
import { RUNTIME_ASSETS } from '../../src/resources/runtime-assets.js';

test('demo and private builds have disjoint outputs, verified before Vite cleanup', () => {
  for (const [mode, output, other] of [['demo', 'dist-demo', 'dist'], ['production', 'dist', 'dist-demo']]) {
    const { build, plugins, publicDir } = config({ command: 'build', mode });
    assert.equal(build.outDir, output);
    assert.equal(publicDir, false);
    assert.deepEqual(Object.keys(build.rolldownOptions.input), mode === 'demo' ? ['main'] : ['main', 'render']);
    const guard = plugins.find(plugin => plugin.configResolved);
    const check = (outDir, options) => guard.configResolved({ root: projectRoot, build: { outDir, ...options } });
    check(output);
    for (const dir of ['.', 'public', 'public/assets', other, other + '/assets'])
      assert.throws(() => check(dir), /overlap/u);
    if (mode === 'demo') assert.throws(() => check(output, { sourcemap: true }), /source maps/u);
  }
  assert.equal(demoMode, false);
  assert.equal(optionalResourceTimeoutMs, undefined);
  assert.equal(motionDigest('original'), 'original');
});

test('one shared page keeps commands private and credits visible', async () => {
  const source = await readFile(path.join(projectRoot, 'index.html'), 'utf8');
  const demo = demoHtml(source), local = privateHtml(source);
  assert.match(demo, /noindex, nofollow, noarchive/u);
  assert.doesNotMatch(demo, /panel-cli|copy-command|expression-selection-cli|class="telemetry"|Skill/u);
  assert.match(local, /id="cli-command"/u);
  assert.doesNotMatch(local, /noindex|非官方演示/u);
  for (const html of [local, demo]) {
    assert.match(html, /流云景.*miHoYo/u);
    assert.doesNotMatch(html, /<!--\/?(?:demo|private)/u);
  }
  assert.throws(() => demoHtml(source + '<!--private-->'), /marker/u);
});

test('demo removes offline paths and provenance without mutating private input', () => {
  const source = {
    model: 'avatar.glb', motionSource: { sources: [] }, provenance: { id: 1 },
    entries: [{ file: 'textures/a.png', win: 'D:\\data\\model', network: '\\\\server\\share' },
      { posix: '/home/avatar', uri: 'file:///tmp/reference', weight: 0 }],
  };
  const before = structuredClone(source);
  assert.deepEqual(JSON.parse(demoJson(source)), {
    model: 'avatar.glb', entries: [{ file: 'textures/a.png' }, { weight: 0 }],
  });
  assert.deepEqual(source, before);
});

test('sanitized motion bytes match both demo manifests and browser pins, original pins stay private', async () => {
  const root = path.join(projectRoot, 'public');
  const { files, motionHashes } = await prepareDemoAssets(root);
  assert.equal(Object.keys(motionHashes).length, 5);
  for (const url of [RUNTIME_ASSETS.mini, RUNTIME_ASSETS.mem]) {
    const file = url.slice(1);
    const source = JSON.parse(await readFile(path.join(root, file), 'utf8'));
    const demo = JSON.parse(files.get(file));
    assert.equal(source.modelSha256, demo.modelSha256);
    for (const field of ['motionLibrary', 'akimboMotionLibrary', 'posturesV2MotionLibrary']) {
      if (!source[field]) continue;
      const entry = demo[field], original = source[field].sha256;
      const bytes = files.get(path.posix.join(path.posix.dirname(file), entry.file));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256);
      assert.equal(entry.sha256, motionHashes[original]);
      assert.notEqual(original, entry.sha256);
      assert.ok(!Object.hasOwn(JSON.parse(bytes), 'motionSource'));
    }
  }
});
