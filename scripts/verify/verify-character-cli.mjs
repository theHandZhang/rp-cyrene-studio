import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { browserExecutable } from '../local-config.mjs';
import { renderCharacter } from '../lib/character-renderer.mjs';
import { verifyDirectorHandbook } from '../lib/director-handbook.mjs';
import { pngDimensions } from '../lib/render-output.mjs';
import { checkFraming, createStageBackdropCache, measureSilhouette } from '../lib/rp-director-images.mjs';
import { approvedPostures, assertCompanionPostures } from './companion-posture-expectations.mjs';
import { normalizeRenderOptions, validateCatalogRender } from '../../src/app/render-contract.js';

const args = process.argv.slice(2);
const index = args.indexOf('--out');
assert.ok(index >= 0 && args[index + 1], 'Usage: node scripts/verify/verify-character-cli.mjs --out NEW_DIRECTORY');
const output = path.resolve(args[index + 1]);
await mkdir(path.dirname(output), { recursive: true });
await mkdir(output); // Never overwrite a previous success or failure report.
const entry = fileURLToPath(new URL('../render-character.mjs', import.meta.url));
const execute = promisify(execFile);
const report = { passed: false, output, checks: [], samples: [], startedAt: new Date().toISOString() };
let browser;
async function cli(argv, expectedCode = null) {
  try {
    const result = await execute(process.execPath, [entry, ...argv], { cwd: output, windowsHide: true, timeout: 180000, maxBuffer: 1024 * 1024 });
    assert.equal(expectedCode, null, `Expected ${expectedCode} failure`);
    assert.equal(result.stderr, '', result.stderr);
    return JSON.parse(result.stdout.trim());
  } catch (error) {
    if (expectedCode === null || error.stdout === undefined) throw error;
    assert.equal(error.stdout, '', 'Failures must not print successful results to stdout');
    assert.notEqual(error.code, 0);
    const packet = JSON.parse(error.stderr.trim());
    assert.equal(packet.error.code, expectedCode, JSON.stringify(packet));
    return packet;
  }
}
try {
  const catalog = await cli(['list']);
  assert.equal(catalog.characters.length, 3); assert.equal(catalog.styles.length, 7);
  assert.equal(catalog.headModes.length, 7);
  assert.equal(catalog.defaults.form, 'normal');
  assert.equal(catalog.defaults.brightEyes, 'auto');
  assert.ok(catalog.gazeModes.includes('up'));
  const detailed = {};
  for (const character of catalog.characters) detailed[character.id] = await cli(['list', '--character', character.id]);
  report.handbook = await verifyDirectorHandbook(detailed);
  report.checks.push('director handbook commands, recipes and complete reference tables match all three loaded CLI catalogs');
  for (const loaded of Object.values(detailed)) {
    assert.deepEqual(loaded.capture.expressionIntensities, ['normal', 'subtle']);
    const mouths = loaded.expressions.filter(row => row.layer === 'mouth');
    assert.equal(mouths.length, 8);
    for (const id of ['mouth_grin', 'mouth_smirk']) assert.ok(mouths.find(row => row.id === id)?.allowsSubtle);
    const adult = loaded.character === 'cyrene';
    assert.equal(loaded.expressions.filter(row => row.layer === 'base').length, adult ? 26 : loaded.character === 'mem' ? 20 : 22);
    for (const id of adult ? ['stunned', 'tender', 'bite_lip'] : ['smug']) {
      const face = loaded.expressions.find(row => row.id === id && row.layer === 'base');
      assert.ok(face?.allowsSubtle && !face.occupiesEyes && !face.suppressesGaze, loaded.character + '/' + id);
      validateCatalogRender(normalizeRenderOptions({
        character: loaded.character, expression: id + ',wink_left,mouth_smirk', intensity: 'subtle', gaze: 'left',
      }), loaded);
    }
    assert.equal(loaded.expressions.filter(row => row.layer === 'brow').length, 5);
  }
  assert.equal(detailed.cyrene.postures.some(row => row.id === 'back_hands'), false);
  const talk = detailed.cyrene.postures.find(row => row.id === 'talk');
  assert.ok(talk && !talk.loop && Number.isFinite(talk.sampleTime));
  assert.equal(detailed.cyrene.excludedPostures.some(row => row.id === 'talk'), false);
  const handPoses = [
    { id: 'wave', face: 'happy', head: 'tilt_left', zoom: .76, panX: .035, panY: -.04 },
    { id: 'shy_hands', face: 'shy', head: 'chin_down', zoom: .79, panX: -.04, panY: -.04 },
    { id: 'heart_chest', face: 'shy', head: 'tilt_left,chin_down', zoom: .733, panX: .029, panY: -.038 },
    { id: 'hug_self', face: 'sad', head: 'chin_down,turn_right', zoom: .64, panX: -.075, panY: -.088 },
    { id: 'reach_out', face: 'gentle', head: 'tilt_left', zoom: .74, panX: .14, panY: -.045 },
    { id: 'cheek_rest', face: 'neutral', head: 'off', gaze: 'camera', zoom: .695, panX: 0, panY: -.092 },
    { id: 'shush', face: 'neutral', head: 'off', gaze: 'left', zoom: .685, panX: 0, panY: -.095 },
  ];
  for (const pose of handPoses) {
    const row = detailed.cyrene.postures.find(row => row.id === pose.id);
    assert.ok(row?.loop);
    assert.equal(row.headAllowed, pose.head !== 'off');
    assert.equal(row.sampleTime, undefined);
    assert.equal(row.recommendedView, 'portrait');
    assert.equal(row.recommendedZoom, pose.zoom);
    assert.deepEqual(row.recommendedPan, { x: pose.panX, y: pose.panY });
  }
  assert.equal(detailed.cyrene.capabilities.head, true);
  assert.deepEqual(detailed.cyrene.capabilities.eyeEffects, ['tears', 'darkEyes', 'brightEyes']);
  assert.equal(detailed.cyrene.capabilities.brightEyes, true);
  assert.equal(detailed.cyrene.postures.find(row => row.id === 'idle').headAllowed, true);
  assert.equal(detailed.cyrene.postures.find(row => row.id === 'pray').headAllowed, false);
  const companionSamples = [];
  for (const id of ['mini-cyrene', 'mem']) {
    assert.equal(detailed[id].capabilities.faceBlush, true); assert.equal(detailed[id].capabilities.earBlush, false);
    assert.equal(detailed[id].capabilities.head, true);
    assert.deepEqual(detailed[id].capabilities.eyeEffects, ['tears', 'stars', 'hearts', 'darkEyes', 'sweat']);
    for (const value of ['auto', '0', '1']) {
      const unsupported = await cli(['render', '--character', id, '--bright-eyes', value], 'UNSUPPORTED_OPTION');
      assert.equal(unsupported.error.details.suggestion, 'omit --bright-eyes');
    }
    for (const expression of id === 'mem' ? ['laugh'] : ['squeeze_eyes', 'cozy']) {
      const face = detailed[id].expressions.find(row => row.id === expression && row.layer === 'base');
      assert.ok(face?.occupiesEyes && face.suppressesGaze && !face.allowsSubtle, id + '/' + expression);
      const request = { character: id, expression };
      const check = patch => validateCatalogRender(normalizeRenderOptions({ ...request, ...patch }), detailed[id]);
      check({ tears: 1 });
      for (const [patch, suggestion] of [[{ intensity: 'subtle' }, '--intensity normal'],
        [{ expression: expression + ',wink_left' }, '--expression ' + expression]]) {
        assert.throws(() => check(patch), error => error.code === 'INCOMPATIBLE_OPTIONS' && error.details.suggestion === suggestion);
      }
      const occupied = await cli(['render', '--character', id, '--expression', expression, '--gaze', 'camera'], 'INCOMPATIBLE_OPTIONS');
      assert.equal(occupied.error.details.suggestion, '--gaze off');
    }
    assert.ok(detailed[id].expressions.some(row => row.id === 'happy'));
    assert.deepEqual(detailed[id].expressions.filter(row => row.layer === 'eye').map(row => row.id), ['wink_left', 'wink_right']);
    assertCompanionPostures(id, detailed[id].postures);
    const view = id === 'mem' ? 'full' : 'portrait';
    for (const [posture, frame, zoom, panX, panY] of approvedPostures[id]) {
      const row = detailed[id].postures.find(row => row.id === posture);
      assert.equal(row.headAllowed, false);
      assert.equal(row.recommendedView, view);
      assert.equal(row.recommendedZoom, zoom);
      assert.deepEqual(row.recommendedPan, { x: panX, y: panY });
      const face = posture === 'sad' ? 'ear_down' : 'neutral';
      companionSamples.push({
        name: id + '-' + posture, face, posture, sampleTime: frame / 60, panX, panY, view, zoom,
        size: { width: 768, height: 1024 },
        flags: ['--character', id, '--posture', posture, '--expression', face, '--view', view,
          '--zoom', String(zoom), '--pan-x=' + panX, '--pan-y=' + panY],
      });
    }
    const packet = await cli(['render', '--character', id, '--posture', approvedPostures[id][0][0],
      '--head', 'tilt_left'], 'INCOMPATIBLE_OPTIONS');
    assert.equal(packet.error.details.suggestion, '--head off');
  }
  assert.deepEqual(detailed.cyrene.capabilities.tearTrail, ['off', 'drop', 'stream']);
  assert.deepEqual(detailed.cyrene.capabilities.forms, ['normal', 'technique']);
  for (const id of ['mini-cyrene', 'mem']) {
    assert.deepEqual(detailed[id].capabilities.forms, []);
    for (const form of ['normal', 'technique']) {
      const packet = await cli(['render', '--character', id, '--form', form], 'UNSUPPORTED_OPTION');
      assert.equal(packet.error.details.suggestion, 'omit --form');
    }
    assert.deepEqual(detailed[id].capabilities.tearTrail, []);
    await cli(['render', '--character', id, '--tear-trail', 'stream'], 'UNSUPPORTED_OPTION');
    const allowedValues = detailed[id].postures.map(row => row.id);
    for (const pose of handPoses) {
      assert.ok(!allowedValues.includes(pose.id));
      const filename = `unsupported-${id}-${pose.id}.png`;
      const packet = await cli(['render', '--character', id, '--posture', pose.id, '--width', '128', '--height', '128', '--output', filename], 'UNSUPPORTED_POSTURE');
      assert.deepEqual(packet.error.details, { option: '--posture', allowedValues, suggestion: '--posture idle' });
      await assert.rejects(readFile(path.join(output, filename)), error => error.code === 'ENOENT');
    }
    validateCatalogRender(normalizeRenderOptions({ character: id, posture: 'idle' }), detailed[id]);
  }
  report.catalog = detailed;
  report.checks.push('CLI JSON-only roster and actual resource-verified capabilities for all three characters');
  report.checks.push('Mini and Mem reject adult hand poses including heart_chest and hug_self with their own allowed postures, valid idle recovery and no PNG');

  await cli(['render', '--width', '99999'], 'INVALID_ARGS');
  const removedBackground = await cli(['render', '--background', '#201C2C'], 'INVALID_ARGS');
  assert.deepEqual(removedBackground.error.details, { option: '--background', removeOptions: ['--background'], suggestion: 'omit --background' });
  for (const [flag, value] of [['--pan-x', '.35001'], ['--pan-y', '-.35001'], ['--pan-x', 'NaN'], ['--pan-y', 'Infinity']])
    await cli(['render', flag, value], 'INVALID_ARGS');
  await cli(['render', '--character', 'mem', '--ear-blush', '0'], 'UNSUPPORTED_OPTION');
  await cli(['render', '--hearts', '1'], 'UNSUPPORTED_OPTION');
  for (const value of ['0', '1', 'auto']) await cli(['render', '--sweat', value], 'UNSUPPORTED_OPTION');
  await cli(['render', '--dark-eyes', '-0.01'], 'INVALID_ARGS');
  await cli(['render', '--bright-eyes', 'on'], 'INVALID_ARGS');
  const irisConflict = await cli(['render', '--dark-eyes', '1', '--bright-eyes', '1'], 'INCOMPATIBLE_OPTIONS');
  assert.deepEqual(irisConflict.error.details.conflictingOptions, ['--dark-eyes', '--bright-eyes']);
  assert.equal(irisConflict.error.details.suggestion, '--dark-eyes 0');
  await cli(['render', '--character', 'mem', '--sweat', '1.01'], 'INVALID_ARGS');
  await cli(['render', '--character', 'mem', '--stars', '1', '--hearts', '1'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--tears', '1.1'], 'INVALID_ARGS');
  await cli(['render', '--intensity', '1'], 'INVALID_ARGS');
  for (const [id, base] of [['cyrene', 'calm_closed'], ['mini-cyrene', 'flustered'], ['mem', 'wink']])
    await cli(['render', '--character', id, '--expression', base, '--intensity', 'subtle'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--character', 'mini-cyrene', '--expression', 'ear_asymmetric'], 'UNSUPPORTED_EXPRESSION');
  await cli(['render', '--character', 'mem', '--expression', 'ear_up,ear_down'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--expression', 'wink_left,wink_right'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--expression', 'mouth_open,mouth_tight'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--character', 'mem', '--expression', 'brow_soft,brow_worried'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--character', 'mem', '--expression', 'puff_cheek,mouth_smile'], 'UNSUPPORTED_EXPRESSION');
  await cli(['render', '--head', 'unknown'], 'INVALID_ARGS');
  await cli(['render', '--head', 'tilt_left,tilt_right'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--head', 'off,chin_down'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--expression', 'missing', '--width', '128', '--height', '128'], 'UNSUPPORTED_EXPRESSION');
  await cli(['render', '--posture', 'back_hands', '--width', '128', '--height', '128'], 'UNSUPPORTED_POSTURE');
  await cli(['render', '--posture', 'think', '--head', 'tilt_left', '--width', '128', '--height', '128'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--posture', 'pray', '--head', 'chin_down', '--width', '128', '--height', '128'], 'INCOMPATIBLE_OPTIONS');
  for (const [posture, head] of [['cheek_rest', 'tilt_left'], ['shush', 'chin_down']]) {
    const filename = `incompatible-${posture}-${head}.png`;
    const packet = await cli(['render', '--posture', posture, '--head', head, '--output', filename], 'INCOMPATIBLE_OPTIONS');
    assert.match(packet.error.message, /restricts head attitude/);
    await assert.rejects(readFile(path.join(output, filename)), error => error.code === 'ENOENT');
  }
  await cli(['render', '--expression', 'closed_smile', '--gaze', 'camera', '--width', '128', '--height', '128'], 'INCOMPATIBLE_OPTIONS');
  await cli(['render', '--timeout-ms', '1', '--output', 'timeout.png'], 'RENDER_TIMEOUT');
  await assert.rejects(readFile(path.join(output, 'timeout.png')), error => error.code === 'ENOENT');
  report.checks.push('invalid input, exclusive capabilities, conflicting eye/head layers, contact-posture head blocks, closed-eye gaze, unknown expressions, one-shots and timeout fail without PNGs');

  const samples = [
    { name: '13-mem-curious', flags: ['--character', 'mem', '--expression', 'doubt,ear_asymmetric', '--intensity', 'subtle', '--posture', 'observe', '--view', 'full'], face: 'doubt,ear_asymmetric', intensity: 'subtle', posture: 'observe', sampleTime: 2.5 },
    { name: '14-cyrene-soft-wink', flags: ['--expression', 'shy,wink,ear_asymmetric', '--intensity', 'subtle'], face: 'shy,wink,ear_asymmetric', intensity: 'subtle' },
    { name: '10-cyrene-worried-smile', flags: ['--expression', 'happy,brow_worried,ear_down'], face: 'happy,brow_worried,ear_down' },
    { name: '11-mini-local', flags: ['--character', 'mini-cyrene', '--expression', 'mouth_tight,brow_worried', '--intensity', 'subtle'], face: 'mouth_tight,brow_worried', intensity: 'subtle' },
    { name: '12-mem-cocked', flags: ['--character', 'mem', '--expression', 'happy,brow_cocked,mouth_o'], face: 'happy,brow_cocked,mouth_o' },
    { name: '01-cyrene-shy', flags: ['--expression', 'shy,wink_left,ear_up', '--face-blush', '.4', '--ear-blush', '.25', '--gaze', 'camera', '--head', 'chin_down,tilt_left'], face: 'shy,wink_left,ear_up', head: 'tilt_left,chin_down' },
    { name: '02-cyrene-thinking', flags: ['--expression', 'doubt', '--posture', 'think', '--style', 'moonlight', '--view', 'closeup', '--azimuth', '-22'], face: 'doubt' },
    { name: '03-cyrene-playful', flags: ['--expression', 'playful,wink_right,ear_down', '--posture', 'akimbo', '--head', 'tilt_right,chin_up', '--tears', '.7', '--style', 'sunset', '--azimuth', '18', '--elevation', '5', '--projection', 'perspective', '--zoom', '.75'], face: 'playful,wink_right,ear_down', head: 'tilt_right,chin_up', tears: { requested: 1, weight: 1, left: 1, right: 0, closedLeft: 0, closedRight: 1, closedBead: 0 } },
    { name: '04-mini-happy', flags: ['--character', 'mini-cyrene', '--expression', 'happy', '--face-blush', '.65', '--head', 'tilt_left', '--view', 'full', '--style', 'warm'], face: 'happy', head: 'tilt_left' },
    { name: '05-mem-expectant', flags: ['--character', 'mem', '--expression', 'expectant', '--face-blush', '.8', '--head', 'turn_right', '--gaze', 'left', '--view', 'full', '--zoom', '.85', '--style', 'frontlit'], face: 'expectant', head: 'turn_right' },
    { name: '06-cyrene-prayer', flags: ['--posture', 'pray', '--expression', 'happy,wink,ear_twitch', '--view', 'portrait'], face: 'happy,wink,ear_twitch' },
    { name: '07-cyrene-closed-stream', trail: 'stream', flags: ['--expression', 'closed_smile', '--tears', '1', '--tear-trail', 'stream', '--zoom', '1.65', '--view', 'closeup'], face: 'closed_smile', tears: { requested: 1, weight: 1, left: 0, right: 0, closedLeft: 1, closedRight: 1, closedBead: 0 } },
    { name: '08-mini-wink-back-hands', flags: ['--character', 'mini-cyrene', '--expression', 'playful,wink_left', '--posture', 'back_hands', '--tears', '1', '--gaze', 'camera', '--view', 'portrait'], face: 'playful,wink_left', posture: 'back_hands', sampleTime: 3.45 },
    { name: '09-mem-yawn-observe', flags: ['--character', 'mem', '--expression', 'yawn', '--posture', 'observe', '--view', 'full', '--zoom', '.75'], face: 'yawn', posture: 'observe', sampleTime: 2.5 },
    { name: '15-cyrene-dark-eyes', flags: ['--expression', 'serious,mouth_tight', '--dark-eyes', '1', '--zoom', '1.4'],
      face: 'serious,mouth_tight', darkEyes: { requested: 1, weight: 1, left: 1, right: 1 } },
    { name: '16-mini-dark-sweat', flags: ['--character', 'mini-cyrene', '--expression', 'doubt,wink_left', '--dark-eyes', '.6', '--sweat', '1'],
      face: 'doubt,wink_left', darkEyes: { requested: 1, weight: 1, left: 0, right: 1 }, sweat: { requested: 1, weight: 1 } },
    { name: '17-mem-shy-no-sweat', flags: ['--character', 'mem', '--expression', 'shy', '--intensity', 'subtle', '--dark-eyes', '1', '--sweat', '0'],
      face: 'shy', intensity: 'subtle', darkEyes: { requested: 1, weight: 1, left: 1, right: 1 }, sweat: { requested: 0, weight: 0 } },
    { name: '18-mem-shy-auto-sweat', flags: ['--character', 'mem', '--expression', 'shy', '--intensity', 'subtle', '--dark-eyes', '1', '--sweat', 'auto'],
      face: 'shy', intensity: 'subtle', darkEyes: { requested: 1, weight: 1, left: 1, right: 1 }, sweat: { requested: 'auto', weight: 1 } },
    { name: '19-cyrene-talk', flags: ['--posture', 'talk', '--view', 'portrait', '--head', 'tilt_left', '--pan-x', '-.035', '--pan-y', '.02'],
      face: 'neutral', head: 'tilt_left', posture: 'talk', sampleTime: talk.sampleTime, panX: -.035, panY: .02 },
    { name: '20-cyrene-bright', flags: ['--expression', 'tender,wink_left', '--intensity', 'subtle', '--gaze', 'left',
      '--bright-eyes', '1', ...irisConflict.error.details.suggestion.split(' ')], face: 'tender,wink_left', intensity: 'subtle', gaze: 'left',
      brightEyes: { requested: 1, weight: 1, left: 0, right: 1 } },
    { name: '21-mini-grin', flags: ['--character', 'mini-cyrene', '--expression', 'puff_cheek,mouth_grin'], face: 'puff_cheek,mouth_grin' },
    { name: '22-mem-smirk', flags: ['--character', 'mem', '--expression', 'proud,mouth_smirk', '--intensity', 'subtle'],
      face: 'proud,mouth_smirk', intensity: 'subtle' },
    ...[['mini-cyrene', 'back_hands'], ['mem', 'akimbo']].map(([id, posture]) => ({
      name: id + '-up-head', face: 'neutral', posture, head: 'tilt_right,chin_down,turn_left', gaze: 'up',
      sampleTime: detailed[id].postures.find(row => row.id === posture).sampleTime,
      flags: ['--character', id, '--posture', posture, '--head', 'tilt_right,chin_down,turn_left', '--gaze', 'up', '--view', 'full'],
    })),
    ...companionSamples,
    ...handPoses.map(pose => ({
      name: 'cyrene-' + pose.id, posture: pose.id, face: pose.face, head: pose.head, gaze: pose.gaze ?? 'camera', panX: pose.panX, panY: pose.panY,
      view: 'portrait', zoom: pose.zoom, size: { width: 768, height: 1024 },
      flags: ['--posture', pose.id, '--expression', pose.face, '--head', pose.head, '--gaze', pose.gaze ?? 'camera',
        '--view', 'portrait', '--zoom', String(pose.zoom), '--pan-x', String(pose.panX), '--pan-y=' + pose.panY],
    })),
  ];
  for (const sample of samples) {
    const filename = sample === samples[0] ? `${sample.name} 角色#100%-%23.png` : `${sample.name}.png`;
    const size = sample.size ?? { width: 512, height: 640 };
    const argv = ['render', '--width', String(size.width), '--height', String(size.height), ...sample.flags, '--output', filename];
    const value = await cli(argv);
    assert.equal(path.basename(value.path), filename);
    assert.doesNotMatch(value.markdownPath, /[?#<>\s]/u);
    assert.equal(decodeURIComponent(value.markdownPath.split('#')[0]), value.path);
    assert.equal(value.mimeType, 'image/png');
    assert.equal(value.applied.form, 'normal');
    assert.equal(value.applied.effectiveExpression, sample.face);
    assert.equal(value.applied.expressionIntensity, sample.intensity ?? 'normal');
    assert.equal(value.applied.intensity, sample.intensity === 'subtle' ? .55 : 1);
    if (sample.name === '11-mini-local') assert.equal(value.applied.baseExpression, 'neutral');
    assert.equal(value.applied.head, sample.head ?? 'off');
    if (sample.gaze) assert.equal(value.applied.gaze, sample.gaze);
    if (sample.view) {
      assert.equal(value.applied.view, sample.view);
      assert.equal(value.applied.zoom, sample.zoom);
    }
    assert.ok(Math.abs(value.applied.panX - (sample.panX ?? 0)) < 1e-8);
    assert.ok(Math.abs(value.applied.panY - (sample.panY ?? 0)) < 1e-8);
    if (sample.posture) {
      assert.equal(value.applied.posture, sample.posture);
      assert.equal(value.applied.postureSampleTime, sample.sampleTime);
    }
    if (sample.name === '08-mini-wink-back-hands') {
      assert.equal(value.applied.gaze, 'camera');
      assert.ok(value.applied.eyeEffects.tears.left < 1e-5);
      assert.equal(value.applied.eyeEffects.tears.right, 1);
    }
    assert.equal(value.applied.tearTrail, sample.trail ?? 'off');
    if (sample.tears) assert.deepEqual(value.applied.eyeEffects.tears, sample.tears);
    assert.deepEqual(Object.keys(value.applied.eyeEffects), detailed[value.applied.character].capabilities.eyeEffects);
    if (value.applied.character === 'cyrene')
      assert.deepEqual(value.applied.eyeEffects.brightEyes, sample.brightEyes ?? { requested: 'auto', weight: 0, left: 0, right: 0 });
    if (sample.darkEyes) {
      const darkEyes = value.applied.eyeEffects.darkEyes;
      for (const [key, expected] of Object.entries(sample.darkEyes)) assert.equal(darkEyes[key], expected, `${sample.name} darkEyes.${key}`);
    }
    if (sample.sweat) assert.deepEqual(value.applied.eyeEffects.sweat, sample.sweat);
    if (sample.flags.includes('--face-blush')) assert.equal(value.applied.faceBlush, Number(sample.flags[sample.flags.indexOf('--face-blush') + 1]));
    if (sample.face.includes('ear_twitch')) assert.deepEqual(value.applied.sampleTimes, { wink: .235, ear_twitch: .15 });
    assert.equal(value.applied.paused, true);
    assert.ok(value.applied.visiblePixels > 1000);
    assert.deepEqual(pngDimensions(await readFile(value.path)), size);
    assert.equal(value.warnings, undefined, JSON.stringify(value.warnings));
    report.samples.push({ argv, ...value });
  }
  const technique = [];
  for (const n of [1, 2]) {
    const shot = await cli(['render', '--form', 'technique', '--view', 'full', '--projection', 'perspective',
      '--width', '512', '--height', '640', '--output', `technique-${n}.png`]);
    assert.equal(shot.applied.form, 'technique');
    assert.equal(shot.applied.formSampleTime, 1.45);
    assert.equal(shot.warnings, undefined);
    technique.push(shot);
  }
  assert.equal(technique[0].sha256, technique[1].sha256);
  assert.deepEqual(await readFile(technique[0].path), await readFile(technique[1].path));
  report.technique = technique;
  report.checks.push('Independent CLI captures of the technique form are byte-identical');
  const narrow = await cli(['render', '--character', 'mem', '--view', 'full', '--projection', 'perspective',
    '--zoom', '.5', '--width', '128', '--height', '4096', '--output', 'narrow-mem.png']);
  assert.deepEqual(pngDimensions(await readFile(narrow.path)), { width: 128, height: 4096 });
  assert.ok(narrow.applied.visiblePixels > 1000, 'Narrow perspective full view clipped the character');
  report.checks.push('narrow 1:32 perspective full view retains Mem at minimum zoom');
  const keep = await readFile(report.samples[0].path);
  await cli(['render', '--output', report.samples[0].path, '--browser', 'does-not-exist'], 'OUTPUT_EXISTS');
  assert.deepEqual(await readFile(report.samples[0].path), keep);
  report.checks.push('real CLI PNGs for three actors, companion gaze and sampled poses, styles, projection and blush; no clobber');
  report.checks.push('CLI dark irises on all three actors, held-wink side hidden, Mini native sweat on, Mem shy native sweat off and auto at subtle intensity');
  report.checks.push('Adult-only bright irises, replayed conflict repair, new mouth layers and occupied companion eye restrictions.');

  // Exercise the importable API and caller cancellation independently of the CLI wrapper.
  const controller = new AbortController();
  const pending = renderCharacter({ character: 'mem', output: path.join(output, 'cancelled.png') }, { signal: controller.signal });
  const cancel = setTimeout(() => controller.abort(new Error('verification cancellation')), 100);
  try { await assert.rejects(pending, /verification cancellation/); }
  finally { clearTimeout(cancel); }
  await assert.rejects(readFile(path.join(output, 'cancelled.png')), error => error.code === 'ENOENT');
  const pair = await Promise.all(['smile', 'proud'].map(expression => renderCharacter({ character: 'mini-cyrene', expression,
    darkEyes: .85, sweat: .2, panY: .08, width: 128, height: 160 }, { cwd: output })));
  assert.notEqual(pair[0].path, pair[1].path);
  for (const value of pair) {
    assert.deepEqual(pngDimensions(await readFile(value.path)), { width: 128, height: 160 });
    assert.equal(value.applied.eyeEffects.darkEyes.weight, 1);
    assert.ok(Math.abs(value.applied.panY - .08) < 1e-8);
    assert.deepEqual(value.applied.eyeEffects.sweat, { requested: .2, weight: 1 });
  }
  const drop = await renderCharacter({ expression: 'aggrieved', tearTrail: 'drop', tears: .7, width: 512, height: 640, output: 'aggrieved-drop.png' }, { cwd: output });
  assert.equal(drop.applied.tearTrail, 'drop'); assert.equal(drop.applied.eyeEffects.tears.weight, 1);
  assert.deepEqual(pngDimensions(await readFile(drop.path)), { width: 512, height: 640 });
  report.nodeDrop = drop;
  report.parallel = pair;
  report.checks.push('importable Node API: cancellation cleans up without publishing, concurrent calls keep independent state and unique outputs');

  // Independent PNG decoding: verify the actual saved alpha/colors, not only renderer metadata.
  browser = await chromium.launch({ executablePath: browserExecutable(), headless: true });
  const page = await browser.newPage();
  const backdropFor = createStageBackdropCache(page);
  for (const sample of report.samples) {
    const bytes = await readFile(sample.path);
    const base64 = bytes.toString('base64');
    const backdropBase64 = await backdropFor(sample.width, sample.height);
    const { character, posture, view } = sample.applied;
    if (approvedPostures[character]?.some(([name]) => name === posture)
      || (character === 'cyrene' && ['heart_chest', 'hug_self'].includes(posture))) {
      const silhouette = await page.evaluate(measureSilhouette, { base64, backdropBase64 });
      const framing = checkFraming(silhouette, view);
      assert.ok(framing.passed, character + '/' + posture + ' ' + JSON.stringify(silhouette.margins));
      sample.margins = silhouette.margins;
    }
    const pixels = await page.evaluate(async ({ base64, backdropBase64 }) => {
      async function decode(src) {
        const image = new Image(); image.src = `data:image/png;base64,${src}`; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
        return { width: image.width, height: image.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
      }
      const frame = await decode(base64);
      const backdrop = await decode(backdropBase64);
      let transparent = 0, visible = 0, different = 0, matchedBackdrop = 0;
      for (let i = 0; i < frame.data.length; i += 4) {
        if (frame.data[i + 3] < 255) transparent++;
        if (frame.data[i + 3] > 8) visible++;
        const delta = Math.max(Math.abs(frame.data[i] - backdrop.data[i]), Math.abs(frame.data[i + 1] - backdrop.data[i + 1]),
          Math.abs(frame.data[i + 2] - backdrop.data[i + 2]));
        if (delta === 0) matchedBackdrop++;
        else if (delta > 3) different++;
      }
      return { width: frame.width, height: frame.height, matchedBackdrop, transparent, visible, different };
    }, { base64, backdropBase64 });
    assert.equal(pixels.width, sample.width); assert.equal(pixels.height, sample.height);
    assert.equal(pixels.transparent, 0);
    assert.ok(pixels.matchedBackdrop > 1000);
    assert.ok(pixels.visible > 1000); assert.ok(pixels.different > 1000);
    sample.pngPixels = pixels;
  }
  assert.equal((await readdir(output)).some(name => name.endsWith('.tmp')), false);
  report.checks.push('all eight approved companion samples use the reviewed 60 Hz frames and framing, keep head locked and clear required PNG edges');
  report.checks.push('cyrene-heart_chest.png and cyrene-hug_self.png hold combined head attitudes and clear the portrait edges at 768×1024');
  report.checks.push('independent decoding of all saved PNGs confirms exact dimensions, nonblank characters and the Web Demo stage background');
  report.passed = true;
} catch (error) {
  report.error = String(error.stack ?? error); process.exitCode = 1; console.error(report.error);
} finally {
  await browser?.close();
  report.completedAt = new Date().toISOString();
  await writeFile(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({ passed: report.passed, output, checks: report.checks, error: report.error }, null, 2));
