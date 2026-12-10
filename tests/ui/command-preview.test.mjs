import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCommandPreview, previewCommand, previewImageFilename, previewRenderOptions,
} from '../../src/ui/command-preview.js';
import { parseRenderCli } from '../../scripts/lib/render-cli.mjs';
import { RENDER_DEFAULTS, normalizeRenderOptions, validateLoadedRender } from '../../src/app/render-contract.js';

const defaults = RENDER_DEFAULTS;
const camera = { ...defaults };
const state = {
  ready: true, characterId: defaults.character, characterStyle: { available: true, id: defaults.style },
  capabilities: { blush: true, earBlush: true, cyreneForm: true, attention: true, intensity: true,
    eyeEffects: ['tears', 'darkEyes', 'brightEyes'], tearTrail: ['off', 'drop', 'stream'] },
  expressionOptions: [{ id: 'neutral' }, { id: 'closed_smile' }, { id: 'shy' }, { id: 'wink_left', layer: 'eye' }],
  actionOptions: [{ id: 'idle', loop: true }, { id: 'pray', loop: true }, { id: 'hug_self', loop: true },
    { id: 'talk', sampleTime: 2.05 }, { id: 'unverified' }],
  view: defaults.view, camera, posture: defaults.posture, cyreneForm: defaults.form,
  expression: defaults.expression, baseExpression: defaults.expression, expressionIntensity: defaults.intensity,
  attention: { gaze: defaults.gaze, headAttitude: defaults.head }, tearTrail: defaults.tearTrail,
  blush: { face: { value: 0 }, ears: { value: 0 } },
  eyeEffects: { tears: { requested: 'auto' }, darkEyes: { requested: 'auto' }, brightEyes: { requested: 'auto' } },
};

function roundTrip(view, outputScale) {
  const command = previewCommand(view, outputScale);
  const parsed = parseRenderCli(command.split(' ').slice(2));
  assert.equal(parsed.command, 'render');
  const options = normalizeRenderOptions(parsed.options);
  assert.deepEqual(previewRenderOptions(view, outputScale), options);
  validateLoadedRender(options, view);
  return parsed.options;
}

test('the default preview runs without flags and does not serialize transient status', () => {
  assert.equal(previewCommand({ ...state, fps: 40, paused: true, bodyTime: 1.32 }),
    'node scripts/render-character.mjs render');
  assert.deepEqual(roundTrip(state), {});
});

test('PNG output scales preserve the framing and ignore the live canvas dimensions', () => {
  const view = { ...state, view: 'portrait', viewport: { width: 390, height: 520 } };
  assert.deepEqual(roundTrip(view, 1), { view: 'portrait' });
  assert.deepEqual(roundTrip(view, 2), { view: 'portrait', width: 1536, height: 2048 });
  assert.deepEqual(roundTrip(view, 4), { view: 'portrait', width: 3072, height: 4096 });
});

test('command and PNG generation reject invalid dimensions, uncapturable actions and malformed expressions', () => {
  for (const preview of [previewCommand, previewRenderOptions]) {
    for (const scale of [0, 3, 5, NaN]) assert.throws(() => preview(state, scale), { code: 'INVALID_ARGS' });
    assert.throws(() => preview({ ...state, posture: 'unverified' }), { code: 'UNSUPPORTED_POSTURE' });
    assert.throws(() => preview({ ...state, expression: 'shy && exit' }), { code: 'INVALID_ARGS' });
  }
});

test('active, requested and default values stay distinct through CLI parsing', () => {
  const view = {
    ...state, expression: 'shy,wink_left', baseExpression: 'shy', expressionIntensity: 'subtle',
    posture: 'hug_self', cyreneForm: 'technique', gaze: 'off', attention: { gaze: 'up', headAttitude: 'chin_down,tilt_left' },
    blush: { face: { value: .52, effective: .23 }, ears: { value: .4 } },
    eyeEffects: { ...state.eyeEffects, tears: { requested: 0, weight: 1 }, brightEyes: { requested: 1 } },
    tearTrail: 'drop', view: 'portrait', camera: { ...camera, zoom: .75, panX: -.35, panY: .35,
      projection: 'perspective', azimuth: -Math.PI / 2, elevation: Math.PI / 6 },
  };
  assert.deepEqual(roundTrip(view), { expression: view.expression, intensity: 'subtle', posture: view.posture,
    form: 'technique', gaze: 'up', head: 'tilt_left,chin_down', faceBlush: .52, earBlush: .4, tears: 0, brightEyes: 1,
    tearTrail: 'drop', view: 'portrait', zoom: .75, panX: -.35, panY: .35, projection: 'perspective', azimuth: -90, elevation: 30 });
});

test('a suppressed gaze or head is omitted without forgetting the prior selection', () => {
  const attention = { gaze: 'camera', headAttitude: 'turn_right' };
  assert.deepEqual(roundTrip({ ...state, attention, posture: 'pray', expression: 'closed_smile', baseExpression: 'closed_smile' }),
    { posture: 'pray', expression: 'closed_smile' });
  assert.deepEqual(roundTrip({ ...state, attention, posture: 'talk' }), { posture: 'talk', head: 'turn_right', gaze: 'camera' });
});

test('companion effects keep fractions and explicit zero without adult-only defaults', () => {
  for (const characterId of ['mini-cyrene', 'mem']) {
    const eyeEffects = { stars: { requested: .42 }, hearts: { requested: 0 }, sweat: { requested: 1 } };
    assert.deepEqual(roundTrip({ ...state, characterId, capabilities: { ...state.capabilities,
      cyreneForm: false, earBlush: false, eyeEffects: Object.keys(eyeEffects) }, eyeEffects }),
    { character: characterId, stars: .42, hearts: 0, sweat: 1 });
  }
});

test('PNG filenames keep the character, posture and resolution without unsafe path characters', () => {
  assert.equal(previewImageFilename(defaults), 'cyrene-idle-neutral-768x1024.png');
  assert.equal(previewImageFilename({ ...defaults, form: 'technique', posture: 'skirt_lift' }),
    'cyrene-technique-skirt_lift-neutral-768x1024.png');
  const options = { ...defaults, character: 'mini-cyrene', posture: 'talk', expression: 'shy,wink_left' };
  assert.match(previewImageFilename(options), /^mini-cyrene-talk-shy[-_]wink_left-768x1024\.png$/u);
  const name = previewImageFilename({ ...options, expression: '../\\:*?"<>|,\n' + 'a'.repeat(400) });
  assert.match(name, /^[a-z0-9_-]+-768x1024\.png$/iu);
  assert.ok(name.length < 255);
});

function setup(t) {
  const elements = Object.fromEntries([
    'cli-command', 'cli-output-scale', 'copy-command', 'cli-feedback', 'generate-image', 'cli-result',
    'cli-thumbnail', 'cli-image-meta', 'download-image', 'copy-image', 'open-image', 'dismiss-image',
  ].map(id => [id, {
    dataset: {}, textContent: '', hidden: id === 'cli-result',
    removeAttribute(key) { delete this[key]; },
  }]));
  const get = id => elements[id];
  get('generate-image').focus = t.mock.fn();
  get('cli-output-scale').value = '1';
  const downloads = [], revoked = [];
  get('download-image').click = function () { downloads.push([this.href, this.download]); };
  const created = [];
  t.mock.method(URL, 'createObjectURL', blob => `blob:test-${created.push(blob)}`);
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url));
  const clipboard = { write: t.mock.fn(), writeText: t.mock.fn() };
  const globals = {
    document: { getElementById: get }, navigator: { clipboard },
    ClipboardItem: class { constructor(data) { this.data = data; } },
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const png = new Blob(['sample'], { type: 'image/png' });
  let current = state;
  const viewer = { ready: true, getViewState: () => current, exportPng: t.mock.fn(async () => png) };
  const preview = createCommandPreview(() => viewer);
  function paint(patch = {}) {
    current = { ...state, ...patch };
    viewer.ready = current.ready;
    preview.paint(current, current.ready);
  }
  paint();
  return { get, generate: get('generate-image'), viewer, preview, paint, png, clipboard, downloads, created, revoked };
}

test('generation requires a reproducible, loaded scene and a live context', t => {
  const { paint, generate } = setup(t);
  for (const patch of [{ ready: false }, { cyreneFormLoading: true }, { contextLost: true },
    { posture: 'unverified' }, { characterStyle: { available: false } }]) {
    paint(patch);
    assert.equal(generate.disabled, true);
    paint();
    assert.equal(generate.disabled, false);
  }
});

test('generation locks across paints and downloads the frame described by the copied command', async t => {
  const { get, paint, generate, viewer, png, clipboard, downloads, created } = setup(t);
  const pending = Promise.withResolvers();
  viewer.exportPng.mock.mockImplementation(() => pending.promise);
  get('cli-output-scale').value = '4';
  get('cli-output-scale').onchange();
  await get('copy-command').onclick();
  const command = clipboard.writeText.mock.calls[0].arguments[0];
  const first = generate.onclick();
  paint();
  assert.equal(generate.disabled, true);
  assert.equal(generate.textContent, '生成中…');
  generate.onclick();
  assert.equal(viewer.exportPng.mock.callCount(), 1);
  const options = normalizeRenderOptions(parseRenderCli(command.split(' ').slice(2)).options);
  assert.deepEqual(viewer.exportPng.mock.calls[0].arguments[0], options);
  pending.resolve(png);
  await first;
  assert.equal(generate.disabled, false);
  assert.equal(generate.textContent, '生成图片');
  assert.deepEqual(created, [png]);
  assert.deepEqual(downloads, [['blob:test-1', 'cyrene-idle-neutral-3072x4096.png']]);
  assert.equal(get('cli-result').hidden, false);
  assert.equal(get('cli-thumbnail').src, get('download-image').href);
  assert.equal(get('open-image').href, get('cli-thumbnail').src);
  assert.match(get('cli-image-meta').textContent, /3072 × 4096 · [\d.]+s/u);
});

test('copy writes the original PNG and leaves the download available on denial or missing support', async t => {
  const { get, generate, clipboard, png } = setup(t);
  await generate.onclick();
  await get('copy-image').onclick();
  const [item] = clipboard.write.mock.calls[0].arguments[0];
  assert.equal(item.data['image/png'], png);
  clipboard.write = async () => { throw new Error('NotAllowedError'); };
  await get('copy-image').onclick();
  assert.match(get('cli-feedback').textContent, /下载|权限|未允许/u);
  get('cli-feedback').textContent = '';
  delete clipboard.write;
  await get('copy-image').onclick();
  assert.match(get('cli-feedback').textContent, /下载|不支持/u);
  assert.equal(get('cli-result').hidden, false);
  assert.equal(get('download-image').href, 'blob:test-1');
});

test('an export failure unlocks generation without publishing a broken download', async t => {
  const { get, generate, viewer, downloads, created } = setup(t);
  viewer.exportPng.mock.mockImplementationOnce(async () => { throw new Error('PNG 编码失败'); });
  await generate.onclick();
  assert.equal(generate.disabled, false);
  assert.equal(get('cli-result').hidden, true);
  assert.deepEqual(created, []);
  assert.deepEqual(downloads, []);
  assert.match(get('cli-feedback').textContent, /失败|重试/u);
  await generate.onclick();
  assert.equal(downloads.length, 1);
});

test('replacement, dismissal, character changes and disposal release each preview exactly once', async t => {
  const { get, generate, preview, paint, revoked } = setup(t);
  await generate.onclick();
  await generate.onclick();
  assert.deepEqual(revoked, ['blob:test-1']);
  get('dismiss-image').onclick();
  assert.equal(generate.focus.mock.callCount(), 1);
  assert.equal(get('cli-result').hidden, true);
  assert.ok(!get('cli-thumbnail').src && !get('download-image').href && !get('open-image').href);
  assert.deepEqual(revoked, ['blob:test-1', 'blob:test-2']);
  await generate.onclick();
  paint({ characterId: 'mem', ready: false });
  assert.equal(get('cli-result').hidden, true);
  assert.equal(revoked.at(-1), 'blob:test-3');
  paint();
  await generate.onclick();
  preview.dispose();
  preview.dispose();
  assert.deepEqual(revoked, ['blob:test-1', 'blob:test-2', 'blob:test-3', 'blob:test-4']);
});

for (const reason of ['switch away and back', 'pagehide', 'dispose']) {
  test(`a late PNG cannot reappear or download after ${reason}`, async t => {
    const { get, generate, viewer, preview, paint, png, created, downloads } = setup(t);
    const pending = Promise.withResolvers();
    viewer.exportPng.mock.mockImplementation(() => pending.promise);
    const first = generate.onclick();
    if (reason === 'dispose') preview.dispose();
    else if (reason === 'pagehide') preview.clearResult();
    else { paint({ characterId: 'mem', ready: false }); paint(); }
    pending.resolve(png);
    await first;
    assert.deepEqual(created, []);
    assert.deepEqual(downloads, []);
    assert.equal(get('cli-result').hidden, true);
  });
}
