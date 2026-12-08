import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { handbookExamples, verifyPitfalls, verifyRecommendedFraming } from '../../scripts/lib/director-handbook.mjs';
import { loadedRenderCatalog, normalizeRenderOptions, renderCatalog } from '../../src/app/render-contract.js';

const skill = new URL('../../skills/render-character/SKILL.md', import.meta.url);

test('published RP examples parse as real CLI commands and include a restrained shot and framed invitation', async () => {
  const examples = handbookExamples(await readFile(skill, 'utf8'));
  const shots = examples.filter(row => row.kind === 'command' && row.command === 'render')
    .map(row => normalizeRenderOptions(row.options));
  assert.ok(shots.length >= 6 && shots.length <= 8);
  assert.deepEqual(new Set(shots.map(shot => shot.character)), new Set(renderCatalog().characters.map(row => row.id)));
  assert.ok(shots.some(shot => shot.intensity === 'subtle' && shot.posture === 'idle' && shot.view === 'closeup'
    && shot.tears === 'auto' && shot.sweat === 'auto' && shot.tearTrail === 'off'));
  assert.ok(shots.some(shot => shot.posture === 'reach_out' && shot.projection === 'perspective'
    && shot.panX !== 0 && shot.panY !== 0));
  assert.ok(examples.some(row => row.command === 'list' && row.options.character));
  assert.ok(examples.some(row => row.kind === 'recipe' && row.options.posture === 'shush'));
});

test('the technique shot guide and published wide shots agree on high-resolution 9:7 output', async () => {
  const catalog = loadedRenderCatalog({
    ready: true, characterId: 'cyrene', characterStyle: { available: true }, capabilities: { cyreneForm: true },
    expressionOptions: [], actionOptions: [],
  });
  const guide = catalog.shotGuides.find(row => row.option === '--form technique');
  for (const file of [skill, new URL('../../README.md', import.meta.url)]) {
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/u);
    const examples = handbookExamples(lines.filter(line => line.startsWith('node scripts/render-character.mjs render ')
      || line.startsWith('|')).join('\n'));
    const technique = examples.find(row => row.options.form === 'technique');
    assert.ok(technique, file.pathname);
    for (const { options, line } of examples) {
      if (options.form !== 'technique' && !['wave', 'shy_hands', 'reach_out', 'shush'].includes(options.posture)) continue;
      assert.deepEqual([options.width, options.height], [4032, 3136], line);
    }
    assert.ok(guide.description.includes(`${technique.options.width}×${technique.options.height}`), guide.description);
  }
});

test('a malformed handbook recipe fails at CLI parsing just like a fenced command', () => {
  for (const example of [
    '| 听完再答 | `cyrene` | `--head turn_right,turn_left` |',
    '```powershell\nnode scripts/render-character.mjs render --head turn_right,turn_left\n```',
  ]) {
    assert.throws(() => handbookExamples(example), { code: 'INCOMPATIBLE_OPTIONS' });
  }
});

test('recipes use all four explicit catalog framing flags even when defaults match or the shot rotates', async () => {
  const recipes = handbookExamples(await readFile(skill, 'utf8')).filter(row => row.kind === 'recipe');
  for (const { options } of recipes) {
    const { postures: [posture] } = loadedRenderCatalog({
      ready: true, characterId: options.character, characterStyle: { available: true }, capabilities: {},
      expressionOptions: [], actionOptions: [{ id: options.posture, loop: true }],
    });
    if (!posture.recommendedPan) continue;
    verifyRecommendedFraming(options, posture);
    for (const [key, wrong] of [['view', 'closeup'], ['zoom', 4], ['panX', .35], ['panY', -.35]]) {
      const incomplete = { ...options };
      delete incomplete[key];
      assert.throws(() => verifyRecommendedFraming(incomplete, posture), assert.AssertionError);
      assert.throws(() => verifyRecommendedFraming({ ...options, [key]: wrong }, posture), assert.AssertionError);
    }
  }
});

test('shell fence language and a quoted script path do not hide examples from validation', () => {
  for (const fence of ['bash', 'sh', 'powershell', '']) {
    const [example] = handbookExamples('```' + fence + '\nnode "C:/RP Library/scripts/render-character.mjs" list --character mem\n```');
    assert.equal(example.command, 'list');
    assert.equal(example.options.character, 'mem');
  }
});

test('pitfalls reject the wrong actor, slot, removed status and unscoped mentions', () => {
  const catalogs = { mem: { expressions: [{ id: 'wink', layer: 'base' }], postures: [],
    excludedPostures: [], capabilities: { eyeEffects: [] } } };
  const header = '## 常见坑位\n\n| 角色 | 目录项 | ID | 说明 |\n|---|---|---|---|\n';
  const valid = '| `mem` | 基础脸 | `wink` | 眨眼 |';
  assert.equal(verifyPitfalls(header + valid, catalogs), 1);
  const iris = '| `cyrene` | 眼部特效 | `brightEyes` | 亮眸微光 |';
  const adult = { cyrene: { ...catalogs.mem, capabilities: { eyeEffects: ['brightEyes'] } } };
  assert.equal(verifyPitfalls(header + iris, adult), 1);
  assert.throws(() => verifyPitfalls(header + iris.replace('brightEyes', 'brighteyes'), adult), assert.AssertionError);
  assert.throws(() => verifyPitfalls(header + iris.replace('眼部特效', '基础脸'), adult), assert.AssertionError);
  for (const row of [valid.replace('mem', 'other'), valid.replace('基础脸', '眼层'),
    valid.replace('基础脸', '已移除表情'), valid.replace('眨眼', '`other`')]) {
    assert.throws(() => verifyPitfalls(header + row, catalogs), assert.AssertionError);
  }
});
