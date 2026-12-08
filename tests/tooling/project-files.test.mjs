import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { projectFiles, sourceHashes } from '../../scripts/lib/project-files.mjs';

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'rp-source-tree-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function put(root, file, body = file) {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), body);
}

test('recursive discovery keeps same-named nested files distinct and sorted', t => {
  const root = fixture(t);
  for (const name of ['b/same.test.mjs', 'a/deep/one.test.mjs', 'a/same.test.mjs', 'top.js']) put(root, name);
  assert.deepEqual(projectFiles(root), ['a/deep/one.test.mjs', 'a/same.test.mjs', 'b/same.test.mjs', 'top.js']);
  assert.throws(() => projectFiles(path.join(root, 'missing')), /ENOENT/);
});

test('QA hashes cover nested runtime, tests, tools and all HTML entries, not private outputs', t => {
  const root = fixture(t);
  for (const name of ['index.html', 'render.html', 'package.json', 'package-lock.json', 'vite.config.js',
    'eslint.config.js', 'jsconfig.check.json', '.prettierrc.json', 'src/app/main.js', 'src/ui/style.css',
    'scripts/verify/check.mjs', 'tests/app/main.test.mjs', 'public/assets/private.glb', 'test-results/report.json']) put(root, name);
  const before = sourceHashes(root);
  assert.equal(Object.keys(before).length, 12);
  for (const name of ['src/app/main.js', 'src/ui/style.css', 'scripts/verify/check.mjs', 'tests/app/main.test.mjs', 'render.html']) {
    put(root, name, 'modified');
    assert.notEqual(sourceHashes(root)[name], before[name], name);
    put(root, name);
  }
  put(root, 'public/assets/private.glb', 'changed private fixture');
  put(root, 'test-results/report.json', 'changed generated fixture');
  assert.deepEqual(sourceHashes(root), before);
  put(root, 'src/app/nested/new.js');
  assert.ok(sourceHashes(root)['src/app/nested/new.js']);
  rmSync(path.join(root, 'src/app/main.js'));
  assert.equal(sourceHashes(root)['src/app/main.js'], undefined);
});
