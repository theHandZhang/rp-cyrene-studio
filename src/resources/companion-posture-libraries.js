// Original motions.json identities shared by authored poses and facial recipes.
export const MOTION_HASHES = Object.freeze({
  'mini-cyrene': '3af74f462c8f4c03e5563dc147fc28284e695723cd2e49cae6a30752d9cd9f42',
  mem: '20e01956b9d6f86b11087cd4eb5efa170da33866933d794bf5d9fa669b02908a',
});

// Approved native samples are frame indices on the joined 60 Hz BS/Loop/AS timeline.
// The asset graph and browser must agree on the exact bytes before exposing these IDs.
const action = (id, label, frame) => Object.freeze({ id, label, sampleTime: frame / 60 });
const library = (sha256, actions) => Object.freeze({
  file: 'postures-v2.json', sha256, actions: Object.freeze(actions),
});

export const POSTURES_V2 = Object.freeze({
  'mini-cyrene': library('f50713c46c52e1a5792f848d6a81b451a05b5cad3ba5a91bf7af1a04068fe0f4', [
    action('akimbo', '叉腰', 214),
    action('think', '思考', 202),
    action('worry', '担心', 139),
    action('chest', '胸前表态', 150),
    action('hold_arm', '抱臂', 144),
  ]),
  mem: library('8d0766d1377452fe1797c2bcdb2e0135e00652bf30e423146ab5347c88c6680c', [
    action('sad', '低落委屈', 205),
    action('consult', '凑近商量', 157),
    action('take_notes', '记笔记', 180),
  ]),
});
