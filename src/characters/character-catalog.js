export const CHARACTER_IDS = Object.freeze(['cyrene', 'mini-cyrene', 'mem']);
export const CHARACTER_CATALOG = Object.freeze({
  cyrene: Object.freeze({ label: '昔涟', description: '独立表情 · 身体姿态 · 泛红' }),
  'mini-cyrene': Object.freeze({ label: '小昔涟', description: '原生表情 · 独立动作' }),
  mem: Object.freeze({ label: '迷迷', description: '原生表情 · 浮空动作' }),
});

/** A URL chooses one actor only. Historical companion links never enable a group. */
export function initialCharacter(search = '') {
  const params = new URLSearchParams(search);
  if (params.has('character')) return CHARACTER_IDS.includes(params.get('character')) ? params.get('character') : 'cyrene';
  const legacy = params.get('companions');
  return legacy === 'mini-cyrene' || legacy === 'mem' ? legacy : 'cyrene';
}

export function characterLabel(id) { return CHARACTER_CATALOG[id]?.label ?? '角色'; }
