import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RENDER_DEFAULTS, normalizeRenderOptions, renderCatalog, renderError, loadedRenderCatalog, validateLoadedRender, renderStateSettled } from '../../src/app/render-contract.js';
import { RENDER_HELP, cliErrorPacket, parseRenderCli } from '../../scripts/lib/render-cli.mjs';
import { ADULT_OVERLAYS } from '../../src/animation/expression-selection.js';
import { COMPANION_EXPRESSION_PROFILES } from '../../src/animation/companion-expressions.js';
import { EXPRESSION_IDS } from '../../src/animation/expression-controller.js';

const code = expected => error => error.code === expected;
function state() {
  return { ready: true, characterId: 'cyrene', label: '昔涟', characterStyle: { available: true, id: 'frontlit' },
    capabilities: { blush: true, earBlush: true, attention: true, intensity: true }, expressionIntensity: 'normal', shaderErrors: [],
    expressionOptions: [{ id: 'neutral', label: '默认' }, { id: 'shy', label: '害羞' }],
    actionOptions: [{ id: 'idle', loop: true }, { id: 'pray', loop: true }, { id: 'talk', loop: false }],
    posture: 'idle', activePosture: 'idle', bodyStage: 'idle', bodyElapsed: 1, frameCount: 30,
    cyreneForm: 'normal', cyreneFormLoading: false, cyreneFormError: null,
    expression: 'neutral', effectiveExpression: 'neutral', poseWeights: { neutral: 1 },
    faceBlushWeight: 0, earBlushWeight: 0, autoBlink: false, blinkWeight: 0, tearTrail: 'off',
    view: RENDER_DEFAULTS.view, camera: { projection: 'orthographic', zoom: 1, panX: 0, panY: 0 }, attention: { gaze: 'off' } };
}

test('render defaults are independent from the interactive page and copied per request', () => {
  assert.deepEqual(normalizeRenderOptions(), RENDER_DEFAULTS);
  assert.equal('background' in RENDER_DEFAULTS, false);
  assert.doesNotMatch(RENDER_HELP, /--background/u);
  const renderHtml = readFileSync(new URL('../../render.html', import.meta.url), 'utf8');
  assert.match(renderHtml, /class="render-stage"/u);
  assert.match(renderHtml, /class="stage-halo"/u);
  assert.match(renderHtml, /#151722/u);
  assert.equal(normalizeRenderOptions().view, 'closeup');
  for (const view of ['portrait', 'full']) assert.equal(normalizeRenderOptions({ view }).view, view);
  const one = normalizeRenderOptions(); one.width = 256;
  assert.equal(normalizeRenderOptions().width, 768);
  assert.equal(renderCatalog().characters.length, 3);
  assert.equal(renderCatalog().styles.length, 7);
});

test('the CLI error envelope is additive, including errors preserved through cleanup', () => {
  const failure = renderError('RENDER_FALLBACK', 'required material unavailable');
  assert.deepEqual(cliErrorPacket(failure), { error: { code: 'RENDER_FALLBACK', message: failure.message } });
  const details = { option: '--intensity', allowedValues: ['normal'], suggestion: '--intensity normal' };
  const cause = renderError('INCOMPATIBLE_OPTIONS', 'closed face', details);
  assert.deepEqual(cliErrorPacket(new AggregateError([cause], 'capture failed', { cause })),
    { error: { code: 'INCOMPATIBLE_OPTIONS', message: 'capture failed', details } });
});

test('form is opt-in for Cyrene and explicit companion forms must be omitted', () => {
  assert.equal(normalizeRenderOptions().form, 'normal');
  for (const form of ['normal', 'technique']) {
    assert.deepEqual(parseRenderCli(['render', '--form', form]).options, { form });
    for (const character of ['mem', 'mini-cyrene']) {
      const error = { code: 'UNSUPPORTED_OPTION', details: { option: '--form', allowedValues: [], suggestion: 'omit --form', removeOptions: ['--form'] } };
      assert.throws(() => normalizeRenderOptions({ character, form }), error);
      assert.throws(() => parseRenderCli(['render', '--character', character, '--form', form]), error);
      const companion = { ...state(), characterId: character };
      assert.deepEqual(loadedRenderCatalog(companion).capabilities.forms, []);
      validateLoadedRender(normalizeRenderOptions({ character }), companion);
    }
  }
});

test('technique requires a verified form and an error-free, fully loaded frame', () => {
  const loaded = state(), start = { frameCount: 0, bodyElapsed: 0 };
  const request = normalizeRenderOptions({ form: 'technique' });
  assert.deepEqual(loadedRenderCatalog(loaded).capabilities.forms, ['normal']);
  assert.throws(() => validateLoadedRender(request, loaded), { code: 'UNSUPPORTED_OPTION',
    details: { option: '--form', allowedValues: ['normal'], suggestion: '--form normal' } });
  loaded.capabilities.cyreneForm = true;
  assert.deepEqual(loadedRenderCatalog(loaded).capabilities.forms, ['normal', 'technique']);
  validateLoadedRender(request, loaded);
  assert.equal(renderStateSettled(request, loaded, start), false);
  loaded.cyreneForm = 'technique';
  assert.equal(renderStateSettled(request, loaded, start), true);
  assert.equal(renderStateSettled(normalizeRenderOptions(), loaded, start), false);
  for (const patch of [{ cyreneFormLoading: true }, { cyreneFormError: 'unavailable' }, { cyreneForm: undefined }])
    assert.equal(renderStateSettled(request, { ...loaded, ...patch }, start), false);
});

test('up shares gaze suppression and companion head permission with the loaded catalog', () => {
  assert.deepEqual(renderCatalog().gazeModes, ['off', 'camera', 'left', 'right', 'up', 'down']);
  assert.deepEqual(parseRenderCli(['render', '--gaze', 'up']).options, { gaze: 'up' });
  for (const [character, allowed, locked] of [
    ['mini-cyrene', ['idle', 'back_hands', 'talk_low'], ['talk']],
    ['mem', ['idle', 'akimbo', 'lean_in', 'happy_lean', 'recoil'], ['happy', 'observe']],
  ]) {
    const loaded = { ...state(), characterId: character,
      actionOptions: [...allowed, ...locked].map(id => ({ id, loop: true })) };
    loaded.expressionOptions.push({ id: 'closed', blocksEyeOverlay: true });
    assert.throws(() => validateLoadedRender(normalizeRenderOptions({ character, gaze: 'up', expression: 'closed' }), loaded),
      { code: 'INCOMPATIBLE_OPTIONS', details: { option: '--gaze', allowedValues: ['off'], suggestion: '--gaze off' } });
    for (const row of loadedRenderCatalog(loaded).postures) {
      const request = normalizeRenderOptions({ character, posture: row.id, head: 'tilt_left,chin_down,turn_right', gaze: 'up' });
      assert.equal(row.headAllowed, allowed.includes(row.id));
      if (row.headAllowed) validateLoadedRender(request, loaded);
      else assert.throws(() => validateLoadedRender(request, loaded), { code: 'INCOMPATIBLE_OPTIONS',
        details: { option: '--head', allowedValues: ['off'], suggestion: '--head off' } });
    }
  }
});

test('every invalid enum and exclusive flag gives a repair accepted by the CLI', () => {
  const roster = renderCatalog();
  for (const [flag, values] of [
    ['--character', roster.characters.map(row => row.id)], ['--gaze', roster.gazeModes],
    ['--form', ['normal', 'technique']],
    ['--intensity', roster.expressionIntensities], ['--style', roster.styles.map(row => row.id)],
    ['--view', roster.views], ['--projection', ['orthographic', 'perspective']], ['--tear-trail', ['off', 'drop', 'stream']],
  ]) {
    assert.throws(() => parseRenderCli(['render', flag, 'unknown']), error => {
      assert.deepEqual(error.details.allowedValues, values);
      assert.equal(error.details.option, flag);
      assert.doesNotThrow(() => parseRenderCli(['render', ...error.details.suggestion.split(' ')]));
      return error.code === 'INVALID_ARGS';
    });
  }
  for (const [character, flag] of [['mem', '--ear-blush'], ['mini-cyrene', '--ear-blush'],
    ['cyrene', '--hearts'], ['cyrene', '--stars'], ['cyrene', '--sweat']]) {
    const base = ['render', '--character', character];
    assert.throws(() => parseRenderCli([...base, flag, '.8']), { code: 'UNSUPPORTED_OPTION',
      details: { option: flag, allowedValues: [], removeOptions: [flag], suggestion: 'omit ' + flag } });
    assert.doesNotThrow(() => parseRenderCli(base));
  }
  assert.throws(() => parseRenderCli(['render', '--character', 'mem', '--tear-trail', 'drop']),
    { code: 'UNSUPPORTED_OPTION', details: { option: '--tear-trail', allowedValues: ['off'], suggestion: '--tear-trail off' } });
  assert.throws(() => parseRenderCli(['render', '--character', 'mem', '--stars', '.8', '--hearts', '.6']),
    { code: 'INCOMPATIBLE_OPTIONS', details: { option: '--hearts', conflictingOptions: ['--stars', '--hearts'], suggestion: '--hearts 0' } });
  for (const character of [{}, { character: 'cyrene' }]) {
    const options = { ...character, stars: '.8', hearts: '.6', gaze: 'left' };
    const argv = () => ['render', ...Object.entries(options).flatMap(([key, value]) => ['--' + key, value])];
    assert.throws(() => parseRenderCli(argv()), error => {
      const { removeOptions, suggestion } = error.details;
      assert.deepEqual(removeOptions, ['--stars', '--hearts']);
      assert.equal(suggestion, 'omit ' + removeOptions.join(' '));
      for (const flag of removeOptions) delete options[flag.slice(2)];
      assert.deepEqual(parseRenderCli(argv()).options, { ...character, gaze: 'left' });
      return error.code === 'INCOMPATIBLE_OPTIONS';
    });
  }
});

test('director metadata reflects loaded slots, bindings, eye ownership and scaled layers', () => {
  const loaded = state();
  loaded.expressionOptions = [...EXPRESSION_IDS.map(id => ({ id, label: id })), ...ADULT_OVERLAYS];
  loaded.capabilities.eyeEffects = ['tears', 'darkEyes'];
  const catalog = loadedRenderCatalog(loaded);
  const { capabilities } = catalog;
  assert.deepEqual(capabilities.layers, ['base', 'brow', 'eye', 'mouth', 'ears']);
  assert.deepEqual(capabilities.intensities, catalog.capture.expressionIntensities);
  assert.deepEqual(capabilities.pan, { min: -.35, max: .35 });
  assert.equal(capabilities.darkEyes, true);
  assert.equal(capabilities.sweat, false);
  for (const row of catalog.expressions) {
    assert.match(row.description, /\p{Script=Han}/u);
    assert.ok(row.category);
    const closed = ['closed_smile', 'calm_closed'].includes(row.id);
    assert.equal(row.occupiesEyes, closed || row.layer === 'eye', row.id);
    assert.equal(row.suppressesGaze, closed, row.id);
    assert.equal(row.allowsSubtle, !closed && ['base', 'brow', 'mouth'].includes(row.layer), row.id);
    assert.deepEqual(row.autoEffects, row.id === 'hold_tears' ? ['tears'] : []);
  }
  for (const row of catalog.postures) assert.match(row.description, /\p{Script=Han}/u);
  const reduced = loadedRenderCatalog({ ...loaded, capabilities: {}, expressionOptions: [{ id: 'hold_tears' }] });
  assert.deepEqual(reduced.capabilities.layers, ['base']);
  assert.deepEqual(reduced.capabilities.intensities, ['normal']);
  assert.deepEqual(reduced.expressions[0].autoEffects, []);
  assert.equal(reduced.expressions[0].allowsSubtle, false);
  assert.equal(reduced.capabilities.darkEyes, false);
});

test('Cyrene can combine the two local disdain controls only when each is advertised', () => {
  const loaded = state();
  loaded.expressionOptions.push({ id: 'disdain', label: '嫌弃' }, ...ADULT_OVERLAYS);
  const expression = 'disdain,brow_knitted,mouth_clenched,wink_left';
  const request = normalizeRenderOptions(parseRenderCli(['render', '--expression', expression, '--gaze', 'camera', '--intensity', 'subtle']).options);
  validateLoadedRender(request, loaded);
  const catalog = loadedRenderCatalog(loaded);
  for (const [id, label, layer] of [['brow_knitted', '微蹙眉', 'brow'], ['mouth_clenched', '咬牙', 'mouth']]) {
    const row = catalog.expressions.find(option => option.id === id);
    assert.deepEqual([row.label, row.layer, row.category], [label, layer, layer]);
    assert.notEqual(row.description, label);
    const expressionOptions = loaded.expressionOptions.filter(option => option.id !== id);
    assert.throws(() => validateLoadedRender(request, { ...loaded, expressionOptions }), { code: 'UNSUPPORTED_EXPRESSION',
      details: { option: '--expression', allowedValues: expressionOptions.map(option => option.id), suggestion: '--expression neutral' } });
  }
});

test('shot guides follow loaded form, attention and iris capabilities without changing capture defaults', () => {
  const loaded = state();
  const guides = () => loadedRenderCatalog(loaded).shotGuides;
  assert.deepEqual(guides().map(row => row.option), ['--gaze up']);
  loaded.capabilities.cyreneForm = true;
  loaded.capabilities.eyeEffects = ['brightEyes'];
  assert.deepEqual(guides().map(row => row.option), ['--form technique', '--gaze up', '--bright-eyes 1']);
  for (const row of guides()) {
    const { recommendedView: view, recommendedZoom: zoom, recommendedPan: pan } = row;
    assert.match(row.description, /\p{Script=Han}/u);
    normalizeRenderOptions({ view, zoom, panX: pan.x, panY: pan.y });
  }
  loaded.capabilities = {};
  assert.deepEqual(guides(), []);
  assert.equal(normalizeRenderOptions().zoom, 1);
});

test('a suppressed base gaze fails during catalog validation, while an open eye still tracks', () => {
  const loaded = state();
  loaded.expressionOptions.push(
    { id: 'closed_smile' }, { id: 'flustered', blocksEyeOverlay: true },
    { id: 'wink', blocksEyeOverlay: true }, ...ADULT_OVERLAYS.filter(row => row.id !== 'wink'),
  );
  for (const expression of ['ear_up,closed_smile', 'flustered,mouth_open']) {
    const request = { expression, gaze: 'left' };
    assert.throws(() => validateLoadedRender(normalizeRenderOptions(request), loaded), {
      code: 'INCOMPATIBLE_OPTIONS', details: { option: '--gaze', allowedValues: ['off'], suggestion: '--gaze off' },
    });
    validateLoadedRender(normalizeRenderOptions({ ...request, gaze: 'off' }), loaded);
  }
  for (const expression of ['wink', 'shy,wink_left', 'wink_right'])
    validateLoadedRender(normalizeRenderOptions({ expression, gaze: 'camera' }), loaded);
});

test('Mini Cyrene disdain accepts subtle intensity, gaze and a wink only when available', () => {
  const character = 'mini-cyrene';
  const loaded = { ...state(), characterId: character };
  loaded.expressionOptions.push(...ADULT_OVERLAYS.filter(row => ['wink_left', 'brow_knitted', 'mouth_clenched'].includes(row.id)));
  const request = normalizeRenderOptions({ character, expression: 'disdain,brow_knitted,mouth_clenched,wink_left',
    intensity: 'subtle', head: 'chin_down', gaze: 'camera' });
  assert.throws(() => validateLoadedRender(request, loaded), code('UNSUPPORTED_EXPRESSION'));
  loaded.expressionOptions.push(COMPANION_EXPRESSION_PROFILES[character].expressions.find(row => row.id === 'disdain'));
  validateLoadedRender(request, loaded);
  for (const id of ['brow_knitted', 'mouth_clenched']) {
    const expressionOptions = loaded.expressionOptions.filter(row => row.id !== id);
    assert.throws(() => validateLoadedRender(request, { ...loaded, expressionOptions }), code('UNSUPPORTED_EXPRESSION'));
  }
});

test('occupied companion faces keep their other layers when repairing intensity, gaze and winks', () => {
  for (const [character, base] of [['mini-cyrene', 'squeeze_eyes'], ['mini-cyrene', 'cozy'], ['mem', 'laugh']]) {
    const loaded = { ...state(), characterId: character };
    const { blocksEyeOverlay } = COMPANION_EXPRESSION_PROFILES[character].expressions.find(row => row.id === base);
    loaded.expressionOptions.push({ id: base, blocksEyeOverlay }, { id: 'wink', blocksEyeOverlay: true },
      ...ADULT_OVERLAYS.filter(row => ['wink_left', 'wink_right', 'mouth_smile'].includes(row.id)));
    const expression = base + ',mouth_smile';
    const check = patch => validateLoadedRender(normalizeRenderOptions({ character, expression, ...patch }), loaded);
    for (const [key, value, fixed] of [
      ['intensity', 'subtle', 'normal'], ['gaze', 'up', 'off'],
      ...['wink', 'wink_left', 'wink_right'].map(wink => ['expression', expression + ',' + wink, expression]),
    ]) {
      assert.throws(() => check({ [key]: value }), error => {
        assert.equal(error.details.option, '--' + key);
        assert.deepEqual(error.details.allowedValues, [fixed]);
        assert.equal(error.details.suggestion, '--' + key + ' ' + fixed);
        check(parseRenderCli(['render', ...error.details.suggestion.split(' ')]).options);
        return error.code === 'INCOMPATIBLE_OPTIONS';
      });
    }
  }
});

test('only capturable postures are offered for recovery; contact holds preserve the gaze option', () => {
  const loaded = state();
  const contact = ['pray', 'think', 'worry', 'cover_mouth', 'cup_ear', 'cheek_rest', 'shush'];
  loaded.actionOptions.push(...contact.slice(1).map(id => ({ id, loop: true })));
  assert.throws(() => validateLoadedRender(normalizeRenderOptions({ posture: 'back_hands' }), loaded),
    { code: 'UNSUPPORTED_POSTURE', details: { option: '--posture', allowedValues: ['idle', ...contact], suggestion: '--posture idle' } });
  for (const posture of contact) {
    const request = { posture, gaze: 'left', head: 'turn_right' };
    assert.throws(() => validateLoadedRender(normalizeRenderOptions(request), loaded), error => {
      assert.match(error.message, /--gaze/);
      assert.deepEqual(error.details, { option: '--head', allowedValues: ['off'], suggestion: '--head off' });
      return error.code === 'INCOMPATIBLE_OPTIONS';
    });
    validateLoadedRender(normalizeRenderOptions({ ...request, head: 'off' }), loaded);
  }
});

test('render CLI accepts negative angles, equals syntax, and string paths without shell interpolation', () => {
  const parsed = parseRenderCli(['render', '--azimuth', '-30', '--elevation=-12', '--width', '512', '--output', '输出/角色 截图.png']);
  assert.deepEqual(parsed, { command: 'render', options: { azimuth: -30, elevation: -12, width: 512, output: '输出/角色 截图.png' } });
  assert.equal(parseRenderCli([]).command, 'help');
  assert.equal(parseRenderCli(['--help']).command, 'help');
  assert.equal(parseRenderCli(['render', '-h']).command, 'help');
  assert.deepEqual(parseRenderCli(['list', '--character', 'mem']).options, { character: 'mem' });
});

test('CLI rejects unknown commands/options, duplicates, missing values and unused list flags', () => {
  for (const argv of [['eval'], ['render', '--url', 'http://example.com'], ['render', 'extra'], ['render', '--expression'],
    ['render', '--width', '--height', '512'], ['render', '--width='], ['render', '--width', '  '],
    ['render', '--view', 'full', '--view=portrait'], ['list', '--output', 'out.png'], ['render', '--help', '--width', '512']])
    assert.throws(() => parseRenderCli(argv), code('INVALID_ARGS'), JSON.stringify(argv));
});

test('unknown, inapplicable and missing CLI flags can be removed without changing adjacent arguments', () => {
  for (const [command, option, invalid, valid] of [
    ['list', '--form', ['--form=technique'], []],
    ['render', '--blush', ['--blush', '.5'], []],
    ['render', '--background', ['--background', '#201827'], []],
    ['render', '--background', ['--background=transparent'], []],
    ['list', '--view', ['--view', 'full'], []],
    ['render', '--width', ['--width', '--height', '128'], ['--height', '128']],
    ['render', '--browser', ['--browser'], []],
  ]) {
    assert.throws(() => parseRenderCli([command, ...invalid]), {
      code: 'INVALID_ARGS', details: { option, removeOptions: [option], suggestion: 'omit ' + option },
    });
    assert.doesNotThrow(() => parseRenderCli([command, ...valid]));
  }
});

test('numeric and eye-effect errors suggest a valid single-flag replacement', () => {
  for (const [option, value, correction] of [
    ['--face-blush', '50', '1'], ['--pan-x', '0.5', '0.35'], ['--elevation', '45', '35'],
    ['--zoom', '0.2', '0.5'], ['--width', '9999', '4096'], ['--height', '4097', '4096'], ['--height', '256.5', '257'],
    ['--pan-y', 'NaN', '0'], ['--timeout-ms', 'Infinity', '120000'],
    ['--tears', 'true', '1'], ['--dark-eyes', 'on', '1'], ['--sweat', 'yes', '1'],
    ['--tears', 'false', '0'], ['--dark-eyes', 'nonsense', 'auto'],
  ]) {
    const args = option === '--sweat' ? ['render', '--character', 'mem'] : ['render'];
    assert.throws(() => parseRenderCli([...args, option, value]), error => {
      assert.deepEqual(error.details, { option, suggestion: option + ' ' + correction });
      parseRenderCli([...args, ...error.details.suggestion.split(' ')]);
      return error.code === 'INVALID_ARGS';
    });
  }
  assert.throws(() => parseRenderCli(['render', '--sweat', 'yes']), {
    code: 'INVALID_ARGS', details: { option: '--sweat', allowedValues: [], removeOptions: ['--sweat'], suggestion: 'omit --sweat' },
  });
});

test('function API rejects accessors, inherited objects and unrecognized fields before executing anything', () => {
  let read = false;
  const input = { get width() { read = true; return 768; } };
  for (const value of [input, [], null, Object.create({ width: 512 }), { __proto__: null, unknown: 1 }, { [Symbol('key')]: 'x' }])
    assert.throws(() => normalizeRenderOptions(value), code('INVALID_ARGS'));
  assert.equal(read, false);
  assert.throws(() => normalizeRenderOptions(JSON.parse('{"__proto__":{}}')), code('INVALID_ARGS'));
});

test('numeric options reject nonfinite/coerced values and out-of-range pixels, angles and budgets', () => {
  for (const width of [0, 127, 4097, 256.5, NaN, Infinity, '768', null, true])
    assert.throws(() => normalizeRenderOptions({ width }), code('INVALID_ARGS'));
  for (const input of [{ intensity: -1 }, { faceBlush: 1.1 }, { earBlush: NaN }, { zoom: .49 }, { azimuth: 181 },
    { elevation: -36 }, { timeoutMs: 0 }, { timeoutMs: 600001 }, { timeoutMs: 1.1 }, { height: 10000 }])
    assert.throws(() => normalizeRenderOptions(input), code('INVALID_ARGS'));
  assert.equal(normalizeRenderOptions({ faceBlush: 0, width: 128, height: 2048 }).faceBlush, 0);
});

test('CLI and Node accept custom PNG sizes through 4096 per edge without changing defaults', () => {
  for (const [width, height] of [[2049, 128], [3840, 2160], [2160, 3840], [3072, 4096], [4096, 4096]]) {
    const { options } = parseRenderCli(['render', '--width', String(width), '--height', String(height)]);
    assert.deepEqual(options, { width, height });
    assert.deepEqual(normalizeRenderOptions(options), { ...RENDER_DEFAULTS, width, height });
  }
  assert.equal(normalizeRenderOptions({ width: 4096 }).height, 1024);
  assert.equal(normalizeRenderOptions({ height: 4096 }).width, 768);
});

test('camera pan is opt-in and both CLI and Node validate finite offsets including the endpoints', () => {
  const parsed = parseRenderCli(['render', '--pan-x', '-.35', '--pan-y=0.35']);
  assert.deepEqual(parsed.options, { panX: -.35, panY: .35 });
  for (const [key, flag] of [['panX', '--pan-x'], ['panY', '--pan-y']]) {
    assert.equal(renderCatalog().defaults[key], 0);
    for (const value of [-.35, -.02, 0, .02, .35]) assert.equal(normalizeRenderOptions({ [key]: value })[key], value);
    for (const value of [-.350001, .350001, NaN, Infinity, -Infinity, null, true, '0.2', undefined])
      assert.throws(() => normalizeRenderOptions({ [key]: value }), code('INVALID_ARGS'));
    for (const value of ['-.350001', '.350001', 'NaN', 'Infinity', '1e3080', 'false'])
      assert.throws(() => parseRenderCli(['render', flag, value]), code('INVALID_ARGS'));
  }
});

test('capture requires actual measured camera pan on both axes, including an unshifted request', () => {
  const loaded = state(), start = { bodyElapsed: 0, frameCount: 0 };
  const options = normalizeRenderOptions({ panX: -.08, panY: .12 });
  assert.equal(renderStateSettled(options, loaded, start), false);
  loaded.camera.panX = -.08;
  assert.equal(renderStateSettled(options, loaded, start), false);
  loaded.camera.panY = .12;
  assert.equal(renderStateSettled(options, loaded, start), true);
  assert.equal(renderStateSettled(normalizeRenderOptions(), loaded, start), false);
  delete loaded.camera.panX;
  assert.equal(renderStateSettled(options, loaded, start), false);
});

test('enums, IDs, removed background option and local output format are strict', () => {
  for (const input of [{ character: 'all' }, { view: 'group' }, { style: 'made-up' }, { gaze: 'mouse' },
    { expression: '../clip' }, { posture: '' }, { background: 'transparent' }, { background: '#201827' },
    { output: 'out.jpg' }, { output: '' }, { output: 'https://example.com/a.png' }, { browser: 'file:///browser' },
    { browser: '\0' }, { projection: 'fisheye' }])
    assert.throws(() => normalizeRenderOptions(input), code('INVALID_ARGS'));
});

test('face blush is shared; ear blush is adult-only even when explicitly zero', () => {
  for (const character of ['mini-cyrene', 'mem']) {
    assert.equal(normalizeRenderOptions({ character, faceBlush: .6 }).faceBlush, .6);
    assert.throws(() => normalizeRenderOptions({ character, earBlush: 0 }), code('UNSUPPORTED_OPTION'));
  }
});

test('manual tears require the loaded effect, normalize -0, and settle across open and closed-eye modes', () => {
  assert.equal(renderCatalog().defaults.tears, 'auto');
  assert.deepEqual(parseRenderCli(['render', '--tears=.65']).options, { tears: 1 });
  assert.deepEqual(parseRenderCli(['render', '--tears', 'auto']).options, { tears: 'auto' });
  assert.equal(Object.is(normalizeRenderOptions({ tears: -0 }).tears, 0), true);
  for (const tears of ['off', '.65', NaN, Infinity, true, -1, 1.1, null])
    assert.throws(() => normalizeRenderOptions({ tears }), code('INVALID_ARGS'));
  for (const character of ['mini-cyrene', 'mem']) {
    assert.equal(normalizeRenderOptions({ character, tears: 0 }).tears, 0);
    assert.equal(normalizeRenderOptions({ character, tears: 'auto' }).tears, 'auto');
  }
  const loaded = state(), start = { bodyElapsed: 0, frameCount: 0 };
  const options = normalizeRenderOptions({ tears: .65 });
  assert.equal(options.tears, 1);
  assert.throws(() => validateLoadedRender(options, loaded), code('UNSUPPORTED_OPTION'));
  loaded.capabilities.eyeEffects = ['tears'];
  validateLoadedRender(options, loaded);
  assert.deepEqual(loadedRenderCatalog(loaded).capabilities.eyeEffects, ['tears']);
  assert.equal(renderStateSettled(options, loaded, start), false);
  loaded.eyeEffects = { tears: { requested: 1, weight: 1, left: 1, right: 1, closedLeft: 0, closedRight: 0, closedBead: 0 } };
  assert.equal(renderStateSettled(options, loaded, start), true);
  // Auto mode requires settled tear weight to match hold_tears pose weight.
  const holdOpts = normalizeRenderOptions({ expression: 'hold_tears' });
  const holdState = {
    ...loaded,
    expression: 'hold_tears',
    effectiveExpression: 'hold_tears',
    poseWeights: { hold_tears: 1 },
    eyeEffects: { tears: { requested: 'auto', weight: 0, left: 0, right: 0, closedBead: 0 } },
  };
  assert.equal(renderStateSettled(holdOpts, holdState, start), false);
  holdState.eyeEffects.tears = { requested: 'auto', weight: 1, left: 1, right: 1, closedLeft: 0, closedRight: 0, closedBead: 0 };
  assert.equal(renderStateSettled(holdOpts, holdState, start), true);
  for (const character of ['mini-cyrene', 'mem']) {
    const teary = normalizeRenderOptions({ character, expression: 'teary' });
    const companion = { ...loaded, characterId: character, baseExpression: 'teary', effectiveExpression: 'teary',
      expressionOptions: [{ id: 'teary', autoEffects: ['tears'] }],
      eyeOpenness: { left: 1, right: 1, closedLeft: 0, closedRight: 0 },
      eyeEffects: { tears: { requested: 'auto', weight: 0, left: 0, right: 0, closedLeft: 0, closedRight: 0, closedBead: 0 } } };
    assert.equal(renderStateSettled(teary, companion, start), false);
    Object.assign(companion.eyeEffects.tears, { weight: 1, left: 1, right: 1 });
    assert.equal(renderStateSettled(teary, companion, start), true);
  }
});

test('only named strengths are accepted; capture waits for the requested visible base weight', () => {
  for (const intensity of [0, .5, 1]) {
    assert.throws(() => normalizeRenderOptions({ intensity }), code('INVALID_ARGS'));
    assert.throws(() => parseRenderCli(['render', '--intensity', String(intensity)]), code('INVALID_ARGS'));
  }
  validateLoadedRender(normalizeRenderOptions({ posture: 'pray', expression: 'shy', faceBlush: .4 }), state());
  assert.equal(loadedRenderCatalog(state()).postures.find(row => row.id === 'pray').fixedExpression, undefined);
  const options = normalizeRenderOptions(parseRenderCli(['render', '--expression', 'shy', '--intensity', 'subtle']).options);
  const loaded = { ...state(), effectiveExpression: 'shy', baseExpression: 'shy', poseWeights: { shy: 1 } };
  validateLoadedRender(options, loaded);
  const start = { bodyElapsed: 0, frameCount: 0 };
  assert.equal(renderStateSettled(options, loaded, start), false);
  loaded.expressionIntensity = 'subtle';
  assert.equal(renderStateSettled(options, loaded, start), false);
  loaded.poseWeights.shy = .55;
  assert.equal(renderStateSettled(options, loaded, start), true);
  loaded.expressionOptions.push({ id: 'closed_smile' });
  assert.throws(() => validateLoadedRender({ ...options, expression: 'closed_smile' }, loaded), code('INCOMPATIBLE_OPTIONS'));
});

test('dark eyes and sweat accept auto or finite unit strengths and require an advertised binding', () => {
  assert.equal(RENDER_DEFAULTS.darkEyes, 'auto');
  assert.equal(RENDER_DEFAULTS.sweat, 'auto');
  for (const character of ['cyrene', 'mini-cyrene', 'mem']) {
    for (const request of ['auto', 0, .6, 1]) {
      const flags = ['render', '--character', character, '--dark-eyes', String(request)];
      const expected = request === 'auto' ? 'auto' : Number(request > 0);
      assert.equal(parseRenderCli(flags).options.darkEyes, expected);
      assert.equal(normalizeRenderOptions({ character, darkEyes: request }).darkEyes, expected);
      if (character === 'cyrene') {
        assert.throws(() => parseRenderCli([...flags, '--sweat', String(request)]), code('UNSUPPORTED_OPTION'));
        assert.throws(() => normalizeRenderOptions({ character, sweat: request }), code('UNSUPPORTED_OPTION'));
      } else assert.equal(parseRenderCli([...flags, '--sweat', String(request)]).options.sweat, request);
    }
  }
  for (const id of ['darkEyes', 'sweat']) {
    for (const invalid of ['on', '.5', null, true, -0.1, 1.1, NaN, Infinity])
      assert.throws(() => normalizeRenderOptions({ character: 'mem', [id]: invalid }), code('INVALID_ARGS'));
    const loaded = { ...state(), characterId: 'mem' };
    for (const value of ['auto', 0, .7]) {
      const options = normalizeRenderOptions({ character: 'mem', [id]: value });
      assert.throws(() => validateLoadedRender(options, loaded, [id]), code('UNSUPPORTED_OPTION'));
    }
    validateLoadedRender(normalizeRenderOptions({ character: 'mem' }), loaded);
  }
});

test('bright eyes are adult-only, require a loaded binding and give a usable CLI repair for conflicts', () => {
  assert.equal(RENDER_DEFAULTS.brightEyes, 'auto');
  for (const brightEyes of ['auto', 0, 1]) {
    const flags = ['--bright-eyes', String(brightEyes)];
    assert.deepEqual(parseRenderCli(['render', ...flags]).options, { brightEyes });
    const options = normalizeRenderOptions({ brightEyes });
    assert.throws(() => validateLoadedRender(options, state(), ['brightEyes']), code('UNSUPPORTED_OPTION'));
    for (const character of ['mem', 'mini-cyrene']) {
      const error = { code: 'UNSUPPORTED_OPTION', details: { option: '--bright-eyes', allowedValues: [],
        removeOptions: ['--bright-eyes'], suggestion: 'omit --bright-eyes' } };
      assert.throws(() => parseRenderCli(['render', '--character', character, ...flags]), error);
      assert.throws(() => normalizeRenderOptions({ character, brightEyes }), error);
    }
  }
  for (const value of ['.5', '-1', 'on', 'yes', '2'])
    assert.throws(() => parseRenderCli(['render', '--bright-eyes', value]), { code: 'INVALID_ARGS',
      details: { option: '--bright-eyes', allowedValues: ['auto', 0, 1], suggestion: '--bright-eyes auto' } });
  const conflict = { code: 'INCOMPATIBLE_OPTIONS', details: { option: '--dark-eyes', allowedValues: ['auto', 0],
    conflictingOptions: ['--dark-eyes', '--bright-eyes'], suggestion: '--dark-eyes 0' } };
  assert.throws(() => normalizeRenderOptions({ brightEyes: .01, darkEyes: .1 }), conflict);
  assert.throws(() => parseRenderCli(['render', '--dark-eyes', '1', '--bright-eyes', '1']), conflict);
  assert.deepEqual(parseRenderCli(['render', ...conflict.details.suggestion.split(' '), '--bright-eyes', '1']).options,
    { darkEyes: 0, brightEyes: 1 });
});

test('bright capture waits for the visible iris and verifies the closed side', () => {
  const loaded = { ...state(), capabilities: { eyeEffects: ['darkEyes', 'brightEyes'] }, heldEyeWeights: { left: 1 },
    eyeEffects: { darkEyes: { requested: 'auto', weight: 0, left: 0, right: 0 }, brightEyes: { requested: 1, weight: 1, left: 0, right: 1 } } };
  assert.equal(loadedRenderCatalog(loaded).capabilities.brightEyes, true);
  const settled = () => renderStateSettled(normalizeRenderOptions({ brightEyes: 1 }), loaded, { frameCount: 0, bodyElapsed: 0 });
  assert.ok(settled());
  loaded.eyeEffects.brightEyes.left = .01;
  assert.equal(settled(), false);
  Object.assign(loaded.eyeEffects.brightEyes, { left: 0, right: 0 });
  assert.equal(settled(), false);
  loaded.heldEyeWeights.right = 1;
  assert.ok(settled());
});

test('dark eyes must settle on each visible iris, including zero on a held lid and in auto mode', () => {
  const start = { frameCount: 0, bodyElapsed: 0 };
  for (const character of ['cyrene', 'mini-cyrene', 'mem']) {
    const options = normalizeRenderOptions({ character, darkEyes: .6 });
    const loaded = { ...state(), characterId: character, capabilities: { eyeEffects: ['darkEyes'] },
      heldEyeWeights: { left: 1 }, eyeOpenness: { left: 0, right: 1 },
      eyeEffects: { darkEyes: { requested: 1, weight: 1, left: 0, right: 1 } } };
    assert.equal(renderStateSettled(options, loaded, start), true);
    for (const bad of [{ requested: 'auto' }, { weight: 0 }, { left: .6 }, { right: 0 }]) {
      const wrong = { ...loaded.eyeEffects.darkEyes, ...bad };
      assert.equal(renderStateSettled(options, { ...loaded, eyeEffects: { darkEyes: wrong } }, start), false);
    }
    const auto = normalizeRenderOptions({ character });
    loaded.eyeEffects.darkEyes.requested = 'auto';
    assert.equal(renderStateSettled(auto, loaded, start), false);
    Object.assign(loaded.eyeEffects.darkEyes, { weight: 0, right: 0 });
    assert.equal(renderStateSettled(auto, loaded, start), true);
  }
});

test('sweat capture waits for full native weights, with auto reserved for Mem shy', () => {
  const start = { frameCount: 0, bodyElapsed: 0 };
  for (const [character, expression, sweat, weight] of [
    ['mem', 'shy', 'auto', 1], ['mem', 'shy', 0, 0], ['mem', 'neutral', 'auto', 0],
    ['mini-cyrene', 'shy', 'auto', 0], ['mini-cyrene', 'neutral', .01, 1],
  ]) {
    const options = normalizeRenderOptions({ character, expression, sweat });
    const loaded = { ...state(), characterId: character, baseExpression: expression, effectiveExpression: expression,
      capabilities: { eyeEffects: ['sweat'] }, eyeEffects: { sweat: { requested: sweat, weight } } };
    assert.equal(renderStateSettled(options, loaded, start), true);
    for (const wrong of [1 - weight, .55]) {
      loaded.eyeEffects.sweat.weight = wrong;
      assert.equal(renderStateSettled(options, loaded, start), false);
    }
    assert.equal(renderStateSettled(options, { ...loaded, eyeEffects: {} }, start), false);
  }
});

test('catalog and validation use loaded capabilities and exclude one-shot postures', () => {
  const loaded = state();
  assert.deepEqual(loadedRenderCatalog(loaded).postures.map(row => row.id), ['idle', 'pray']);
  assert.deepEqual(loadedRenderCatalog(loaded).excludedPostures.map(row => row.id), ['talk']);
  validateLoadedRender(normalizeRenderOptions({ expression: 'shy' }), loaded);
  assert.throws(() => validateLoadedRender(normalizeRenderOptions({ expression: 'missing' }), loaded), code('UNSUPPORTED_EXPRESSION'));
  assert.throws(() => validateLoadedRender(normalizeRenderOptions({ posture: 'talk' }), loaded), code('UNSUPPORTED_POSTURE'));
  assert.throws(() => validateLoadedRender(normalizeRenderOptions({ gaze: 'camera' }), { ...loaded, capabilities: {} }), code('UNSUPPORTED_OPTION'));
  assert.throws(() => loadedRenderCatalog({ ...loaded, shaderErrors: ['compile error'] }), code('RENDER_FALLBACK'));
  assert.throws(() => loadedRenderCatalog({ ...loaded, ready: false }), code('RENDER_UNAVAILABLE'));
});

test('the adult talk clip enters the capture catalog only with an advertised representative frame', () => {
  const loaded = state(), start = { bodyElapsed: 0, frameCount: 0 };
  const options = normalizeRenderOptions({ posture: 'talk' });
  const talk = loaded.actionOptions.find(row => row.id === 'talk');
  talk.sampleTime = 1.25;
  const catalog = loadedRenderCatalog(loaded);
  assert.equal(catalog.postures.find(row => row.id === 'talk').sampleTime, talk.sampleTime);
  assert.deepEqual(catalog.excludedPostures, []);
  validateLoadedRender(options, loaded);
  Object.assign(loaded, { posture: 'talk', activePosture: 'talk', actionSample: true, actionSampleTime: talk.sampleTime });
  assert.equal(renderStateSettled(options, loaded, start), false);
  loaded.bodyStage = 'hold';
  assert.equal(renderStateSettled(options, loaded, start), true);
  assert.equal(renderStateSettled(options, { ...loaded, actionSample: false }, start), false);
  assert.equal(renderStateSettled(options, { ...loaded, actionSampleTime: talk.sampleTime + .1 }, start), false);
});

test('loaded framing suggestions are per actor and posture and leave the camera request alone', () => {
  for (const [character, posture, view, zoom, panX, panY] of [
    ['mem', 'observe', 'full', 1, 0, .12], ['mem', 'akimbo', 'full', .95, 0, .02],
    ['cyrene', 'cup_ear', 'portrait', .8, -.025, 0], ['cyrene', 'talk', 'portrait', .72, -.12, -.07],
    ['cyrene', 'wave', 'portrait', .76, .035, -.04], ['cyrene', 'shy_hands', 'portrait', .79, -.04, -.04],
    ['cyrene', 'heart_chest', 'portrait', .733, .029, -.038], ['cyrene', 'hug_self', 'portrait', .64, -.075, -.088],
    ['cyrene', 'skirt_lift', 'portrait', .74, -.017, -.13],
    ['cyrene', 'reach_out', 'portrait', .74, .14, -.045],
    ['cyrene', 'cheek_rest', 'portrait', .695, 0, -.092], ['cyrene', 'shush', 'portrait', .685, 0, -.095],
  ]) {
    const loaded = { ...state(), characterId: character, actionOptions: [
      posture === 'talk' ? { id: posture, loop: false, sampleTime: 2.05 } : { id: posture, loop: true },
    ] };
    const options = normalizeRenderOptions({ character, posture });
    validateLoadedRender(options, loaded);
    const [row] = loadedRenderCatalog(loaded).postures;
    assert.equal(row.recommendedView, view); assert.equal(row.recommendedZoom, zoom);
    assert.deepEqual(row.recommendedPan, { x: panX, y: panY });
    assert.deepEqual([options.view, options.zoom, options.panX, options.panY], ['closeup', 1, 0, 0]);
    const other = character === 'mem' ? 'cyrene' : 'mini-cyrene';
    assert.equal(loadedRenderCatalog({ ...loaded, characterId: other }).postures[0].recommendedPan, undefined);
  }
});

test('adult holds settle with independent head and gaze controls', () => {
  for (const [posture, head, description] of [
    ['heart_chest', 'chin_down,tilt_left', /心口/u], ['hug_self', 'chin_down,turn_right', /上臂/u],
    ['skirt_lift', 'tilt_right,chin_up', /裙摆/u],
  ]) {
    const loaded = state();
    loaded.actionOptions.push({ id: posture, loop: true });
    const row = loadedRenderCatalog(loaded).postures.find(item => item.id === posture);
    assert.deepEqual([row.loop, row.headAllowed, row.sampleTime], [true, true, undefined]);
    assert.match(row.description, description);
    assert.doesNotMatch(row.description, /--head off/u);
    const options = normalizeRenderOptions(parseRenderCli(['render', '--posture', posture, '--head', head, '--gaze', 'camera']).options);
    validateLoadedRender(options, loaded);
    const start = { frameCount: 0, bodyElapsed: 0 };
    Object.assign(loaded, { posture, activePosture: posture, bodyStage: 'enter',
      attention: { gaze: 'camera', headAllowed: true, headAttitude: options.head, effectiveHeadAttitude: options.head } });
    assert.equal(renderStateSettled(options, loaded, start), false);
    loaded.bodyStage = 'hold';
    assert.equal(renderStateSettled(options, loaded, start), true);
    loaded.attention.effectiveHeadAttitude = null;
    assert.equal(renderStateSettled(options, loaded, start), false);
  }
});

test('adult skirt_lift accepts the disdain portrait with a camera gaze in both forms', () => {
  const loaded = state();
  loaded.actionOptions.push({ id: 'skirt_lift', loop: true });
  loaded.expressionOptions.push({ id: 'disdain', label: '嫌弃' }, ...ADULT_OVERLAYS);
  loaded.capabilities.cyreneForm = true;
  for (const form of ['normal', 'technique']) {
    const options = normalizeRenderOptions(parseRenderCli(['render', '--posture', 'skirt_lift',
      '--expression', 'disdain,brow_knitted,mouth_clenched', '--head', 'tilt_right,chin_up',
      '--gaze', 'camera', '--form', form]).options);
    validateLoadedRender(options, loaded);
  }
});

test('both companions reject adult-only holds and can apply the suggested idle recovery', () => {
  for (const [character, sample] of [['mini-cyrene', 'think'], ['mem', 'sad']]) {
    const loaded = { ...state(), characterId: character, actionOptions: [
      { id: 'idle', loop: true }, { id: sample, loop: false, sampleTime: 2 }, { id: 'unsampled', loop: false },
    ] };
    const check = flags => validateLoadedRender(normalizeRenderOptions(parseRenderCli(['render', '--character', character, ...flags]).options), loaded);
    for (const posture of ['heart_chest', 'hug_self', 'skirt_lift']) {
      assert.throws(() => check(['--posture', posture]), error => {
        const packet = cliErrorPacket(error);
        assert.equal(packet.error.code, 'UNSUPPORTED_POSTURE');
        assert.deepEqual(packet.error.details, { option: '--posture', allowedValues: ['idle', sample], suggestion: '--posture idle' });
        check(packet.error.details.suggestion.split(' '));
        return true;
      });
    }
  }
});

test('verified companion samples keep their own framing and gaze, with head adjustments locked', () => {
  for (const [character, view, shots] of [
    ['mini-cyrene', 'portrait', [
      ['akimbo', 214, .762, .009, -.111], ['think', 202, .79, -.035, -.124],
      ['worry', 139, .79, -.082, -.1], ['chest', 150, .79, -.012, -.098], ['hold_arm', 144, .79, .035, -.095],
    ]],
    ['mem', 'full', [
      ['sad', 205, .988, -.064, -.027], ['consult', 157, 1.074, .021, .105], ['take_notes', 180, .984, .048, .052],
    ]],
  ]) {
    const loaded = { ...state(), characterId: character, actionOptions: [{ id: 'idle', loop: true }] };
    const legacy = { ...loaded, actionOptions: [...loaded.actionOptions] };
    for (const [id, frame] of shots) loaded.actionOptions.push({ id, loop: false, sampleTime: frame / 60 });
    const { postures } = loadedRenderCatalog(loaded);
    assert.deepEqual(postures.map(row => row.id), ['idle', ...shots.map(([id]) => id)]);
    for (const [posture, frame, zoom, panX, panY] of shots) {
      const row = postures.find(item => item.id === posture);
      assert.deepEqual([row.sampleTime, row.headAllowed, row.recommendedView, row.recommendedZoom, row.recommendedPan],
        [frame / 60, false, view, zoom, { x: panX, y: panY }]);
      assert.match(row.description, /--head off.*--gaze/u);
      if (posture === 'take_notes') assert.match(row.description, /不带纸笔道具.*伸手/u);
      const request = normalizeRenderOptions({ character, posture, gaze: 'camera', view, zoom, panX, panY });
      validateLoadedRender(request, loaded);
      assert.throws(() => validateLoadedRender({ ...request, head: 'tilt_left' }, loaded), { code: 'INCOMPATIBLE_OPTIONS',
        details: { option: '--head', allowedValues: ['off'], suggestion: '--head off' } });
      assert.throws(() => validateLoadedRender(request, legacy), { code: 'UNSUPPORTED_POSTURE',
        details: { option: '--posture', allowedValues: ['idle'], suggestion: '--posture idle' } });
      if (character === 'mini-cyrene') {
        const adult = loadedRenderCatalog({ ...loaded, characterId: 'cyrene' }).postures.find(item => item.id === posture);
        assert.equal(adult.recommendedView, undefined);
        assert.notEqual(adult.description, row.description);
      }
    }
  }
});

test('companion capture requires the advertised pose sample and validates native eye patterns', () => {
  const options = normalizeRenderOptions({ character: 'mem', posture: 'observe', hearts: 1 });
  const loaded = { ...state(), characterId: 'mem',
    capabilities: { ...state().capabilities, eyeEffects: ['tears', 'stars', 'hearts'] },
    actionOptions: [{ id: 'observe', loop: false, sampleTime: 2.5 }, { id: 'unverified', loop: false }],
    posture: 'observe', activePosture: 'observe', bodyStage: 'hold',
    eyeOpenness: { left: 1, right: 1, closedLeft: 0, closedRight: 0 },
    eyeEffects: { hearts: { requested: 1, weight: 1 }, stars: { requested: 'auto', weight: 0 },
      tears: { requested: 'auto', weight: 0, left: 0, right: 0, closedLeft: 0, closedRight: 0, closedBead: 0 } },
  };
  const catalog = loadedRenderCatalog(loaded);
  assert.deepEqual(catalog.postures.map(row => row.id), ['observe']);
  assert.equal(catalog.postures[0].sampleTime, 2.5);
  assert.deepEqual(catalog.excludedPostures.map(row => row.id), ['unverified']);
  validateLoadedRender(options, loaded);
  const start = { bodyElapsed: 0, frameCount: 0 };
  assert.equal(renderStateSettled(options, loaded, start), false);
  assert.equal(renderStateSettled(options, { ...loaded, actionSample: true, actionSampleTime: 2.4 }, start), false);
  assert.equal(renderStateSettled(options, { ...loaded, actionSample: true, actionSampleTime: 2.5 }, start), true);
  assert.throws(() => normalizeRenderOptions({ hearts: 1 }), code('UNSUPPORTED_OPTION'));
  assert.throws(() => normalizeRenderOptions({ character: 'mem', stars: 1, hearts: 1 }), code('INCOMPATIBLE_OPTIONS'));
  assert.throws(() => validateLoadedRender(options, { ...loaded, capabilities: { ...loaded.capabilities, eyeEffects: ['tears'] } }), code('UNSUPPORTED_OPTION'));
  assert.deepEqual(parseRenderCli(['render', '--character', 'mem', '--hearts', '.8', '--stars', 'auto']).options,
    { character: 'mem', stars: 'auto', hearts: .8 });
});

test('capture readiness requires real frames, actual facial/body targets, settled blends and disabled blinking', () => {
  const options = normalizeRenderOptions(), loaded = state(), start = { bodyElapsed: 0, frameCount: 0 };
  assert.equal(renderStateSettled(options, loaded, start), true);
  assert.equal(renderStateSettled(normalizeRenderOptions({ expression: 'shy' }),
    { ...loaded, expression: 'shy', effectiveExpression: 'shy', poseWeights: { neutral: 1, shy: 0 } }, start), false);
  for (const patch of [{ frameCount: 2 }, { bodyElapsed: .79 }, { activePosture: 'think' }, { bodyTransitioning: true },
    { transitioning: true }, { prayerFaceTransitioning: true }, { blushTransitioning: true }, { autoBlink: true },
    { blinkWeight: .1 }, { effectiveExpression: 'shy' }, { poseWeights: { neutral: .5 } }, { faceBlushWeight: .2 },
    { camera: { projection: 'perspective', zoom: 1 } }, { characterStyle: { available: true, id: 'warm' } }])
    assert.equal(renderStateSettled(options, { ...loaded, ...patch }, start), false, JSON.stringify(patch));
});

test('head attitude CLI/API options normalize combinations, enforce compatibility and require settled head state', () => {
  assert.equal(RENDER_DEFAULTS.head, 'off');
  assert.equal(renderCatalog().headModes.length, 7);
  assert.equal(renderCatalog().headAttitudes.length, 7);
  assert.deepEqual(parseRenderCli(['render', '--head', 'chin_down,tilt_left']).options, { head: 'chin_down,tilt_left' });
  assert.equal(normalizeRenderOptions({ head: 'turn_right,chin_down,tilt_left' }).head, 'tilt_left,chin_down,turn_right');
  for (const bad of ['made_up', '', 'tilt_left, chin_down', null]) {
    assert.throws(() => normalizeRenderOptions({ head: bad }), code('INVALID_ARGS'), String(bad));
  }
  for (const conflict of ['tilt_left,tilt_right', 'chin_down,chin_up', 'turn_left,turn_right', 'off,tilt_left']) {
    assert.throws(() => normalizeRenderOptions({ head: conflict }), code('INCOMPATIBLE_OPTIONS'), conflict);
    assert.throws(() => parseRenderCli(['render', '--head', conflict]), code('INCOMPATIBLE_OPTIONS'), conflict);
  }
  const loaded = state();
  const catalog = loadedRenderCatalog(loaded);
  assert.equal(catalog.capabilities.head, true);
  assert.equal(catalog.capture.headSeparator, ',');
  assert.equal(catalog.postures.find(row => row.id === 'idle').headAllowed, true);
  assert.equal(catalog.postures.find(row => row.id === 'pray').headAllowed, false);
  validateLoadedRender(normalizeRenderOptions({ head: 'tilt_left,chin_down' }), loaded);
  assert.throws(() => validateLoadedRender(normalizeRenderOptions({ head: 'tilt_left' }), { ...loaded, capabilities: {} }), code('UNSUPPORTED_OPTION'));
  assert.throws(() => validateLoadedRender(normalizeRenderOptions({ posture: 'pray', head: 'tilt_left' }), loaded), code('INCOMPATIBLE_OPTIONS'));
  for (const [posture, head, gaze] of [['cup_ear', 'tilt_right', 'right'], ['cheek_rest', 'tilt_left', 'camera'], ['shush', 'chin_down', 'left']]) {
    const held = { ...loaded, actionOptions: [{ id: posture, loop: true }] };
    assert.equal(loadedRenderCatalog(held).postures[0].headAllowed, false);
    const args = ['render', '--posture', posture, '--gaze', gaze];
    validateLoadedRender(normalizeRenderOptions(parseRenderCli(args).options), held);
    const incompatible = normalizeRenderOptions(parseRenderCli([...args, '--head', head]).options);
    assert.throws(() => validateLoadedRender(incompatible, held), code('INCOMPATIBLE_OPTIONS'));
  }
  const headOptions = normalizeRenderOptions({ head: 'chin_down,tilt_left' });
  const start = { bodyElapsed: 0, frameCount: 0 };
  assert.equal(renderStateSettled(headOptions, {
    ...loaded,
    attention: { gaze: 'off', headAllowed: true, headAttitude: 'tilt_left,chin_down', effectiveHeadAttitude: null, headAttitudeTransitioning: true },
  }, start), false);
  assert.equal(renderStateSettled(headOptions, {
    ...loaded,
    attention: { gaze: 'off', headAllowed: true, headAttitude: 'tilt_left,chin_down', effectiveHeadAttitude: 'tilt_left,chin_down', headAttitudeTransitioning: false },
  }, start), true);
});

test('tear-trail is adult-only and capture waits for the held sample and each actual eyelid', () => {
  const modes = ['off', 'drop', 'stream'];
  assert.equal(normalizeRenderOptions().tearTrail, 'off');
  for (const mode of modes) assert.equal(parseRenderCli(['render', '--tear-trail', mode]).options.tearTrail, mode);
  for (const mode of ['stelle', null, 1]) assert.throws(() => normalizeRenderOptions({ tearTrail: mode }), code('INVALID_ARGS'));
  for (const character of ['mem', 'mini-cyrene']) {
    assert.equal(normalizeRenderOptions({ character, tearTrail: 'off' }).tearTrail, 'off');
    for (const tearTrail of modes.slice(1)) assert.throws(() => normalizeRenderOptions({ character, tearTrail }), code('UNSUPPORTED_OPTION'));
  }
  const loaded = state(), start = { bodyElapsed: 0, frameCount: 0 };
  const options = normalizeRenderOptions({ expression: 'closed_smile', tears: .9, tearTrail: 'stream' });
  loaded.expressionOptions.push({ id: 'closed_smile' });
  assert.throws(() => validateLoadedRender(options, loaded), code('UNSUPPORTED_OPTION'));
  Object.assign(loaded.capabilities, { eyeEffects: ['tears'], tearTrail: modes });
  assert.deepEqual(loadedRenderCatalog(loaded).capabilities.tearTrail, modes);
  validateLoadedRender(options, loaded);
  const tears = { requested: 1, weight: 1, left: 0, right: 0, closedLeft: 1, closedRight: 1, closedBead: 0 };
  Object.assign(loaded, { baseWeights: { closed_smile: 1 }, poseWeights: { closed_smile: 1 },
    baseExpression: 'closed_smile', effectiveExpression: 'closed_smile', eyeEffects: { tears } });
  assert.equal(renderStateSettled(options, loaded, start), false);
  loaded.tearTrail = 'stream';
  assert.equal(renderStateSettled(options, loaded, start), true);
  for (const side of ['left','right','closedLeft','closedRight','closedBead']) {
    const wrong = { ...tears, [side]: .45 };
    assert.equal(renderStateSettled(options, { ...loaded, eyeEffects: { tears: wrong } }, start), false, side);
  }
  assert.equal(renderStateSettled(options, { ...loaded, tearTrail: 'drop' }, start), false);
  const pooled = { ...options, tearTrail: 'off' };
  loaded.tearTrail = 'off';
  assert.equal(renderStateSettled(pooled, loaded, start), false);
  tears.closedBead = 1;
  assert.equal(renderStateSettled(pooled, loaded, start), true);
});
