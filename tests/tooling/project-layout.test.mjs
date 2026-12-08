import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { projectFiles } from '../../scripts/lib/project-files.mjs';
import * as publicViewer from '../../src/character-viewer.js';
import * as viewer from '../../src/viewer/character-viewer.js';
import * as publicStartup from '../../src/demo-startup.js';
import * as startup from '../../src/app/demo-startup.js';
import * as publicAssets from '../../src/runtime-assets.js';
import * as assets from '../../src/resources/runtime-assets.js';

const web = fileURLToPath(new URL('../../', import.meta.url));

test('documented integration paths are exact re-exports, not duplicated implementations', () => {
  for (const [facade, implementation] of [[publicViewer, viewer], [publicStartup, startup], [publicAssets, assets]]) {
    assert.deepEqual(Object.keys(facade), Object.keys(implementation));
    for (const name of Object.keys(facade)) assert.equal(facade[name], implementation[name]);
  }
});

test('all nested imports, browser module URLs and literal source-injection routes resolve', () => {
  let imports = 0;
  for (const area of ['src', 'scripts', 'tests']) {
    for (const name of projectFiles(path.join(web, area)).filter(n => /\.(?:js|mjs)$/u.test(n))) {
      const filename = path.join(web, area, name);
      const source = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const check = value => {
        let target;
        if (value.startsWith('.')) target = path.resolve(path.dirname(filename), value);
        else if (value.startsWith('/src/')) target = path.join(web, value.slice(1));
        if (target) {
          assert.ok(existsSync(target), `${area}/${name}: unresolved ${value}`);
          if (area === 'src') assert.ok(path.relative(path.join(web, 'src'), target).split(path.sep)[0] !== '..', 'Runtime may not depend on tests/offline tools');
          imports++;
        }
      };
      function visit(node) {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) check(node.moduleSpecifier.text);
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) check(node.arguments[0].text);
        if (area === 'scripts' && ts.isStringLiteral(node) && /^\*\*\/src\/.+\.js\*$/u.test(node.text)) check(node.text.slice(2, -1));
        ts.forEachChild(node, visit);
      }
      visit(source);
    }
  }
  assert.ok(imports > 300, 'Discovery must not silently stop at the top-level facades');
});

test('npm, type checking and QA reach the maintained modules and regression suites', () => {
  const pkg = JSON.parse(readFileSync(path.join(web, 'package.json'), 'utf8'));
  for (const command of Object.values(pkg.scripts)) {
    const script = /^node (scripts\/\S+\.mjs)/u.exec(command)?.[1];
    if (script) assert.ok(existsSync(path.join(web, script)), command);
  }
  for (const name of pkg.scripts['format:check'].split(' ').slice(2)) assert.ok(existsSync(path.join(web, name)), name);
  const config = JSON.parse(readFileSync(path.join(web, 'jsconfig.check.json'), 'utf8'));
  for (const name of config.include) {
    const source = readFileSync(path.join(web, name), 'utf8');
    assert.ok(config.compilerOptions.checkJs || /^\/\/ @ts-check\r?\n/u.test(source), name + ' must enable JS type checking');
  }
  for (const name of ['verify/verify-character-cli.mjs', 'verify/verify-production.mjs', 'verify/verify-render-reuse.mjs', 'verify/verify-skill-preview.mjs']) {
    assert.ok(existsSync(path.join(web, 'scripts', name)), name);
  }
  assert.ok(projectFiles(path.join(web, 'tests')).filter(n => n.endsWith('.test.mjs')).length >= 58, 'Do not lose pre-migration tests');
  for (const entry of ['index.html', 'render.html']) {
    const html = readFileSync(path.join(web, entry), 'utf8');
    for (const [, url] of html.matchAll(/src="(\/src\/[^"?]+)"/gu)) assert.ok(existsSync(path.join(web, url.slice(1))), url);
  }
});
