import { chromium } from 'playwright-core';
import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { browserExecutable } from '../local-config.mjs';
import { pngDimensions } from '../lib/render-output.mjs';
import { checkFraming, measureSilhouette } from '../lib/rp-director-images.mjs';
import { verifyInventory } from '../runtime-assets.mjs';
import { RUNTIME_ASSETS } from '../../src/resources/runtime-assets.js';
import { normalizeRenderOptions } from '../../src/app/render-contract.js';
import { approvedPostures, assertCompanionPostures } from './companion-posture-expectations.mjs';

const args = process.argv.slice(2), opt = (key, fallback) => args.includes(key) ? args[args.indexOf(key) + 1] : fallback;
assert.ok(opt('--out'), '--out NEW_DIRECTORY is required');
const root = await realpath(opt('--root', 'dist')), output = path.resolve(opt('--out'));
await mkdir(path.dirname(output), { recursive: true }); await mkdir(output);
const inventory = JSON.parse(await readFile(path.join(root, 'asset-inventory.json'), 'utf8'));
const report = { root, filesVerified: await verifyInventory(root, inventory), serverStarted: false, checks: [], errors: [], passed: false };
const browser = await chromium.launch({ executablePath: browserExecutable(), headless: true, args: ['--enable-unsafe-swiftshader'] });
try {
  assert.deepEqual(inventory.entrypoints, RUNTIME_ASSETS);
  assert.ok(inventory.files.every(row => !row.file.startsWith('assets/aedes-elysiae-')));
  assert.ok((await readdir(path.join(root, 'assets'))).every(name => !name.startsWith('aedes-elysiae-')));
  report.checks.push('production inventory and asset directory contain only the current character bundles');
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const contentTypes = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream' };
  page.on('pageerror', e => report.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') report.errors.push(m.text()); });
  await page.route('**/*', async route => {
    const address = new URL(route.request().url());
    if (address.hostname !== 'rp-build.invalid') { report.errors.push(`Unexpected external request: ${address.href}`); return route.abort(); }
    try {
      const relative = decodeURIComponent(address.pathname.slice(1)) || 'index.html';
      const file = await realpath(path.resolve(root, relative));
      const child = path.relative(root, file);
      if (child.startsWith('..') || path.isAbsolute(child)) throw new Error('Request escapes build');
      await route.fulfill({ contentType: contentTypes[path.extname(file)] ?? 'application/octet-stream', body: await readFile(file) });
    } catch (error) { report.errors.push(String(error)); await route.fulfill({ status: 404, body: 'Not in production bundle' }); }
  });
  await page.goto('https://rp-build.invalid/');
  await page.waitForFunction(() => window.__CYRENE_DEMO__?.ready, null, { timeout: 120000 });
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    assert.equal(await page.evaluate(id => window.__CYRENE_DEMO__.selectCharacter(id), id), true);
    const s = await page.evaluate(() => window.__CYRENE_DEMO__.getState());
    assert.equal(s.characterId, id); assert.equal(s.attention.available, true); assert.deepEqual(s.shaderErrors, []);
    assert.equal(s.characterStyle.id, 'frontlit');
    assert.equal(s.characterStyle.defaultId, 'frontlit');
    assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setStylePreset('frontlit')), true);
    const autumn = await page.evaluate(() => window.__CYRENE_DEMO__.getState());
    assert.equal(autumn.characterStyle.id, 'frontlit'); assert.deepEqual(autumn.shaderErrors, []);
    if (id === 'cyrene') {
      assert.deepEqual(autumn.frontlitReference.details.map(row => [row.kind, row.status]),
        [['flowers', 'ready'], ['veil', 'ready'], ['face', 'ready']], 'Production refinement selectors must be verified');
      assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setCyreneForm('technique')), true);
      assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.getViewState().cyreneForm), 'technique');
      assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setCyreneForm('normal')), true);
    } else {
      const entry = 'assets/companions-v1/' + id + '/';
      const manifest = JSON.parse(await readFile(path.join(root, entry, 'manifest.json'), 'utf8'));
      const pack = inventory.files.find(row => row.file === entry + 'postures-v2.json');
      assert.ok(pack, 'Missing built posture sidecar for ' + id);
      assert.deepEqual(manifest.posturesV2MotionLibrary, { file: 'postures-v2.json', sha256: pack.sha256 });
      assert.equal(s.posturesV2Error, null);
      assert.ok(s.posturesV2MotionSource?.sources?.length);
      assertCompanionPostures(id, s.actionOptions);
      assert.ok(!s.actionOptions.some(row => ['heart_chest', 'hug_self'].includes(row.id)));
      assert.equal(autumn.characterRender.frontlitReference.enabled, true);
      assert.equal(autumn.characterRender.screenshotReference.enabled, false);
      assert.equal(autumn.bloom.enabled, false); assert.equal(autumn.surfaceDiffusionPipeline.enabled, false);
    }
    await page.locator('.stage-card').screenshot({ path: path.join(output, `${id}-production-frontlit.png`) });
    assert.equal(s.autoBlink, false);
    assert.equal(await page.locator('#panel-dynamics, #tear-motion-controls, #auto-blink, #panel-events, [data-skill="仅网页"]').count(), 0);
    assert.ok(s.capabilities.eyeEffects.includes('darkEyes'));
    assert.equal(s.capabilities.eyeEffects.includes('brightEyes'), id === 'cyrene');
    assert.equal(await page.locator('#expression-eye-layer [data-bright-eyes]').isVisible(), id === 'cyrene');
    assert.equal(await page.locator('#expression-mouth-options button').count(), 8);
    assert.equal(s.capabilities.eyeEffects.includes('sweat'), id !== 'cyrene');
    const patch = id === 'cyrene' ? { darkEyes: 1 } : { darkEyes: 1, sweat: 1 };
    assert.equal(await page.evaluate(patch => window.__CYRENE_DEMO__.viewer.setEyeEffects(patch), patch), true);
    if (id === 'cyrene') {
      await page.locator('#expression-eye-layer [data-bright-eyes]').click();
      const effects = await page.evaluate(() => window.__CYRENE_DEMO__.getViewState().eyeEffects);
      assert.equal(effects.brightEyes.requested, 1);
      assert.equal(effects.darkEyes.weight, 0);
    }
    if (id === 'cyrene') {
      for (const trail of ['drop', 'stream', 'off']) {
        await page.locator(`#expression-eye-layer [data-tear-trail="${trail}"]`).click();
        assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.getViewState().tearTrail), trail);
      }
      for (const sample of ['wink', 'ear_twitch']) await page.locator(`#expression-overlays [data-sample="${sample}"]`).click();
      await page.waitForFunction(() => !window.__CYRENE_DEMO__.getViewState().transitioning);
      const layers = await page.evaluate(() => window.__CYRENE_DEMO__.getViewState().expressionLayers);
      assert.deepEqual([layers.eye, layers.ears], ['wink', 'ear_twitch']);
      assert.deepEqual(await page.evaluate(() => window.__CYRENE_DEMO__.getViewState().shaderErrors), []);
    }
    assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setStylePreset('warm')), true);
    assert.equal((await page.evaluate(() => window.__CYRENE_DEMO__.getState())).characterStyle.id, 'warm');
    assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.viewer.resetCharacter()), true);
    const resetEffects = await page.evaluate(() => window.__CYRENE_DEMO__.getViewState().eyeEffects);
    for (const key of Object.keys(patch)) assert.equal(resetEffects[key].requested, 'auto');
    if (id === 'cyrene') assert.equal(resetEffects.brightEyes.requested, 'auto');
    else assert.equal('brightEyes' in resetEffects, false);
    assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.getViewState().autoBlink), false);
    assert.equal((await page.evaluate(() => window.__CYRENE_DEMO__.getState())).characterStyle.id, 'frontlit');
    assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setGaze('camera')), true);
    assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setHeadAttitude('tilt_left,chin_down')), true);
    assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setHeadAttitude('off')), true);
    report.checks.push(`${id}: actual production JS/textures/clips/attention/head attitude, autumn default, manual warm and character reset`);
  }
  assert.equal(await page.evaluate(() => window.__CYRENE_DEMO__.setStylePreset('frontlit')), true);
  const sceneRequests = [];
  page.on('request', r => { if (new URL(r.url()).pathname.startsWith('/assets/aedes-elysiae-')) sceneRequests.push(r.url()); });
  await page.goto('https://rp-build.invalid/?character=mem&sceneManifestUrl=%2Fassets%2Faedes-elysiae-v1-street%2Fmanifest.json');
  await page.waitForFunction(() => window.__CYRENE_DEMO__?.ready, null, { timeout: 120000 });
  assert.equal((await page.evaluate(() => window.__CYRENE_DEMO__.getViewState())).characterId, 'mem');
  assert.equal(await page.locator('#environment-select, #environment-choice').count(), 0);
  assert.deepEqual(sceneRequests, []); report.checks.push('legacy scene link loads the selected character without requesting scenery');
  // The third built HTML entry must use the same actual production renderer.
  await page.setViewportSize({ width: 512, height: 640 });
  const formRequests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === RUNTIME_ASSETS.technique) formRequests.push(request.url());
  });
  await page.goto('https://rp-build.invalid/render.html');
  await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__?.version === 1);
  await page.evaluate(options => window.__RP_CHARACTER_RENDER__.prepare(options),
    normalizeRenderOptions({ expression: 'happy', faceBlush: .3, tears: .7, darkEyes: .6, head: 'chin_down,tilt_left', gaze: 'camera', width: 512, height: 640 }));
  const captured = await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 });
  const captureState = await captured.jsonValue();
  assert.equal(captureState.form, 'normal');
  assert.equal(formRequests.length, 0);
  assert.equal(captureState.effectiveExpression, 'happy'); assert.equal(captureState.paused, true);
  assert.equal(captureState.faceBlush, .3); assert.equal(captureState.head, 'tilt_left,chin_down'); assert.ok(captureState.visiblePixels > 1000);
  assert.equal(captureState.panX, 0); assert.equal(captureState.panY, 0);
  assert.deepEqual(captureState.eyeEffects.tears, { requested: 1, weight: 1, left: 1, right: 1, closedLeft: 0, closedRight: 0, closedBead: 0 });
  assert.equal(captureState.eyeEffects.darkEyes.left, 1);
  assert.equal(captureState.eyeEffects.darkEyes.right, 1);
  assert.deepEqual(captureState.eyeEffects.brightEyes, { requested: 'auto', weight: 0, left: 0, right: 0 });
  assert.equal('sweat' in captureState.eyeEffects, false);
  await page.screenshot({ path: path.join(output, 'production-character-capture.png') });
  report.checks.push('dedicated production capture entry loads, settles actual face/blush, freezes and renders a nonblank character');
  const lit = normalizeRenderOptions({ expression: 'tender,wink_left,mouth_smirk', intensity: 'subtle',
    brightEyes: 1, gaze: 'camera', width: 512, height: 640 });
  await page.evaluate(options => window.__RP_CHARACTER_RENDER__.prepare(options, ['brightEyes']), lit);
  const litFrame = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
  assert.equal(litFrame.effectiveExpression, lit.expression);
  assert.deepEqual(litFrame.eyeEffects.brightEyes, { requested: 1, weight: 1, left: 0, right: 1 });
  assert.equal(litFrame.eyeEffects.darkEyes.weight, 0);
  assert.ok(litFrame.paused && litFrame.visiblePixels > 1000);
  await page.screenshot({ path: path.join(output, 'production-tender-bright.png') });
  report.checks.push('production tender, subtle smirk and wink show brightEyes on the open side only');
  const approved = normalizeRenderOptions({ character: 'cyrene', expression: 'hold_tears', posture: 'cup_ear', view: 'portrait', width: 512, height: 640 });
  await page.evaluate(options => window.__RP_CHARACTER_RENDER__.prepare(options), approved);
  const approvedFrame = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
  assert.equal(approvedFrame.effectiveExpression, 'hold_tears'); assert.equal(approvedFrame.posture, 'cup_ear');
  assert.deepEqual(approvedFrame.eyeEffects.tears, { requested: 'auto', weight: 1, left: 1, right: 1, closedLeft: 0, closedRight: 0, closedBead: 0 });
  assert.equal(approvedFrame.paused, true); assert.ok(approvedFrame.visiblePixels > 1000);
  await page.screenshot({ path: path.join(output, 'production-cup-ear-tears.png') });
  report.checks.push('approved adult expression and posture settle together in the built capture entry; production uses local 3D assets only');
  const catalog = await page.evaluate(() => window.__RP_CHARACTER_RENDER__.describe('cyrene'));
  assert.deepEqual(catalog.capabilities.forms, ['normal', 'technique']);
  await page.evaluate(options => window.__RP_CHARACTER_RENDER__.prepare(options),
    normalizeRenderOptions({ form: 'technique', gaze: 'up', width: 512, height: 640 }));
  const technique = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
  assert.equal(formRequests.length, 1);
  assert.equal(technique.form, 'technique'); assert.equal(technique.formSampleTime, 1.45);
  assert.equal(technique.gaze, 'up'); assert.ok(technique.paused && technique.visiblePixels > 1000);
  await page.screenshot({ path: path.join(output, 'production-technique.png') });
  report.checks.push('built capture loads headpieces only for technique and freezes upward gaze with the approved veil sample');
  const talk = catalog.postures.find(row => row.id === 'talk');
  assert.equal(talk.sampleTime, 2.05);
  const talkOptions = normalizeRenderOptions({ posture: 'talk', view: talk.recommendedView, zoom: talk.recommendedZoom,
    panX: talk.recommendedPan.x, panY: talk.recommendedPan.y, width: 512, height: 640 });
  await page.evaluate(opts => window.__RP_CHARACTER_RENDER__.prepare(opts), talkOptions);
  const talkFrame = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
  assert.equal(talkFrame.postureSampleTime, talk.sampleTime);
  assert.ok(Math.abs(talkFrame.panX - talkOptions.panX) < 1e-8 && Math.abs(talkFrame.panY - talkOptions.panY) < 1e-8);
  await page.screenshot({ path: path.join(output, 'production-talk.png') });
  report.checks.push('built renderer samples native adult talk at the catalog time with explicitly requested framing');
  const originalViewport = page.viewportSize();
  for (const [posture, expression, head, gaze, framing] of [
    ['wave', 'happy', 'tilt_left', 'camera'], ['shy_hands', 'shy', 'chin_down', 'camera'],
    ['reach_out', 'gentle', 'tilt_left', 'camera'], ['cheek_rest', 'gentle', 'off', 'camera'], ['shush', 'playful', 'off', 'left'],
    ['heart_chest', 'shy', 'tilt_left,chin_down', 'camera', [.733, .029, -.038]],
    ['hug_self', 'sad', 'chin_down,turn_right', 'camera', [.64, -.075, -.088]],
  ]) {
    const row = catalog.postures.find(row => row.id === posture);
    assert.ok(row?.loop);
    assert.equal(row.headAllowed, head !== 'off');
    assert.equal(row.sampleTime, undefined);
    if (framing) {
      assert.equal(row.recommendedView, 'portrait');
      assert.deepEqual([row.recommendedZoom, row.recommendedPan.x, row.recommendedPan.y], framing);
      await page.setViewportSize({ width: 864, height: 672 });
    }
    const options = normalizeRenderOptions({ posture, expression, head, gaze, view: row.recommendedView,
      zoom: row.recommendedZoom, panX: row.recommendedPan.x, panY: row.recommendedPan.y, ...page.viewportSize() });
    await page.evaluate(opts => window.__RP_CHARACTER_RENDER__.prepare(opts), options);
    const frame = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
    assert.equal(frame.posture, posture); assert.equal(frame.postureSampleTime, undefined);
    assert.equal(frame.effectiveExpression, expression); assert.equal(frame.head, head); assert.equal(frame.gaze, gaze);
    assert.equal(frame.paused, true); assert.ok(frame.visiblePixels > 1000);
    assert.equal(frame.view, options.view); assert.equal(frame.zoom, options.zoom);
    assert.ok(Math.abs(frame.panX - options.panX) < 1e-8 && Math.abs(frame.panY - options.panY) < 1e-8);
    const file = `production-${posture}.png`;
    const bytes = await page.screenshot({ path: path.join(output, file) });
    assert.deepEqual(pngDimensions(bytes), page.viewportSize());
    if (framing) {
      await page.locator('#character-render').evaluate(node => { node.style.visibility = 'hidden'; });
      const backdropBytes = await page.screenshot({ type: 'png' });
      await page.locator('#character-render').evaluate(node => { node.style.visibility = ''; });
      const silhouette = await page.evaluate(measureSilhouette, {
        base64: bytes.toString('base64'), backdropBase64: backdropBytes.toString('base64'),
      });
      assert.ok(checkFraming(silhouette, frame.view).passed, file + ' ' + JSON.stringify(silhouette.margins));
      report.checks.push(`${file} holds ${expression} with ${head} and clears the portrait edges at 864×672`);
    }
  }
  await page.setViewportSize(originalViewport);
  report.checks.push('built renderer holds the adult hand poses with recommended framing, independently chosen expressions, gaze and head attitudes');
  const closedOptions = normalizeRenderOptions({ expression: 'closed_smile', tears: .9, tearTrail: 'stream', width: 512, height: 640 });
  await page.evaluate(opts => window.__RP_CHARACTER_RENDER__.prepare(opts), closedOptions);
  const closedFrame = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
  assert.equal(closedFrame.tearTrail, 'stream');
  assert.deepEqual(closedFrame.eyeEffects.tears, { requested: 1, weight: 1, left: 0, right: 0, closedLeft: 1, closedRight: 1, closedBead: 0 });
  await page.screenshot({ path: path.join(output, 'production-closed-stream.png') });
  const hasAkimbo = inventory.files.some(row => row.file === 'assets/companions-v1/mem/akimbo.json');
  const companion = normalizeRenderOptions({ character: 'mem', expression: 'starry,wink_right,ear_asymmetric', intensity: 'subtle', tears: 1, darkEyes: 1, sweat: .1,
    posture: hasAkimbo ? 'akimbo' : 'observe', gaze: 'camera', azimuth: 12, zoom: .75, view: 'full', width: 512, height: 640 });
  await page.evaluate(options => window.__RP_CHARACTER_RENDER__.prepare(options), companion);
  const companionFrame = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
  assert.equal(companionFrame.effectiveExpression, companion.expression);
  assert.equal(companionFrame.expressionIntensity, 'subtle');
  assert.equal(companionFrame.posture, companion.posture);
  assert.equal(companionFrame.postureSampleTime, hasAkimbo ? 3.2 : 2.5);
  assert.equal(companionFrame.gaze, 'camera');
  assert.ok(companionFrame.eyeEffects.stars.left > .99999 && companionFrame.eyeEffects.stars.right < 1e-5);
  assert.ok(companionFrame.eyeEffects.tears.left > .99999 && companionFrame.eyeEffects.tears.right < 1e-5);
  assert.equal(companionFrame.eyeEffects.darkEyes.left, 1);
  assert.equal(companionFrame.eyeEffects.darkEyes.right, 0);
  assert.equal('brightEyes' in companionFrame.eyeEffects, false);
  assert.deepEqual(companionFrame.eyeEffects.sweat, { requested: .1, weight: 1 });
  assert.ok(companionFrame.visiblePixels > 1000);
  await page.screenshot({ path: path.join(output, 'production-mem-phase2.png') });
  report.checks.push(`production Mem ${companion.posture} frame with asymmetric ears, subtle face, native tears, stars and one-eye gaze`);
  for (const [character, posture, expression] of [['mini-cyrene', 'think', 'neutral'], ['mem', 'sad', 'ear_down']]) {
    const [, sample, zoom, panX, panY] = approvedPostures[character].find(([name]) => name === posture);
    const view = character === 'mem' ? 'full' : 'portrait';
    const options = normalizeRenderOptions({ character, posture, expression, view, zoom, panX, panY, width: 512, height: 640 });
    await page.evaluate(opts => window.__RP_CHARACTER_RENDER__.prepare(opts), options);
    const frame = await (await page.waitForFunction(() => window.__RP_CHARACTER_RENDER__.freezeWhenReady(), null, { timeout: 60000 })).jsonValue();
    assert.equal(frame.posture, posture);
    assert.equal(frame.postureSampleTime, sample / 60);
    assert.equal(frame.effectiveExpression, expression);
    assert.equal(frame.head, 'off');
    assert.ok(frame.paused && frame.visiblePixels > 1000);
    await page.screenshot({ path: path.join(output, `production-${character}-${posture}.png`) });
  }
  report.checks.push('both production sidecars match inventory, expose all eight approved postures and freeze Mini think and Mem sad with lowered ears');
  assert.deepEqual(report.errors, []); report.passed = true;
  console.log(JSON.stringify({ passed: true, files: report.filesVerified, checks: report.checks }, null, 2));
} catch (error) { report.failure = String(error.stack ?? error); process.exitCode = 1; console.error(report.failure); }
finally { await writeFile(path.join(output, 'production-verification.json'), JSON.stringify(report, null, 2)); await browser.close(); }
