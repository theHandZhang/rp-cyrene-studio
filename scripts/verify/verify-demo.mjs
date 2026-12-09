import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { RUNTIME_ASSETS } from '../../src/resources/runtime-assets.js';
import { projectFiles } from '../lib/project-files.mjs';
import { browserExecutable, projectRoot } from '../local-config.mjs';
import { prepareDemoAssets } from '../demo-assets.mjs';
import { approvedPostures, legacyPostures } from './companion-posture-expectations.mjs';

const { values } = parseArgs({ options: { root: { type: 'string', default: 'dist-demo' } } });
const root = await realpath(values.root);
const files = new Set(projectFiles(root));
assert.deepEqual([...files].filter(name =>
  /^(?:render\.html|asset-inventory\.json|assets\/render-[^/]+\.js)$|\.map$/u.test(name)), []);
assert.match(await readFile(path.join(root, 'robots.txt'), 'utf8'), /^User-agent:\s*\*\s+Disallow:\s*\/\s*$/imu);
const expectedAssets = await prepareDemoAssets(path.join(projectRoot, 'public'));
for (const [name, bytes] of expectedAssets.files)
  assert.ok(bytes.equals(await readFile(path.join(root, name))), 'Incorrect demo asset: ' + name);
for (const name of files) {
  assert.ok(expectedAssets.files.has(name) || /^(?:index\.html|robots\.txt|assets\/[\w-]+\.(?:js|css))$/u.test(name),
    'Unexpected file in demo: ' + name);
  if (!name.endsWith('.js')) continue;
  const script = await readFile(path.join(root, name), 'utf8');
  assert.ok(!/render-character\.mjs|navigator\.clipboard|__CYRENE_DEMO__|__RP_CHARACTER_RENDER__/u.test(script),
    'Private integration code in ' + name);
}

// Exercise the built UI without a server or the private viewer bridge. Only
// regular files found under root are eligible for intercepted GET requests.
const origin = 'https://rp-demo.invalid';
const insecure = 'http://rp-demo.invalid';
const loaded = new Set(), errors = [];
const browser = await chromium.launch({ executablePath: browserExecutable(), args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 1080 } });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.context().routeWebSocket('**/*', socket => {
    errors.push('Unexpected WebSocket: ' + socket.url());
    return socket.close();
  });
  await page.context().route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    const file = url.pathname.slice(1) || 'index.html';
    const bootstrap = /^(?:index\.html|icon\.svg|assets\/[\w-]+\.(?:js|css))$/u.test(file);
    if ((url.origin !== origin && !(url.origin === insecure && bootstrap)) || req.method() !== 'GET' || !files.has(file)) {
      errors.push(`Unexpected request: ${req.method()} ${url.href}`);
      return route.abort();
    }
    loaded.add(url.pathname);
    await route.fulfill({ path: path.join(root, file) });
  });

  async function select(selector) {
    await page.locator(selector).click();
    await page.locator(selector + '[aria-pressed="true"]').waitFor({ timeout: 45000 });
  }
  await page.goto(insecure);
  await page.locator('#error-panel').waitFor({ state: 'visible' });
  assert.match(await page.locator('#error-message').innerText(), /HTTPS/u);
  assert.deepEqual(errors, []);
  loaded.clear();
  await page.goto(origin);
  const robots = await page.locator('meta[name="robots"]').getAttribute('content');
  for (const directive of ['noindex', 'nofollow', 'noarchive']) assert.ok(robots.split(/[,\s]+/u).includes(directive));
  const footer = await page.locator('footer').innerText();
  for (const credit of ['流云景', 'miHoYo', '非官方', '非商业']) assert.ok(footer.includes(credit), credit);
  for (const [id, posture] of [['cyrene', 'talk'], ['mini-cyrene', 'think'], ['mem', 'sad']]) {
    if (id !== 'cyrene') await page.locator('#tab-' + id).click();
    await page.locator(`#tab-${id}[aria-selected="true"]`).waitFor();
    await page.locator('#loading-panel').waitFor({ state: 'hidden', timeout: 120000 });
    assert.ok(await page.locator('#error-panel').isHidden(), await page.locator('#error-message').textContent());
    assert.ok(await page.locator('#avatar-canvas').isVisible());
    assert.equal(await page.evaluate(() => '__CYRENE_DEMO__' in window || '__RP_CHARACTER_RENDER__' in window), false);
    assert.equal(await page.locator('#panel-cli, #copy-command, #cli-command, #expression-selection-cli, [data-skill], .telemetry, .fps-block, .posture-telemetry').count(), 0);
    assert.doesNotMatch(await page.locator('body').innerText(), /\b(?:Skill|CLI)\b|render-character\.mjs/iu);
    if (id === 'cyrene') {
      await select('#cyrene-form-technique');
      await page.locator('#zoom-in').click();
      assert.equal(await page.locator('#zoom-level').innerText(), '125%');
    } else {
      const available = await page.locator('[data-posture], [data-posture-sample]').evaluateAll(buttons =>
        buttons.map(b => b.dataset.posture ?? b.dataset.postureSample));
      const expected = [...legacyPostures[id], ...approvedPostures[id].map(([name]) => name)];
      assert.deepEqual(available.sort(), expected.sort(), id + ' postures');
    }
    await select('[data-expression="shy"]');
    await select(`[data-posture-sample="${posture}"]`);
    assert.deepEqual(errors, []);
  }
  for (const url of Object.values(RUNTIME_ASSETS)) assert.ok(loaded.has(url), 'Not loaded: ' + url);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Mobile layout overflow');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: true, files: files.size, uniqueRequests: loaded.size, characters: 3 }));
} finally {
  await browser.close();
}
