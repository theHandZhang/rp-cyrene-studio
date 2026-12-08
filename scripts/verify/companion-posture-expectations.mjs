import assert from 'node:assert/strict';

// Independent expectations from the approved v02 review, measured at 768 × 1024.
export const legacyPostures = {
  'mini-cyrene': ['idle', 'talk', 'back_hands', 'talk_low'],
  mem: ['idle', 'happy', 'observe', 'akimbo', 'lean_in', 'happy_lean', 'recoil'],
};
export const approvedPostures = {
  'mini-cyrene': [
    ['akimbo', 214, .762, .009, -.111],
    ['think', 202, .79, -.035, -.124],
    ['worry', 139, .79, -.082, -.1],
    ['chest', 150, .79, -.012, -.098],
    ['hold_arm', 144, .79, .035, -.095],
  ],
  mem: [
    ['sad', 205, .988, -.064, -.027],
    ['consult', 157, 1.074, .021, .105],
    ['take_notes', 180, .984, .048, .052],
  ],
};

export function assertCompanionPostures(id, rows) {
  const expected = approvedPostures[id];
  assert.deepEqual(rows.map(row => row.id), [...legacyPostures[id], ...expected.map(([name]) => name)]);
  for (const [name, frame] of expected) {
    const row = rows.find(row => row.id === name);
    assert.equal(row.loop, false, id + '/' + name);
    assert.equal(row.sampleTime, frame / 60, id + '/' + name);
  }
}
