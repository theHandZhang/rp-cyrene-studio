// @ts-check
/** Renderer-free actor lifetime/cache. Only the selected ready actor can be active.
 * A late load may fill its cache, but can never move the user's selection.
 */
export const CHARACTER_SESSION_IDS = Object.freeze(['cyrene', 'mini-cyrene', 'mem']);
export const CHARACTER_SESSION_LABELS = Object.freeze({ cyrene: '昔涟', 'mini-cyrene': '小昔涟', mem: '迷迷' });

/**
 * @template Actor
 * @typedef {{id: string, status: 'off'|'loading'|'ready'|'error', error: string|null,
 *   actor: Actor|null, revision: number, pending: Promise<boolean>|null, abort: AbortController|null}} ActorSlot
 */
/** @param {unknown} error */
const messageOf = error => String(error && typeof error === 'object' && 'message' in error ? error.message ?? error : error);

/**
 * @template {{dispose(): void}} Actor
 * @param {{load: (id: string, options: {signal: AbortSignal}) => Actor|Promise<Actor>,
 *   onActivate?: (actor: Actor, id: string) => void, onDeactivate?: (actor: Actor, id: string) => void,
 *   onChange?: () => void, onReset?: (id: string) => void}} options
 */
export function createCharacterSession({ load, onActivate = () => {}, onDeactivate = () => {}, onChange = () => {}, onReset = () => {} }) {
  if (typeof load !== 'function') throw new TypeError('An actor loader is required.');
  /** @type {Map<string, ActorSlot<Actor>>} */
  const slots = new Map(CHARACTER_SESSION_IDS.map(id => [id, { id, status: 'off', error: null, actor: null, revision: 0, pending: null, abort: null }]));
  /** @type {string|null} */
  let selectedId = null;
  /** @type {ActorSlot<Actor>|null} */
  let mounted = null;
  let selectionRevision = 0, disposed = false;
  const notify = () => { if (!disposed) onChange(); };
  function getSlot(id = selectedId) { return id === null ? null : slots.get(id) ?? null; }
  function detach() {
    if (!mounted) return;
    const { actor, id } = mounted; mounted = null;
    if (actor) onDeactivate(actor, id);
  }
  /** @param {ActorSlot<Actor>} slot */
  function mount(slot) {
    if (disposed || selectedId !== slot.id || slot.status !== 'ready' || !slot.actor || mounted === slot) return;
    detach();
    onActivate(slot.actor, slot.id);
    mounted = slot;
  }
  /** @param {ActorSlot<Actor>} slot */
  function release(slot) {
    if (mounted === slot) detach();
    slot.actor?.dispose(); slot.actor = null;
  }
  /** @param {ActorSlot<Actor>} slot */
  function invalidate(slot) {
    slot.revision++; slot.abort?.abort(); slot.abort = null; slot.pending = null;
    release(slot); slot.status = 'off'; slot.error = null;
  }
  /** @param {ActorSlot<Actor>} slot */
  function start(slot) {
    const revision = ++slot.revision;
    const abort = new AbortController(); slot.abort = abort;
    slot.status = 'loading'; slot.error = null;
    const current = () => !disposed && slot.revision === revision;
    // Defer invocation so synchronous loader failures follow the same local error path.
    const pending = Promise.resolve().then(() => load(slot.id, { signal: abort.signal })).then(actor => {
      if (!current()) { actor?.dispose(); return false; }
      if (!actor || typeof actor.dispose !== 'function') throw new Error('Actor loader returned an invalid resource owner.');
      slot.actor = actor; slot.status = 'ready';
      mount(slot); notify(); return true;
    }).catch(error => {
      if (!current()) return false;
      release(slot); slot.status = 'error'; slot.error = messageOf(error);
      notify(); return false;
    }).finally(() => {
      if (current()) { slot.pending = null; slot.abort = null; }
    });
    slot.pending = pending;
    notify();
    return pending;
  }
  /** @param {string} id */
  async function selectCharacter(id) {
    const slot = slots.get(id);
    if (disposed || !slot) return false;
    const selection = ++selectionRevision;
    if (selectedId !== id) { detach(); selectedId = id; }
    if (slot.status === 'ready') {
      try { mount(slot); notify(); return true; }
      catch (error) { release(slot); slot.status = 'error'; slot.error = messageOf(error); notify(); return false; }
    }
    const pending = slot.status === 'loading' ? slot.pending : start(slot);
    notify();
    const accepted = await pending;
    return accepted === true && !disposed && selection === selectionRevision && selectedId === id && slots.get(id)?.status === 'ready';
  }
  return {
    selectCharacter,
    get selectedId() { return selectedId; },
    get activeActor() { return !disposed && mounted && mounted.id === selectedId ? mounted.actor : null; },
    get disposed() { return disposed; },
    getSlot,
    entries() { return [...slots.entries()]; },
    resetCharacter() {
      const slot = getSlot();
      if (disposed || !slot) return Promise.resolve(false);
      invalidate(slot); onReset(slot.id);
      return selectCharacter(slot.id);
    },
    /** @param {unknown} error */
    failActive(error) {
      const slot = getSlot();
      if (disposed || !slot) return;
      invalidate(slot); slot.status = 'error'; slot.error = messageOf(error); notify();
    },
    dispose() {
      if (disposed) return;
      disposed = true; selectionRevision++;
      for (const slot of slots.values()) invalidate(slot);
      selectedId = null;
    },
  };
}
