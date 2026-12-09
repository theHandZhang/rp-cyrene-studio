import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { projectFiles } from '../../scripts/lib/project-files.mjs';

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
