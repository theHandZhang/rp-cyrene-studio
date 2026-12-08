import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDevSource, verifyDevSources } from '../../scripts/lib/dev-source-check.mjs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

test('dev source preflight ignores only Vite import rewriting and HMR prelude, not stale executable statements', () => {
  const original = `import './style.css';\nimport { f } from './helper.js';\nexport { x } from './helper.js';\nconst ready = false;\n`;
  const served = `import { createHotContext as __vite__createHotContext } from "/@vite/client";import.meta.hot = __vite__createHotContext("/src/app/main.js");import "/src/ui/style.css";\nimport { f } from "/src/helper.js?t=123";\nexport { x } from "/src/helper.js?t=123";\nconst ready = false;\n`;
  assert.equal(normalizeDevSource(original), normalizeDevSource(served));
  assert.notEqual(normalizeDevSource(original), normalizeDevSource(served.replace('const ready = false', 'const ready = true')));
  assert.notEqual(normalizeDevSource(original), normalizeDevSource(served.replace('{ f }', '{ changed }')));
});

test('preflight handles multiline specifiers and literal lazy imports without masking executable differences', () => {
  const disk = `import { a,\n  b as c } from './helper.js';\nconst load = () => import('./viewer.js');\nconst flag = false;`;
  const served = `import { a,\n  b as c } from "/src/helper.js?t=1";\nconst load = () => import("/src/viewer.js");\nconst flag = false;`;
  assert.equal(normalizeDevSource(disk), normalizeDevSource(served));
  for (const [before, after] of [['b as c', 'b as d'], ['flag = false', 'flag = true'], ['() =>', '(x) =>']]) {
    assert.notEqual(normalizeDevSource(disk), normalizeDevSource(served.replace(before, after)));
  }
  assert.notEqual(normalizeDevSource('import(pathA)'), normalizeDevSource('import(pathB)'));
});

async function tree(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'rp-dev-preflight-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'nested/deeper'), { recursive: true });
  await writeFile(path.join(root, 'main.js'), 'export const main = true;');
  await writeFile(path.join(root, 'nested/main.js'), 'export const nested = 1;');
  await writeFile(path.join(root, 'nested/deeper/style.css'), 'body{}');
  return root;
}

test('preflight checks nested same-name modules via their full browser paths', async t => {
  const root = await tree(t), urls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url.pathname);
    const body = url.pathname === '/src/main.js' ? 'export const main = true;' : 'export const nested = 1;';
    return new Response(body);
  });
  const report = await verifyDevSources('http://fixture.invalid/', root);
  assert.deepEqual(report.map(r => r.file), ['main.js', 'nested/main.js']);
  assert.deepEqual(urls, ['/src/main.js', '/src/nested/main.js']);
});

test('nested preflight failures cannot be hidden by successful top-level facades', async t => {
  const root = await tree(t);
  t.mock.method(globalThis, 'fetch', async url => new Response(url.pathname === '/src/main.js'
    ? 'export const main = true;' : 'export const nested = 999;'));
  await assert.rejects(verifyDevSources('http://fixture.invalid/', root), /stale.*nested\/main\.js/u);
});

test('nested preflight reports missing served modules instead of certifying a partial tree', async t => {
  const root = await tree(t);
  t.mock.method(globalThis, 'fetch', async url => url.pathname === '/src/main.js'
    ? new Response('export const main = true;') : new Response('not found', { status: 404 }));
  await assert.rejects(verifyDevSources('http://fixture.invalid/', root), /HTTP 404.*nested\/main\.js/u);
});
