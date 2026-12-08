import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { EYE_EFFECT_DEFAULTS } from '../../src/animation/eye-effect-layer.js';
import { normalizeRenderOptions } from '../../src/app/render-contract.js';
import { CYRENE_WAIST_ASSETS, RUNTIME_ASSETS } from '../../src/resources/runtime-assets.js';
import { renderCharacter } from '../lib/character-renderer.mjs';
import { capturePage, withRenderer } from '../lib/render-browser.mjs';
import { comparePng, reuseShots } from '../lib/render-comparison.mjs';
import { writeUniquePng } from '../lib/render-output.mjs';

const { values: { out } } = parseArgs({ options: { out: { type: 'string' } } });
assert.ok(out, 'Usage: node scripts/verify/verify-render-reuse.mjs --out NEW_DIRECTORY');
const output = path.resolve(out);
await mkdir(path.dirname(output), { recursive: true });
await mkdir(output);
process.env.RP_ASSETS_RENDER_DAEMON = '0';
delete process.env.RP_ASSETS_RENDER_DEV_SERVER;
const report = { passed: false, output, shots: [], glbRequests: {} };
try {
  for (const { name, options } of reuseShots) {
    const start = performance.now();
    const cold = await renderCharacter({ ...options, output: path.join(output, name + '-cold.png') });
    assert.equal(cold.warnings, undefined);
    report.shots.push({ name, options, coldMs: Math.round(performance.now() - start), cold });
  }
  const session = await withRenderer(normalizeRenderOptions(reuseShots[0].options), async (page, remaining) => {
    page.on('request', request => {
      const { pathname } = new URL(request.url());
      if (pathname.endsWith('.glb')) report.glbRequests[pathname] = (report.glbRequests[pathname] ?? 0) + 1;
    });
    for (const row of report.shots) {
      const options = normalizeRenderOptions(row.options);
      const requested = Object.keys(EYE_EFFECT_DEFAULTS).filter(id => Object.hasOwn(row.options, id));
      const start = performance.now();
      const { bytes, applied } = await capturePage(page, options, requested, remaining);
      row.pageMs = Math.round(performance.now() - start);
      row.warm = { path: path.join(output, row.name + '-warm.png'), sha256: createHash('sha256').update(bytes).digest('hex'), applied };
      await writeUniquePng(row.warm.path, bytes);
      row.comparison = comparePng(await readFile(row.cold.path), bytes);
      assert.deepEqual(applied, row.cold.applied);
      assert.equal(applied.formSampleTime, options.form === 'technique' ? 1.45 : undefined);
      assert.equal(row.comparison.width, options.width);
      assert.equal(row.comparison.height, options.height);
      console.log(row.name, row.coldMs, row.pageMs, row.comparison.differentPixels);
    }
    // A cached catalog query must also avoid fetching actors or their sidecars again.
    for (const id of ['mini-cyrene', 'mem', 'cyrene']) {
      const catalog = await page.evaluate(character => window.__RP_CHARACTER_RENDER__.describe(character), id);
      assert.equal(catalog.character, id);
    }
    return {};
  });
  assert.equal(session.warnings, undefined);
  const [first, second] = report.shots.slice(-2).map(row => row.warm);
  assert.equal(first.sha256, second.sha256);
  assert.ok((await readFile(first.path)).equals(await readFile(second.path)));
  for (const asset of [RUNTIME_ASSETS.technique, CYRENE_WAIST_ASSETS.mesh.url]) assert.equal(report.glbRequests[asset], 1, asset);
  for (const [asset, count] of Object.entries(report.glbRequests)) assert.equal(count, 1, asset);
  const differences = report.shots.filter(row => row.comparison.differentPixels || !row.comparison.byteIdentical);
  assert.deepEqual(differences.map(row => row.name), [], 'Cold and reused captures must match');
  report.passed = true;
} catch (error) {
  report.error = String(error.stack ?? error);
  console.error(report.error);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify({ passed: report.passed, output, shots: report.shots.length }));
