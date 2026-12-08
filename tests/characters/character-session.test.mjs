import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacterSession, CHARACTER_SESSION_IDS } from '../../src/characters/character-session.js';

function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
function actor(id) { return { id, elapsed: 0, paused: false, expression: 'neutral', disposed: 0,
  advance(dt) { if (!this.paused) this.elapsed += dt; }, dispose() { this.disposed++; } }; }
function harness(load) {
  const attached = new Set(), events = [], resets = [];
  const session = createCharacterSession({ load,
    onActivate(_actor, id) { attached.add(id); events.push(['on', id]); },
    onDeactivate(_actor, id) { attached.delete(id); events.push(['off', id]); },
    onReset(id) { resets.push(id); } });
  return { session, attached, events, resets };
}

test('peer session is synchronous, starts off and does not select or load an adult', async () => {
  const calls = []; const { session } = harness(async id => { calls.push(id); return actor(id); });
  assert.equal(session.selectedId, null); assert.equal(session.activeActor, null);
  assert.deepEqual(session.entries().map(([id, slot]) => [id, slot.status]), CHARACTER_SESSION_IDS.map(id => [id, 'off']));
  assert.deepEqual(calls, []);
  assert.equal(await session.selectCharacter('mem'), true);
  assert.deepEqual(calls, ['mem']); assert.equal(session.getSlot('cyrene').status, 'off');
  session.dispose();
});

test('invalid IDs never change selection, load resources or expose object prototypes', async () => {
  const calls = []; const { session } = harness(async id => { calls.push(id); return actor(id); });
  await session.selectCharacter('mini-cyrene');
  for (const id of ['group', 'all', 'portrait', 'constructor', '__proto__', '', null, {}, ['mem']]) assert.equal(await session.selectCharacter(id), false);
  assert.equal(session.selectedId, 'mini-cyrene'); assert.deepEqual(calls, ['mini-cyrene']); session.dispose();
});

test('rapid A to B: late A fills cache but never attaches or steals selection', async () => {
  const a = deferred(), b = deferred();
  const { session, attached, events } = harness(id => id === 'cyrene' ? a.promise : b.promise);
  const selectingA = session.selectCharacter('cyrene'), selectingB = session.selectCharacter('mem');
  const actorA = actor('cyrene'), actorB = actor('mem'); a.resolve(actorA);
  assert.equal(await selectingA, false); assert.equal(session.getSlot('cyrene').status, 'ready');
  assert.equal(session.activeActor, null); assert.equal(attached.size, 0); assert.equal(session.selectedId, 'mem');
  b.resolve(actorB); assert.equal(await selectingB, true); assert.deepEqual([...attached], ['mem']);
  assert.deepEqual(events, [['on', 'mem']]); session.dispose();
});

test('rapid A to B to A shares in-flight load and only newest selection resolves active', async () => {
  const a = deferred(), b = deferred(), calls = [];
  const { session, attached } = harness(id => { calls.push(id); return id === 'cyrene' ? a.promise : b.promise; });
  const a1 = session.selectCharacter('cyrene'), b1 = session.selectCharacter('mem'), a2 = session.selectCharacter('cyrene');
  a.resolve(actor('cyrene')); b.resolve(actor('mem'));
  assert.deepEqual(await Promise.all([a1, b1, a2]), [false, false, true]);
  assert.deepEqual(calls, ['cyrene', 'mem']); assert.deepEqual([...attached], ['cyrene']); session.dispose();
});

test('cached actor state is retained and inactive clocks are not advanced', async () => {
  const calls = []; const { session, attached } = harness(async id => { calls.push(id); return actor(id); });
  await session.selectCharacter('cyrene'); const adult = session.activeActor;
  adult.expression = 'shy'; adult.advance(2); adult.paused = true;
  await session.selectCharacter('mini-cyrene'); session.activeActor.advance(7);
  assert.equal(adult.elapsed, 2); assert.equal(adult.expression, 'shy'); assert.equal(adult.paused, true);
  await session.selectCharacter('cyrene');
  assert.equal(session.activeActor, adult); assert.deepEqual([...attached], ['cyrene']);
  assert.deepEqual(calls, ['cyrene', 'mini-cyrene']); assert.equal(session.getSlot('mini-cyrene').actor.elapsed, 7); session.dispose();
});

test('loading selection immediately detaches previous actor without destroying it', async () => {
  const pending = deferred(); const { session, attached } = harness(id => id === 'mem' ? pending.promise : actor(id));
  await session.selectCharacter('cyrene'); const adult = session.activeActor;
  const switchToMem = session.selectCharacter('mem');
  assert.equal(session.selectedId, 'mem'); assert.equal(session.getSlot().status, 'loading'); assert.equal(session.activeActor, null);
  assert.equal(attached.size, 0); assert.equal(adult.disposed, 0);
  pending.reject(new Error('bad small model')); assert.equal(await switchToMem, false);
  assert.equal(session.getSlot().error, 'bad small model'); assert.equal(session.getSlot('cyrene').actor, adult); session.dispose();
});

test('one actor failure is local and same-ID retry loads cleanly', async () => {
  let attempts = 0; const { session } = harness(id => {
    if (id === 'cyrene' && attempts++ === 0) throw new Error('adult unavailable');
    return actor(id);
  });
  assert.equal(await session.selectCharacter('cyrene'), false);
  assert.equal(session.getSlot().status, 'error'); assert.equal(session.getSlot().error, 'adult unavailable');
  assert.equal(await session.selectCharacter('mem'), true);
  assert.equal(await session.selectCharacter('cyrene'), true); assert.equal(attempts, 2);
  assert.equal(session.getSlot().error, null); session.dispose();
});

test('active runtime failure detaches only failed actor and other cached actor remains usable', async () => {
  const { session, attached } = harness(async id => actor(id));
  await session.selectCharacter('cyrene'); const adult = session.activeActor;
  await session.selectCharacter('mem'); const mem = session.activeActor;
  session.failActive(new Error('runtime shader failure'));
  assert.equal(attached.size, 0); assert.equal(mem.disposed, 1); assert.equal(adult.disposed, 0);
  assert.equal(session.getSlot('mem').status, 'error');
  assert.equal(await session.selectCharacter('cyrene'), true); assert.equal(session.activeActor, adult); session.dispose();
});

test('reset replaces only selected actor and resets only its camera hook', async () => {
  const { session, resets } = harness(async id => actor(id));
  await session.selectCharacter('cyrene'); const adult = session.activeActor; adult.expression = 'shy'; adult.elapsed = 4;
  await session.selectCharacter('mem'); const mem = session.activeActor; mem.expression = 'happy';
  assert.equal(await session.resetCharacter(), true);
  assert.equal(mem.disposed, 1); assert.notEqual(session.activeActor, mem); assert.equal(session.activeActor.expression, 'neutral');
  assert.deepEqual(resets, ['mem']); assert.equal(session.getSlot('cyrene').actor, adult); assert.equal(adult.elapsed, 4); assert.equal(adult.expression, 'shy'); session.dispose();
});

test('switch during reset never reselects reset actor on completion', async () => {
  const pending = deferred(); let memLoads = 0;
  const { session, attached } = harness(id => id === 'mem' && memLoads++ > 0 ? pending.promise : actor(id));
  await session.selectCharacter('mem'); const reset = session.resetCharacter();
  await session.selectCharacter('mini-cyrene'); pending.resolve(actor('mem'));
  assert.equal(await reset, false); assert.equal(session.selectedId, 'mini-cyrene'); assert.deepEqual([...attached], ['mini-cyrene']);
  assert.equal(session.getSlot('mem').status, 'ready'); session.dispose();
});

test('reset during an uncancellable old load disposes late result instead of attaching it', async () => {
  const old = deferred(), fresh = deferred(); let calls = 0;
  const { session, attached } = harness(() => ++calls === 1 ? old.promise : fresh.promise);
  const initial = session.selectCharacter('mem'); await Promise.resolve();
  const reset = session.resetCharacter(); await Promise.resolve();
  const staleActor = actor('mem'), newActor = actor('mem');
  old.resolve(staleActor); fresh.resolve(newActor);
  assert.equal(await initial, false); assert.equal(await reset, true); assert.equal(staleActor.disposed, 1);
  assert.equal(session.activeActor, newActor); assert.deepEqual([...attached], ['mem']); session.dispose();
});

test('dispose aborts pending loads, releases caches once and late parsed actor is released', async () => {
  const pending = deferred(), signals = [];
  const { session, attached } = harness((id, { signal }) => { signals.push(signal); return id === 'mem' ? pending.promise : actor(id); });
  await session.selectCharacter('cyrene'); const adult = session.activeActor;
  const selecting = session.selectCharacter('mem'); await Promise.resolve();
  session.dispose(); session.dispose();
  assert.equal(adult.disposed, 1); assert.equal(attached.size, 0); assert.equal(signals.at(-1).aborted, true);
  const late = actor('mem'); pending.resolve(late);
  assert.equal(await selecting, false); assert.equal(late.disposed, 1);
  assert.equal(await session.selectCharacter('mini-cyrene'), false); assert.equal(await session.resetCharacter(), false);
});

test('activation failure releases actor and does not prevent another selection', async () => {
  const bad = actor('cyrene');
  const session = createCharacterSession({ load: async id => id === 'cyrene' ? bad : actor(id),
    onActivate(_actor, id) { if (id === 'cyrene') throw new Error('cannot activate'); } });
  assert.equal(await session.selectCharacter('cyrene'), false); assert.equal(bad.disposed, 1);
  assert.equal(session.getSlot().status, 'error'); assert.equal(await session.selectCharacter('mem'), true); session.dispose();
});
