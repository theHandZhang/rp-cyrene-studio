// @ts-check
/** One deadline covers fetch AND response-body decoding. Always release timers/listeners.
 * Tasks must check the supplied signal before committing mutable state; a mocked
 * or third-party transport may ignore abort and resolve after the race is over.
 * @template T
 * @param {(signal: AbortSignal) => T | Promise<T>} task
 * @param {{signal?: AbortSignal, timeoutMs?: number}} options
 * @returns {Promise<T>}
 */
export async function withResourceTimeout(task, { signal, timeoutMs = 5000 } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('Invalid resource timeout');
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason ?? new DOMException('Load cancelled', 'AbortError'));
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(
    () => controller.abort(new DOMException('Optional resource timed out', 'TimeoutError')),
    timeoutMs,
  );
  let rejectAbort = () => {};
  /** @type {Promise<never>} */
  const aborted = new Promise((_, reject) => {
    rejectAbort = () => reject(controller.signal.reason);
  });
  controller.signal.addEventListener('abort', rejectAbort, { once: true });
  try {
    controller.signal.throwIfAborted();
    return await Promise.race([Promise.resolve().then(() => task(controller.signal)), aborted]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    controller.signal.removeEventListener('abort', rejectAbort);
  }
}
