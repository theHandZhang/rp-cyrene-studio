// @ts-check
import { allowsSubtle, closedFace } from '../animation/expression-selection.js';
import { autoSweatWeight } from '../animation/eye-effect-layer.js';

// Only annotate IDs advertised by the loaded actor.
/** @type {Record<string, [string, string]>} */
const baseFaces = {
  neutral: ['neutral', '放松眉眼，适合安静倾听或平常交谈。'],
  happy: ['positive', '眉眼舒展、嘴角上扬，适合自然流露的喜悦。'],
  smile: ['positive', '微提嘴角，以浅笑回应对方。'],
  proud: ['positive', '抬眉含笑，适合小小的得意。'],
  shy: ['shy', '垂下眉眼，笑意收敛，适合迟疑地回应亲近。'],
  angry: ['negative', '眉头压低、嘴角收紧，适合明确表达不满。'],
  gentle: ['positive', '眉眼放柔、浅浅微笑，适合安慰与体贴的回应。'],
  surprise: ['playful', '眼睛睁大、嘴微张，适合意外听见消息的一瞬。'],
  trouble: ['negative', '眉间为难、嘴角收住，适合一时不知如何开口。'],
  sad: ['negative', '眉眼低落、嘴角下压，适合失落或告别。'],
  closed_smile: ['closed', '双眼含笑闭合，适合安心一笑或忍住眼泪。'],
  doubt: ['serious', '眉眼不对称，带着疑问等对方解释。'],
  pout: ['playful', '微微嘟嘴，适合轻声抱怨或撒娇。'],
  calm_closed: ['closed', '双眼平静闭合，适合沉思或祈愿。'],
  aggrieved: ['negative', '眉眼委屈、唇角低垂，适合努力忍住抱怨。'],
  awkward: ['shy', '笑意局促，适合被说中心事后的停顿。'],
  serious: ['serious', '收起笑意，目光认真，适合郑重开口。'],
  playful: ['playful', '嘴角带笑，适合打趣或分享秘密。'],
  sleepy: ['mood', '双眼平平地半眯着，慢眨一下，像是无语到不知该怎么接话。'],
  expectant: ['positive', '睁眼含笑，适合等待答复或惊喜。'],
  resigned: ['negative', '放松眼睑，显出无奈，适合认输或轻叹。'],
  disdain: ['negative', '眉眼冷淡，适合对玩笑露出嫌弃。'],
  sulky: ['negative', '抿起嘴、收住笑意，适合闹别扭或嘴硬逞强。'],
  hold_tears: ['negative', '眼眶含水、强忍泪意，适合压住委屈继续说话。'],
  stunned: ['mood', '内眉微抬、嘴唇微启，像是听到一句意料之外的话。'],
  tender: ['positive', '柔和半眯眼，浅笑着注视对方，适合安慰或释然。'],
  bite_lip: ['shy', '眉心微聚、下唇内收，适合欲言又止。'],
  concerned: ['serious', '眉头担忧，嘴角下垂，适合询问对方的近况。'],
  closed: ['closed', '双眼轻轻闭合，适合小憩或默默许愿。'],
  wink: ['playful', '角色左眼闭合、嘴角带笑，适合悄悄示意。'],
};
/** @type {Record<string, string>} */
const localFaces = {
  brow_soft: '放柔眉形，适合缓和语气。', brow_worried: '眉心显出担忧，可给笑脸加上一丝苦意。',
  brow_furrowed: '轻皱眉头，适合不满或认真思量。', brow_raised: '抬起眉毛，适合惊喜或追问。',
  brow_cocked: '单眉挑起，适合将信将疑的反应。',
  brow_knitted: '眉头微抬，眉线轻轻下弯，适合冷淡地打量对方。',
  mouth_smile: '轻扬唇角，适合藏不住的笑意。', mouth_open: '嘴唇轻开，适合将要应声。',
  mouth_o: '小圆口，适合短促惊呼。', mouth_tight: '抿紧双唇，适合克制或吃醋。',
  mouth_pout: '唇部轻撅，适合撒娇或小小抗议。', mouth_frown: '嘴角向下，适合失望或委屈。',
  mouth_grin: '张口开怀笑，适合听到好消息时的反应。', mouth_smirk: '单侧嘴角上扬，适合调侃或故意卖关子。',
  mouth_clenched: '双唇中段压紧，两侧微露齿，适合强忍羞恼或不满。',
  wink_left: '闭合角色左眼，适合俏皮地给出暗号。', wink_right: '闭合角色右眼，适合回应玩笑。',
  wink: '原生单眼 Wink 的代表帧，适合会心示意。',
  ear_up: '双耳上扬，适合听见动静。', ear_down: '双耳低垂，适合失落或害羞。',
  ear_asymmetric: '双耳一扬一垂，适合好奇或迟疑。', ear_twitch: '定格抖耳瞬间，适合突然被叫到名字。',
};
/** @type {Record<string, string>} */
const companionNotes = {
  'mini-cyrene/squeeze_eyes': '用力挤眼，适合被夸得不好意思或开心到躲闪。泪眼暂隐。',
  'mini-cyrene/cozy': '眯眼浅笑，适合晒太阳或被安抚后的放松。',
  'mini-cyrene/smug': '单眉轻挑、眯眼偷笑，适合藏着小秘密。',
  'mem/smug': '扬眉眯眼，露出狡黠的笑容，像是已经猜中了谜底。',
  'mem/laugh': '双眼弯起、张嘴大笑，适合听到笑话忍不住笑出声。',
};

// A face study assumes idle. A staged gesture or a halo needs its own framing.
/** @param {string} character */
function faceFraming(character) {
  return { recommendedView: character === 'mem' ? 'full' : 'closeup', recommendedZoom: 1,
    recommendedPan: { x: 0, y: 0 } };
}

/** @param {string} character
 * @param {{cyreneForm?: boolean, attention?: boolean, eyeEffects?: readonly string[]}} capabilities */
export function describeShots(character, capabilities) {
  const guides = [];
  if (character === 'cyrene' && capabilities.cyreneForm) guides.push({
    option: '--form technique', description: '神环与闪光头纱适合郑重告别。推荐 4032×3136 横幅，给右侧头纱留白。',
    recommendedView: 'portrait', recommendedZoom: .79, recommendedPan: { x: .08, y: -.07 },
  });
  if (capabilities.attention) {
    guides.push({ option: '--gaze up', description: '眼神向上，适合低头后偷偷抬眼。需选允许视线的基础脸。',
      ...faceFraming(character) });
    if (character !== 'cyrene') guides.push({
      option: '--head tilt_left', description: '待机时向画面左侧歪头，适合好奇地听对方说话。换姿态先查允许头部一栏。',
      recommendedView: 'full', recommendedZoom: .9, recommendedPan: { x: 0, y: 0 },
    });
  }
  if (capabilities.eyeEffects?.includes('brightEyes')) guides.push({
    option: '--bright-eyes 1', description: '虹膜泛起微光，适合重逢或心动。与暗眸互斥，闭眼侧隐藏。',
    ...faceFraming(character),
  });
  return guides;
}
/** @type {Record<string, string>} */
const postureNotes = {
  idle: '自然待机，适合倾听、轻声交谈与细微表情。',
  pray: '双手在身前祈愿，适合郑重许愿。',
  think: '手靠近脸侧思考，适合沉吟片刻。',
  akimbo: '手扶腰侧，适合自信表态或小小抗议。',
  talk: '定格交谈中的手势，适合说到要紧之处。',
  hold_arm: '双臂收在身前，适合有所保留的回应。',
  spread: '张手示意，适合解释或展示。',
  chest: '手放在胸前，适合诚恳表态。',
  worry: '双手收在胸前，适合担心对方时的迟疑。',
  cover_mouth: '抬手掩嘴，适合吃惊或忍笑。',
  cup_ear: '手掌拢在耳边，适合靠近倾听。',
  wave: '抬起一只手轻挥，适合重逢时打招呼。',
  shy_hands: '双手在身前轻握，适合欲言又止。',
  reach_out: '伸出手掌邀请，适合等对方把手交过来。',
  cheek_rest: '单手轻托脸颊，适合安静听对方说话。',
  shush: '食指靠近唇边，适合低声提醒保密。',
  heart_chest: '双手轻叠按在心口，适合心动、感动或松一口气。',
  hug_self: '单手轻扶对侧上臂，适合失落、怕冷或缺乏安全感时的倾诉。',
  'cyrene/skirt_lift': '双手捏住前侧裙摆轻轻提起，可搭配嫌弃的表情，微抬下巴直视镜头。',
  back_hands: '将双手背在身后，适合轻松地等候。',
  talk_low: '压低交谈的手势，适合轻声搭话。',
  'mini-cyrene/akimbo': '单手叉腰，适合自信地提出主意。',
  'mini-cyrene/think': '一手靠近嘴边，另一臂横在身前，适合思考对方的话。',
  'mini-cyrene/worry': '双手握起收在胸前，适合担心又不敢追问的时刻。',
  'mini-cyrene/chest': '一手轻按胸口，适合认真许诺。',
  'mini-cyrene/hold_arm': '双臂交叠抱在胸前，适合有所保留地听对方解释。',
  happy: '定格开心时的身体动作，适合突然听到好消息。',
  observe: '竖耳观察，适合循声寻找动静。',
  lean_in: '身体前倾凑近，适合专注听秘密。',
  happy_lean: '开心地歪过身，适合向同伴撒娇。',
  recoil: '身体受惊后仰，适合被突如其来的声音吓到。',
  'mem/sad': '低头垂手，适合受委屈后默不作声。可叠 ear_down 让双耳低垂。',
  'mem/consult': '凑近并把双手收在胸前，适合小声商量。',
  'mem/take_notes': '记笔记动作不带纸笔道具，画面更像向前伸手，适合示意对方靠近。',
};

/** @param {string} character @param {import('../animation/expression-selection.js').ExpressionOption} row
 * @param {readonly string[]} eyeEffects @param {readonly string[]} intensities */
export function describeExpression(character, row, eyeEffects, intensities) {
  const layer = row.layer ?? 'base';
  const base = layer === 'base';
  const [category, description] = Object.hasOwn(baseFaces, row.id) ? baseFaces[row.id] : [];
  const eyesOccupied = base && !allowsSubtle(row);
  const autoEffects = base ? [...(row.autoEffects ?? [])] : [];
  if (base && character === 'cyrene' && row.id === 'hold_tears') autoEffects.push('tears');
  if (base && autoSweatWeight(character, row.id)) autoEffects.push('sweat');
  const overlayDescription = Object.hasOwn(localFaces, row.id) ? localFaces[row.id] : row.label;
  const note = companionNotes[character + '/' + row.id];
  const framed = note || ['stunned', 'tender', 'bite_lip', 'mouth_grin', 'mouth_smirk'].includes(row.id);
  return { ...row, layer, category: base ? row.category ?? category ?? 'neutral' : layer,
    description: note ?? row.description ?? (base ? description : overlayDescription) ?? row.label,
    ...(framed ? faceFraming(character) : {}),
    occupiesEyes: eyesOccupied || layer === 'eye',
    suppressesGaze: base && (closedFace(row.id) || (row.blocksEyeOverlay === true && row.id !== 'wink')),
    autoEffects: autoEffects.filter(id => eyeEffects.includes(id)),
    allowsSubtle: intensities.includes('subtle') && (base ? !eyesOccupied : layer === 'brow' || layer === 'mouth'),
  };
}

/** @param {string} character @param {{id: string, label?: string}} row @param {boolean} headAllowed */
export function describePosture(character, row, headAllowed) {
  const description = postureNotes[character + '/' + row.id]
    ?? (Object.hasOwn(postureNotes, row.id) ? postureNotes[row.id] : row.label);
  if (headAllowed) return description;
  return description + '保持 --head off，允许视线的表情可配 --gaze。';
}
