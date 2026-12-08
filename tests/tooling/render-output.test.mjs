import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs, { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { renderOutputPath, renderResultPaths, pngDimensions, writeUniquePng } from '../../scripts/lib/render-output.mjs';
import { listCharacters, renderCharacter } from '../../scripts/lib/character-renderer.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rp-render-output-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('default outputs are unique and relative outputs resolve against the invoking cwd', () => {
  const root = path.resolve('sample-cwd');
  const a = renderOutputPath({ character: 'cyrene' }, root), b = renderOutputPath({ character: 'cyrene' }, root);
  assert.notEqual(a, b);
  assert.ok(a.startsWith(path.join(root, 'outputs', 'characters') + path.sep));
  assert.equal(renderOutputPath({ output: '人物/one.png' }, root), path.join(root, '人物/one.png'));
});

test('DSH destinations preserve the filesystem path after fragment splitting and one decode', () => {
  const cases = [
    ['win32', String.raw`D:\rp #100%\角色 %23%2F.png`, 'D:/rp #100%/角色 %23%2F.png',
      'D:/rp%20%23100%25/%E8%A7%92%E8%89%B2%20%2523%252F.png'],
    ['win32', String.raw`\\server\share\room #1\50%.png`, '//server/share/room #1/50%.png',
      '//server/share/room%20%231/50%25.png'],
    ['linux', '/tmp/角色 #100%/literal\\slash%20?#.png', '/tmp/角色 #100%/literal\\slash%20?#.png',
      '/tmp/%E8%A7%92%E8%89%B2%20%23100%25/literal%5Cslash%2520%3F%23.png'],
  ];
  for (const [platform, input, filePath, destination] of cases) {
    const result = renderResultPaths(input, platform);
    assert.deepEqual(result, { path: filePath, markdownPath: destination });
    assert.doesNotMatch(result.markdownPath, /[?#<>\s]/u);
    assert.equal(decodeURIComponent(result.markdownPath.split('#')[0]), result.path);
  }
});

test('output paths which DSH cannot represent are rejected before browser or filesystem use', async () => {
  for (const name of ['line\nbreak.png', 'control\x7f.png', 'lone-surrogate\ud800.png']) {
    assert.throws(() => renderResultPaths(`/tmp/${name}`, 'linux'), error => error.code === 'INVALID_ARGS');
    await assert.rejects(renderCharacter({ output: name, browser: 'does-not-exist' }), error => error.code === 'INVALID_ARGS');
  }
  await assert.rejects(renderCharacter({ output: 'ok.png', browser: 'does-not-exist' }, { cwd: 'bad\ncwd' }),
    error => error.code === 'INVALID_ARGS');
});

test('PNG headers are verified independently from the render receipt', () => {
  assert.deepEqual(pngDimensions(PNG), { width: 1, height: 1 });
  for (const value of [Buffer.alloc(0), Buffer.from('not png'), new Uint8Array(PNG)])
    assert.throws(() => pngDimensions(value), error => error.code === 'INVALID_PNG');
});

test('atomic publishing produces one complete regular PNG with no temporary leftovers', async t => {
  const root = await fixture(t), target = path.join(root, '中文 #100%', '角色 %23.png');
  await writeUniquePng(target, PNG);
  const { path: filePath, markdownPath } = renderResultPaths(target);
  assert.deepEqual(await readFile(filePath), PNG);
  assert.deepEqual(await readFile(decodeURIComponent(markdownPath)), PNG);
  assert.deepEqual(await readdir(path.dirname(target)), ['角色 %23.png']);
});

test('existing files and directories are never overwritten or removed', async t => {
  const root = await fixture(t), target = path.join(root, 'existing.png');
  await writeFile(target, 'sentinel');
  await assert.rejects(writeUniquePng(target, PNG), error => error.code === 'OUTPUT_EXISTS');
  assert.equal(await readFile(target, 'utf8'), 'sentinel');
  const directory = path.join(root, 'directory.png'); await mkdir(directory);
  await assert.rejects(writeUniquePng(directory, PNG), error => error.code === 'OUTPUT_EXISTS');
  assert.deepEqual((await readdir(root)).sort(), ['directory.png', 'existing.png']);
});

test('an unsupported hard link reports the filesystem error and cleans up the unpublished PNG', async t => {
  const root = await fixture(t), target = path.join(root, 'capture.png');
  for (const systemCode of ['EPERM', 'ENOTSUP', 'EXDEV']) {
    const link = t.mock.method(fs, 'link', async () => { throw Object.assign(new Error(), { code: systemCode }); });
    await assert.rejects(writeUniquePng(target, PNG), error => {
      assert.equal(error.code, 'OUTPUT_LINK_FAILED');
      assert.equal(error.details.systemCode, systemCode);
      assert.match(error.message, /output directory.*supports hard links/u);
      return true;
    });
    link.mock.restore();
    assert.deepEqual(await readdir(root), []);
  }
});

test('concurrent publications to the same path have exactly one winner without clobbering', async t => {
  const root = await fixture(t), target = path.join(root, 'race.png');
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => writeUniquePng(target, PNG)));
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
  for (const row of results.filter(row => row.status === 'rejected')) assert.equal(row.reason.code, 'OUTPUT_EXISTS');
  assert.deepEqual(await readFile(target), PNG);
  assert.deepEqual(await readdir(root), ['race.png']);
});

test('an already aborted request cannot publish any PNG', async t => {
  const root = await fixture(t), target = path.join(root, 'cancelled.png');
  const controller = new AbortController(); controller.abort(new Error('caller cancelled'));
  await assert.rejects(writeUniquePng(target, PNG, { signal: controller.signal }), /caller cancelled/);
  await assert.rejects(renderCharacter({ output: target }, { signal: controller.signal }), /caller cancelled/);
  assert.deepEqual(await readdir(root), []);
});

test('cancellation during loopback listen releases the port and the renderer process exits', async () => {
  const fixture = fileURLToPath(new URL('./fixtures/cancel-render-startup.mjs', import.meta.url));
  await promisify(execFile)(process.execPath, [fixture], {
    env: { ...process.env, RP_ASSETS_RENDER_DEV_SERVER: '0', RP_ASSETS_RENDER_DAEMON: '0' }, timeout: 30000, windowsHide: true,
  });
});

test('public function API rejects invalid requests and existing output before opening a browser', async t => {
  const root = await fixture(t), target = path.join(root, 'existing.png'); await writeFile(target, 'keep');
  await assert.rejects(renderCharacter({ output: target, browser: path.join(root, 'does-not-exist') }), error => error.code === 'OUTPUT_EXISTS');
  await assert.rejects(renderCharacter({ character: 'mem', intensity: 0 }), error => error.code === 'INVALID_ARGS');
  await assert.rejects(listCharacters({ width: 512 }), error => error.code === 'INVALID_ARGS');
  assert.equal(await readFile(target, 'utf8'), 'keep');
});

test('top-level catalog does not require assets or an installed browser', async () => {
  const catalog = await listCharacters({ browser: '/definitely-not-a-browser' });
  assert.deepEqual(catalog.characters.map(row => row.id), ['cyrene', 'mini-cyrene', 'mem']);
});
