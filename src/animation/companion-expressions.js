import { MOTION_HASHES } from '../resources/companion-posture-libraries.js';

// Web-authored expressions use verified PMX vertex morphs and a procedural
// cheek displacement bound to the verified mini-Cyrene face geometry.
// Exact Unicode (including full/half-width characters) is significant.
const expression = (id, label, category, description, weights, eyes = [], blinkDurationScale = 1, options = {}) => Object.freeze({
  id, label, category, description, weights: Object.freeze(weights), eyeMorphs: Object.freeze(eyes),
  blinkDurationScale, suppressBlink: false, authored: true, ...options,
});
// The six shared recipes shipped before Phase 2. Each model profile lists its full set.
export const COMPANION_EXPRESSION_IDS = Object.freeze(['doubt', 'expectant', 'aggrieved', 'angry', 'sleepy', 'proud']);
export const MINI_CHEEK_PUFF = 'web:mini-cheek-puff';
// Keep the native upper and lower arches clear of the tongue at full intensity.
export const MEM_GRIN_WEIGHT = .88;
export const COMPANION_SWEAT_MORPH = '汗颜';
export const COMPANION_EYE_MORPHS = Object.freeze({ tears: '涙', stars: '星目 ', hearts: 'はぁと' });
const tears = Object.freeze({ autoEffects: Object.freeze({ tears: 1 }) });
const stars = Object.freeze({ autoEffects: Object.freeze({ stars: 1 }) });
const occupiedEyes = Object.freeze({ suppressBlink: true, blocksEyeOverlay: true });
const closedEyes = Object.freeze({ ...occupiedEyes, closedTears: true });
export const COMPANION_EXPRESSION_PROFILES = Object.freeze({
  'mini-cyrene': Object.freeze({
    modelSha256: '68af9fcb059bb26f06080de15765eb1a2a6812b6c62d74daab03f50819547fb1',
    expressions: Object.freeze([
      expression('doubt', '疑惑', 'mood', '轻挑单侧眉 · 小小疑问',
        { '怒り右': .55, '困る': .22, 'じと目': .15, 'お': .62, '口角下げ': .16 }, ['じと目']),
      expression('expectant', '期待', 'joy', '睁眼浅笑 · 等待回应',
        { '上': .25, 'びっくり': .25, '口角上げ': .35, 'にやり３': .25 }, ['びっくり']),
      expression('aggrieved', '委屈', 'mood', '低落眉眼 · 轻撇嘴',
        { '悲しい': .75, '慈愛2': .42, '口角下げ': .50, '心配する': .20 }, ['慈愛2']),
      expression('angry', '小生气', 'mood', '轻皱眉 · 抿嘴不满',
        { '怒り': .60, 'ｷﾘｯ2': .40, 'ムッ': .80 }, ['ｷﾘｯ2']),
      expression('sleepy', '无语', 'mood', '半眯眼慢眨，露出无语的神色。',
        { '困る': .12, 'じと目2': .70, 'う': .12 }, ['じと目2'], 1.8),
      expression('proud', '得意', 'joy', '半眯眼 · 自信小笑',
        { '真面目': .20, 'じと目': .35, 'にやり２': .65, 'にやり３': .20 }, ['じと目']),
      expression('shy', '害羞', 'mood', '乖巧垂睑 · 腼腆浅笑',
        { 'おとなしい': .78, '困る': .22, 'にやり３': .35 }, ['おとなしい']),
      expression('playful', '俏皮', 'joy', '俏皮猫嘴 · 微挑眉',
        { 'ワ': .72, '上': .25, 'じと目': .16 }, ['じと目']),
      expression('teary', '泪汪汪', 'mood', '含泪撇嘴 · 泪眼自动开启',
        { '倒ω': .68, '悲しい': .62, '慈愛2': .32 }, ['慈愛2'], 1, tears),
      expression('flustered', '慌乱', 'mood', '慌张圆眼 · 微张嘴',
        { 'はちゅ目': 1, '困る': .55, '大口': .48, '痛み': .14 }, ['はちゅ目'], 1, occupiedEyes),
      expression('puff_cheek', '单边鼓腮', 'mood', '角色左颊微鼓 · 闭口',
        { [MINI_CHEEK_PUFF]: 1, 'ムッ': .76 }),
      // The native tear rings visibly cross the lower bars of はぅ at 0° and 35°.
      expression('squeeze_eyes', '紧闭挤眼', 'mood', '用力挤眼 · 泪眼暂隐',
        { 'はぅ': 1, '困る': .35, '倒ω': .35 }, ['はぅ'], 1, occupiedEyes),
      expression('cozy', '惬意眯眼', 'rest', '放松地眯起眼睛 · 浅浅微笑',
        { 'なごみ': 1, '口角上げ': .55 }, ['なごみ'], 1, closedEyes),
      expression('smug', '小坏笑', 'joy', '单眉轻挑 · 眯眼偷笑',
        { 'にやり': 1, 'じと目': .58, '怒り右': .56 }, ['じと目']),
      expression('disdain', '嫌弃', 'mood', '半眯冷眼，眉心微拧，嘴角下撇。',
        { 'じと目': .59, 'ｷﾘｯ': .23, '怒り': .61, 'やっかい': .29, '下': .15, '口角下げ': .83, '∧': .20, 'ムッ': .09 },
        ['じと目', 'ｷﾘｯ'], 1, { motionSha256: MOTION_HASHES['mini-cyrene'] }),
    ]),
  }),
  mem: Object.freeze({
    modelSha256: '65506b23f2463456084f0fc1ef802f90cd3b9fe09f499345ab7377984916f012',
    expressions: Object.freeze([
      expression('doubt', '好奇', 'mood', '好奇眉眼 · 小圆口',
        { '困る': .45, 'びっくり': .12, 'じと目': .14, 'お': .72, '口横缩げ': .15 }, ['びっくり', 'じと目']),
      expression('expectant', '期待', 'joy', '睁圆眼睛 · 等待夸奖',
        { '上': .40, 'びっくり': .38, 'にやり３': .45 }, ['びっくり']),
      expression('aggrieved', '委屈', 'mood', '委屈眉眼 · 小小撇嘴',
        { '悲しい': .85, '慈愛2': .58, '口角下げ': .65 }, ['慈愛2']),
      expression('angry', '气呼呼', 'mood', '收紧眼形 · 撅嘴不满',
        { '怒り': .72, 'ｷﾘｯ2': .55, 'ムッ': .90 }, ['ｷﾘｯ2']),
      expression('sleepy', '无语', 'mood', '半眯着眼慢眨一下，像是无语地应了一声。',
        { '下': .18, 'じと目2': .82, 'う': .18 }, ['じと目2'], 2.1),
      expression('proud', '得意', 'joy', '半眯眼 · 得意小笑',
        { '上': .20, 'じと目': .45, 'にやり３': .55 }, ['じと目']),
      expression('yawn', '小哈欠', 'rest', '垂眼 · 纵向小圆口',
        { 'じと目2': .92, 'お': .95, 'あ': .37, '口下': .10, '口横缩げ': .82 }, ['じと目2'], 1.8),
      expression('starry', '亮晶晶', 'joy', '睁眼小笑 · 星星眼自动开启',
        { '上': .35, 'びっくり': .22, 'ワ1': .36 }, ['びっくり'], 1, stars),
      expression('shy', '害羞', 'mood', '垂睑收笑 · 额角一点汗',
        { '困る': .26, '慈愛2': .42, 'ワ2': .25 }, ['慈愛2'], 1,
        { requiredMorphs: Object.freeze([COMPANION_SWEAT_MORPH]) }),
      expression('teary', '泪汪汪', 'mood', '低眉撇嘴 · 泪眼自动开启',
        { '悲しい': .70, '倒ω': .66, 'じと目2': .20 }, ['じと目2'], 1, tears),
      expression('smug', '狡黠笑', 'joy', '轻扬双眉 · 眯眼露出得意的笑',
        { 'にやり': 1, 'じと目': .62, '上': .34 }, ['じと目']),
      expression('laugh', '开怀大笑', 'joy', '双眼弯起 · 张嘴大笑',
        { '笑い2': 1, 'ワ1': MEM_GRIN_WEIGHT }, ['笑い2'], 1, closedEyes),
    ]),
  }),
});

/** Optional recipes require the verified model, their vertex morphs, and any
 * bound eye effects they drive. Manifest expressions keep priority. */
export function resolveCompanionExpressions(manifest, morphNames, boundEyeMorphNames) {
  const profile = Object.hasOwn(COMPANION_EXPRESSION_PROFILES, manifest.id) ? COMPANION_EXPRESSION_PROFILES[manifest.id] : null;
  const matched = Boolean(profile && profile.modelSha256 === manifest.modelSha256);
  const available = new Set(morphNames), boundEyeMorphs = new Set(boundEyeMorphNames);
  const ids = new Set(manifest.expressions.map(e => e.id));
  const additions = [], unavailable = [];
  for (const row of matched ? profile.expressions : []) {
    const missing = [...Object.keys(row.weights), ...(row.requiredMorphs ?? [])].filter(name => !available.has(name));
    for (const id of Object.keys(row.autoEffects ?? {})) {
      const name = COMPANION_EYE_MORPHS[id];
      if (!available.has(name) || !boundEyeMorphs.has(name)) missing.push(name);
    }
    if (ids.has(row.id) || missing.length) unavailable.push({ id: row.id, reason: ids.has(row.id) ? 'manifest-owns-id' : 'missing-morphs', missing });
    else if (row.motionSha256 && row.motionSha256 !== manifest.motionLibrary?.sha256)
      unavailable.push({ id: row.id, reason: 'motion-library-mismatch', missing });
    else additions.push(row);
  }
  return {
    expressions: [...manifest.expressions, ...additions],
    eyeMorphs: [...new Set([...(manifest.blink?.eyeMorphs ?? []), ...additions.flatMap(e => e.eyeMorphs)])],
    diagnostics: { id: 'companion-daily-expressions-v1', matched, enabled: additions.map(e => e.id), unavailable,
      reason: matched ? null : 'No verified expression profile for this model identity.',
      policy: 'Per-character Web facial recipes bound to verified native morphs and face geometry.' },
  };
}
