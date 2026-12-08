/** Blend a small set of overlay weights in animation time. A retarget starts
 * from the displayed mixture, not from the previous destination or bind pose. */
export function createHeldPoseBlend(rest, duration) {
  const keys = Object.keys(rest);
  const initial = Object.freeze({ ...rest });
  let value = initial,
    target = initial,
    from = null,
    elapsed = 0;
  return {
    get value() {
      return value;
    },
    get transitioning() {
      return from !== null;
    },
    set(next) {
      if (keys.every((key) => next[key] === target[key])) return;
      target = Object.freeze({ ...next });
      from = keys.some((key) => value[key] !== target[key]) ? value : null;
      elapsed = 0;
    },
    reset() {
      value = target = initial;
      from = null;
      elapsed = 0;
    },
    update(dt) {
      if (!from || !Number.isFinite(dt) || dt <= 0) return;
      elapsed = Math.min(duration, elapsed + dt);
      if (elapsed === duration) {
        value = target;
        from = null;
        return;
      }
      const t = elapsed / duration,
        w = t * t * (3 - 2 * t);
      value = Object.freeze(
        Object.fromEntries(keys.map((key) => [key, from[key] + (target[key] - from[key]) * w])),
      );
    },
  };
}
