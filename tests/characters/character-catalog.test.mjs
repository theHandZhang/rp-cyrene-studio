import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTER_IDS, CHARACTER_CATALOG, initialCharacter, characterLabel } from '../../src/characters/character-catalog.js';

test('three peers have independent explicit IDs and names', () => {
  assert.deepEqual(CHARACTER_IDS, ['cyrene', 'mini-cyrene', 'mem']);
  assert.deepEqual(CHARACTER_IDS.map(characterLabel), ['昔涟', '小昔涟', '迷迷']);
  assert.ok(Object.isFrozen(CHARACTER_CATALOG));
  assert.ok(CHARACTER_IDS.every(id => Object.isFrozen(CHARACTER_CATALOG[id])));
});
test('default entry selects only adult, never a group', () => {
  for (const search of ['', '?companions=all', '?companions=none', '?sceneManifestUrl=', '?projection=orthographic']) assert.equal(initialCharacter(search), 'cyrene');
});
test('every actor supports a direct independent URL', () => {
  for (const id of CHARACTER_IDS) assert.equal(initialCharacter(`?character=${id}`), id);
});
test('explicit actor overrides historical companion and scenery query', () => {
  assert.equal(initialCharacter('?character=mem&companions=mini-cyrene&sceneManifestUrl='), 'mem');
  assert.equal(initialCharacter('?character=cyrene&companions=mem'), 'cyrene');
});
test('historical single companion link now selects one independent actor', () => {
  for (const id of ['mini-cyrene', 'mem']) assert.equal(initialCharacter(`?companions=${id}`), id);
});
test('invalid, empty, or forged actor IDs cannot create new resource requests', () => {
  for (const id of ['', 'group', '__proto__', '../../other', 'https://example.test/avatar']) assert.equal(initialCharacter(`?character=${encodeURIComponent(id)}&companions=mem`), 'cyrene');
  assert.equal(characterLabel('__proto__'), '角色');
});
