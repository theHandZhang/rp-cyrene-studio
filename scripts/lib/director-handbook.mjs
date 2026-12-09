import assert from 'node:assert/strict';
import { EYE_EFFECT_DEFAULTS } from '../../src/animation/eye-effect-layer.js';
import { parseRenderCli } from './render-cli.mjs';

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
