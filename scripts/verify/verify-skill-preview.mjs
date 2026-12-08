import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { browserExecutable } from '../local-config.mjs';
import { parseRenderCli } from '../lib/render-cli.mjs';
import { RENDER_DEFAULTS, normalizeRenderOptions, validateLoadedRender } from '../../src/app/render-contract.js';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
assert.ok(values.out, 'Supply --out NEW_DIRECTORY');
const output = path.resolve(values.out);
await mkdir(path.dirname(output), { recursive: true });
await mkdir(output);
const report = { passed: false, commands: [], layouts: [], errors: [] };
const browser = await chromium.launch({ executablePath: browserExecutable(), args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 }, hasTouch: true });
  page.on('pageerror', error => report.errors.push(error.message));
  const state = () => page.evaluate(() => window.__CYRENE_DEMO__.getViewState());
  const click = selector => page.locator(selector).click();
  const settled = id => page.waitForFunction(id => {
    const s = window.__CYRENE_DEMO__?.getViewState();
    return s?.ready && s.characterId === id && s.previewSettled && !s.cyreneFormLoading;
  }, id, { timeout: 120000 });
  async function check(expected) {
    const command = await page.locator('#cli-command').textContent();
    assert.ok(command.startsWith('node scripts/render-character.mjs render'), command);
    const { options } = parseRenderCli(command.split(' ').slice(2));
    const s = await state();
    assert.equal(s.autoBlink, false);
    validateLoadedRender(normalizeRenderOptions(options), s);
    for (const [key, value] of Object.entries(options)) assert.notEqual(value, RENDER_DEFAULTS[key], key);
    for (const [key, value] of Object.entries(expected)) assert.equal(options[key], value, key + ' in ' + command);
    report.commands.push(command);
    return command;
  }
  async function layout(width, label) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1080 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForFunction(() => {
      const { width, height } = document.querySelector('#avatar-canvas').getBoundingClientRect();
      return Math.abs(width / height - .75) < .002 && Math.round(width) === window.__CYRENE_DEMO__.getViewState().viewport.width;
    });
    const result = await page.evaluate(() => {
      const controls = [...document.querySelectorAll('button, input, select, a')].filter(el => el.getClientRects().length);
      const bad = controls.filter(el => {
        const box = el.getBoundingClientRect();
        return box.width < 44 || box.height < 44 || box.left < 0 || box.right > innerWidth;
      }).map(el => el.id || el.textContent.trim());
      return { width: document.documentElement.scrollWidth, controls: controls.length, bad };
    });
    report.layouts.push({ label, ...result });
    assert.equal(result.width, width);
    assert.ok(result.controls > 70);
    assert.deepEqual(result.bad, []);
    const name = path.join(output, label + '-' + width);
    await page.screenshot({ path: name + '.png', fullPage: true, animations: 'disabled' });
    await page.locator('#panel-cli').scrollIntoViewIfNeeded();
    await page.screenshot({ path: name + '-command.png', animations: 'disabled' });
  }
  await page.goto('http://127.0.0.1:4175/?tearMotion=stelle', { waitUntil: 'domcontentloaded' });
  await settled('cyrene');
  const retired = '#panel-dynamics, #tear-motion-controls, #auto-blink, #panel-events, #event-json, #tear-stelle, #tear-stelle-stop, #tear-drop, #tear-stream, #wink-button, #ear-twitch-button, [data-skill="仅网页"], [data-head-gesture], [data-gesture], [data-attention-action]';
  assert.equal(await page.locator(retired).count(), 0);
  assert.equal(await check({}), 'node scripts/render-character.mjs render');
  assert.match(await page.locator('#cli-feedback').innerText(), /rp-character-studio 项目根目录/u);
  const start = await state();
  assert.equal(start.staticPreview, true);
  await page.waitForTimeout(400);
  assert.equal((await state()).bodyElapsed, start.bodyElapsed);
  assert.equal(start.blinkWeight, 0);
  // Toggling static preview off resumes live playback and auto-blink; toggling
  // back on re-settles to the exact deterministic Skill capture timestamp.
  await click('#static-preview-toggle');
  await page.waitForFunction(() => {
    const s = window.__CYRENE_DEMO__.getViewState();
    return s.staticPreview === false && s.previewSettled === false && s.autoBlink === true;
  });
  const liveBefore = (await state()).bodyElapsed;
  await page.waitForTimeout(250);
  assert.ok((await state()).bodyElapsed > liveBefore, 'Live mode must advance body animation');
  await click('#static-preview-toggle');
  await settled('cyrene');
  const refrozen = await state();
  assert.equal(refrozen.staticPreview, true);
  assert.equal(refrozen.autoBlink, false);
  assert.equal(refrozen.bodyElapsed, start.bodyElapsed);
  const scale = page.getByRole('combobox', { name: 'PNG 输出尺寸' });
  assert.equal(await scale.inputValue(), '1');
  await scale.selectOption('2');
  await check({ width: 1536, height: 2048 });
  await scale.selectOption('4');
  await check({ width: 3072, height: 4096 });
  assert.deepEqual((await state()).viewport, start.viewport);
  await layout(1440, 'desktop');
  await layout(390, 'mobile');
  await page.setViewportSize({ width: 1440, height: 1080 });
  await click('#cyrene-form-technique');
  await page.waitForFunction(() => window.__CYRENE_DEMO__.getViewState().cyreneFormSampleTime === 1.45);
  await check({ form: 'technique' });
  await click('[data-expression="shy"]');
  await click('[data-expression-intensity="subtle"]');
  await click('[data-tears="1"]');
  for (const id of ['wink_left', 'wink_right', 'wink']) {
    await click(id === 'wink' ? '[data-sample="wink"]' : '[data-expression="' + id + '"]');
    await check({ expression: 'shy,' + id, intensity: 'subtle', tears: 1 });
  }
  await click('[data-sample="ear_twitch"]');
  await settled('cyrene');
  const held = await state();
  assert.deepEqual(held.expressionLayers.sampleTimes, { wink: .235, ear_twitch: .15 });
  assert.equal(held.earTwitch.held, 'ear_twitch');
  assert.equal(held.eyeEffects.tears.closedBead, 1);
  for (const trail of ['drop', 'stream', 'off']) {
    await click('[data-tear-trail="' + trail + '"]');
    await check({ tearTrail: trail === 'off' ? undefined : trail, expression: 'shy,wink,ear_twitch' });
    assert.equal((await state()).eyeEffects.tears.closedBead, Number(trail === 'off'));
  }
  await click('[data-dark-eyes="1"]');
  await check({ darkEyes: 1, brightEyes: undefined });
  for (const selector of ['[data-bright-eyes]', '[data-gaze="up"]', '[data-head-attitude="chin_down"]',
    '[data-head-attitude="tilt_left"]', '[data-blush-preset="shy80"]', '[data-style-preset="warm"]',
    '[data-view="portrait"]', '#projection-toggle', '#zoom-in', '#rotate-right']) await click(selector);
  await page.locator('#avatar-canvas').press('ArrowUp');
  await click('#pan-right');
  await click('#pan-down');
  for (const posture of ['heart_chest', 'hug_self']) {
    await click('[data-posture="' + posture + '"]');
    await check({ posture, form: 'technique', gaze: 'up', head: 'tilt_left,chin_down', darkEyes: undefined,
      brightEyes: 1, style: 'warm', faceBlush: .8, earBlush: .65, view: 'portrait', projection: 'perspective',
      zoom: 1.25, azimuth: 15, elevation: 10, panX: .1, panY: -.1 });
  }
  await settled('cyrene');
  await layout(390, 'mobile-composed');
  const copied = await check({ posture: 'hug_self', panX: .1, panY: -.1, width: 3072, height: 4096 });
  // Substitute clipboard I/O so repeated QA runs leave the system clipboard intact.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: {
    writeText: async value => { window.__copied = value; },
  } }));
  await click('#copy-command');
  assert.equal(await page.evaluate(() => window.__copied), copied);
  assert.match(await page.locator('#cli-feedback').innerText(), /已复制.*rp-character-studio 项目根目录/u);
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
  await click('#copy-command');
  assert.equal(await page.evaluate(() => getSelection().toString()), copied);
  assert.match(await page.locator('#cli-feedback').innerText(), /手动复制/u);
  await scale.selectOption('1');
  await check({ width: undefined, height: undefined });
  await click('[data-posture="pray"]');
  await check({ posture: 'pray', head: undefined });
  await click('#reset-expression');
  await click('[data-expression-intensity="normal"]');
  await click('[data-expression="closed_smile"]');
  await check({ expression: 'closed_smile', gaze: undefined });
  for (const id of ['mini-cyrene', 'mem']) {
    await click('#tab-' + id);
    await settled(id);
    assert.equal(await check({ character: id }), 'node scripts/render-character.mjs render --character ' + id);
    await click('[data-gaze="up"]');
    await click('[data-head-attitude="chin_down"]');
    await click('[data-sweat="1"]');
    await click('[data-dark-eyes="1"]');
    for (const glyph of ['stars', 'hearts']) {
      if (!(await state()).capabilities.eyeEffects.includes(glyph)) continue;
      await page.selectOption('#iris-effect', glyph);
      await page.locator('#iris-strength-value').fill('65');
      const summary = await page.locator('#expression-selection-cli').innerText();
      assert.ok(summary.includes(`--${glyph} 0.65`), summary);
      await check({ character: id, [glyph]: .65, darkEyes: 1, sweat: 1, gaze: 'up', head: 'chin_down', form: undefined, earBlush: undefined });
    }
    const sample = page.locator('[data-posture-sample]').first();
    await sample.click();
    await check({ posture: await sample.getAttribute('data-posture-sample') });
    assert.equal((await state()).actionSample, true);
    assert.equal(await page.locator(retired).count(), 0);
  }
  await click('#tab-cyrene');
  await settled('cyrene');
  await check({ form: 'technique', posture: 'pray', gaze: undefined, head: undefined });
  assert.deepEqual(report.errors, []);
  report.passed = true;
} catch (error) {
  report.error = String(error.stack);
  throw error;
} finally {
  await browser.close();
  await writeFile(path.join(output, 'preview.json'), JSON.stringify(report, null, 2));
}
