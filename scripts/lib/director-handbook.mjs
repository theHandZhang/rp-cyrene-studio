import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeRenderOptions, renderCatalog, validateCatalogRender } from '../../src/app/render-contract.js';
import { EYE_EFFECT_DEFAULTS } from '../../src/animation/eye-effect-layer.js';
import { parseRenderCli } from './render-cli.mjs';

const directory = new URL('../../skills/render-character/', import.meta.url);
const inline = value => '`' + value + '`';
const yesNo = value => value ? '是' : '否';
function table(headers, rows) {
  return [headers, headers.map(() => '---'), ...rows]
    .map(cells => '| ' + cells.map(cell => String(cell).replaceAll('|', '\\|')).join(' | ') + ' |')
    .join('\n');
}

/** Print the resource-backed tables in the same order as the CLI roster. */
export function formatCatalogTables(catalogs) {
  const sections = [];
  const { characters, styles } = renderCatalog();
  for (const { id } of characters) {
    const catalog = catalogs[id];
    assert.equal(catalog?.character, id, 'Missing loaded catalog for ' + id);
    assert.deepEqual(catalog.styles, styles);
    sections.push('## ' + catalog.label + ' ' + inline(id), '### 待机镜头', table(
      ['参数', '剧情与视觉', '推荐视图', '缩放', '水平偏移', '垂直偏移'],
      catalog.shotGuides.map(row => [inline(row.option), row.description, inline(row.recommendedView),
        row.recommendedZoom, row.recommendedPan.x, row.recommendedPan.y]),
    ), '### 基础脸');
    sections.push(table(
      ['ID', '语义分组', '剧情与视觉', '占眼', '抑制视线', '可柔化', '自动效果'],
      catalog.expressions.filter(row => row.layer === 'base').map(row => [
        inline(row.id), row.category, row.description, yesNo(row.occupiesEyes), yesNo(row.suppressesGaze),
        yesNo(row.allowsSubtle), row.autoEffects.map(inline).join('、') || '—',
      ]),
    ));
    sections.push('### 局部叠加', table(
      ['层', 'ID', '剧情与视觉', '可柔化', '定格秒数'],
      catalog.expressions.filter(row => row.layer !== 'base').map(row => [
        inline(row.layer), inline(row.id), row.description, yesNo(row.allowsSubtle), row.sampleTime ?? '—',
      ]),
    ));
    const faces = catalog.expressions.filter(row => row.recommendedView);
    sections.push('### 表情特写与耳尖留白', table(
      ['表情或嘴层', '推荐视图', '缩放', '水平偏移', '垂直偏移'],
      faces.map(row => [inline(row.id), inline(row.recommendedView), row.recommendedZoom,
        row.recommendedPan.x, row.recommendedPan.y]),
    ), '### 可截姿态', table(
      ['ID', '剧情与动作', '循环', '定格秒数', '允许头部', '推荐视图', '缩放', '水平偏移', '垂直偏移'],
      catalog.postures.map(row => [
        inline(row.id), row.description, yesNo(row.loop), row.sampleTime ?? '—', yesNo(row.headAllowed),
        row.recommendedView ? inline(row.recommendedView) : '—', row.recommendedZoom ?? '—',
        row.recommendedPan?.x ?? '—', row.recommendedPan?.y ?? '—',
      ]),
    ));
  }
  sections.push('## 光影风格', table(
    ['ID', '名称', '画面'], styles.map(row => [inline(row.id), row.name, row.description]),
  ));
  return sections.join('\n\n');
}

// Handbook commands use literal, single-line arguments so the same examples work
// in PowerShell and POSIX shells. No shell, expansion or filesystem action here.
function literalArgs(line) {
  const tokens = [];
  const token = /(?:"([^"]*)"|'([^']*)'|([^\s"']+))(?:\s+|$)/gyu;
  let offset = 0;
  while (offset < line.length) {
    const match = token.exec(line);
    assert.ok(match, 'Malformed literal command at: ' + line.slice(offset));
    tokens.push(match[1] ?? match[2] ?? match[3]);
    offset = token.lastIndex;
  }
  return tokens;
}

export function handbookExamples(skill) {
  const examples = [];
  for (const [line] of skill.matchAll(/^[ \t]*node[ \t]+[^\r\n]+/gmu)) {
    const [, entry, ...argv] = literalArgs(line.trim());
    assert.match(entry, /(?:^|[\\/])render-character\.mjs$/u, line);
    examples.push({ kind: 'command', line, entry, ...parseRenderCli(argv) });
  }
  for (const [, character, flags] of skill.matchAll(/^\|[^|]+\| `([^`]+)` \| `(--[^`]+)` \|\r?$/gmu)) {
    const args = literalArgs(flags);
    examples.push({ kind: 'recipe', line: flags, ...parseRenderCli(['render', '--character', character, ...args]) });
  }
  return examples;
}

function listedIds(cell, eyeEffect = false) {
  return cell.split('、').map(item => {
    if (eyeEffect && item.startsWith('`') && item.endsWith('`') && Object.hasOwn(EYE_EFFECT_DEFAULTS, item.slice(1, -1)))
      return item.slice(1, -1);
    assert.match(item, /^`[a-z][a-z0-9_-]*`$/u, 'Invalid catalog ID cell: ' + cell);
    return item.slice(1, -1);
  });
}

// Every ID in a pitfall has an explicit actor scope and a testable catalog claim.
export function verifyPitfalls(reference, catalogs) {
  const section = reference.split(/^## 常见坑位\s*$/mu)[1];
  assert.ok(section, 'Missing pitfalls in character-catalog.md');
  const rows = section.trim().split(/\r?\n/u).slice(2);
  assert.ok(rows.length, 'Empty pitfalls table');
  for (const row of rows) {
    const cells = row.split('|').map(cell => cell.trim());
    assert.equal(cells.length, 6, row);
    const [, scope, claim, names, advice] = cells;
    const actors = scope === '三角色' ? Object.keys(catalogs) : listedIds(scope);
    const ids = listedIds(names, claim === '眼部特效');
    for (const [, mentioned] of advice.matchAll(/`([^`]+)`/gu)) assert.ok(ids.includes(mentioned), row);
    for (const actor of actors) {
      assert.ok(Object.hasOwn(catalogs, actor), 'Unknown actor in pitfalls: ' + actor);
      const catalog = catalogs[actor];
      for (const id of ids) {
        const face = catalog.expressions.find(item => item.id === id);
        const posture = catalog.postures.find(item => item.id === id);
        const facts = {
          '基础脸': face?.layer === 'base',
          '眉层': face?.layer === 'brow',
          '眼层': face?.layer === 'eye',
          '眼部特效': catalog.capabilities.eyeEffects.includes(id),
          '禁头部姿态': posture?.headAllowed === false,
          '可调头部姿态': posture?.headAllowed === true,
          '可截姿态': Boolean(posture),
          '有推荐构图的姿态': Boolean(posture?.recommendedView && Number.isFinite(posture.recommendedZoom)
            && Number.isFinite(posture.recommendedPan?.x) && Number.isFinite(posture.recommendedPan?.y)),
          '已移除表情': !face,
          '当前不可截姿态': !posture,
        };
        assert.equal(facts[claim], true, 'Pitfall catalog mismatch: ' + [actor, claim, id].join(' / '));
      }
    }
  }
  return rows.length;
}

// Check the literal flags, including recommendations equal to CLI defaults.
// A director can choose the camera angle independently of this framing.
export function verifyRecommendedFraming(options, posture) {
  if (!posture.recommendedPan) return;
  assert.deepEqual([options.view, options.zoom, options.panX, options.panY],
    [posture.recommendedView, posture.recommendedZoom, posture.recommendedPan.x, posture.recommendedPan.y],
    'Expected explicit recommended --view, --zoom, --pan-x and --pan-y for ' + posture.id);
}

/** Called by test:render using the three actual CLI list replies. */
export async function verifyDirectorHandbook(catalogs) {
  const [skill, reference] = await Promise.all([
    readFile(new URL('SKILL.md', directory), 'utf8'),
    readFile(new URL('references/character-catalog.md', directory), 'utf8'),
  ]);
  const markers = /<!-- catalog:start -->\n([\s\S]*?)\n<!-- catalog:end -->/u;
  const actual = markers.exec(reference.replaceAll('\r\n', '\n'))?.[1].trim().split('\n');
  assert.ok(actual, 'Missing catalog tables in character-catalog.md');
  const expected = formatCatalogTables(catalogs).split('\n');
  for (let i = 0; i < Math.max(actual.length, expected.length); i++) {
    assert.equal(actual[i], expected[i], 'character-catalog.md table drift at row ' + (i + 1));
  }
  const examples = handbookExamples(skill);
  const commands = examples.filter(row => row.kind === 'command' && row.command === 'render');
  assert.ok(commands.length >= 6 && commands.length <= 8, 'Provide 6–8 complete render examples');
  assert.deepEqual(new Set(commands.map(row => row.options.character)), new Set(Object.keys(catalogs)));
  const cli = fileURLToPath(new URL('../render-character.mjs', import.meta.url));
  const web = fileURLToPath(new URL('../../', import.meta.url));
  for (const { kind, line, command, entry, options } of examples) {
    if (kind === 'command') assert.equal(path.resolve(web, entry), cli, 'Wrong CLI path: ' + line);
    if (command === 'list') continue;
    const settings = normalizeRenderOptions(options);
    const catalog = catalogs[settings.character];
    const requestedEffects = Object.keys(EYE_EFFECT_DEFAULTS).filter(id => Object.hasOwn(options, id));
    try {
      validateCatalogRender(settings, catalog, requestedEffects);
      const suppressed = settings.expression.split(',').some(id => catalog.expressions.find(row => row.id === id)?.suppressesGaze);
      if (suppressed) assert.equal(settings.gaze, 'off');
      const posture = catalog.postures.find(row => row.id === settings.posture);
      const framing = settings.form === 'technique'
        ? catalog.shotGuides.find(row => row.option === '--form technique') : posture;
      verifyRecommendedFraming(options, framing);
    } catch (error) {
      throw new Error('Invalid handbook example: ' + line, { cause: error });
    }
  }
  return { commands: commands.length, recipes: examples.filter(row => row.kind === 'recipe').length,
    pitfalls: verifyPitfalls(reference, catalogs), characters: Object.keys(catalogs) };
}
