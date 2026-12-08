// @ts-check
/** Keep render phase remainder separate from animation elapsed time. Otherwise
 * 75/90/144Hz RAF gets quantized to 37.5/45/48fps, or retained time is animated twice.
 */
export function createFrameClock() {
  /** @type {number | null} */
  let last = null;
  /** @type {number | null} */
  let previousBudget = null;
  let phase = 0,
    elapsed = 0;
  return {
    reset() {
      last = null;
      phase = elapsed = 0;
      previousBudget = null;
    },
    /** @param {number} now @param {number} budget @returns {number | null} */
    sample(now, budget) {
      if (!Number.isFinite(now) || !Number.isFinite(budget) || budget <= 0) return null;
      if (last === null || now < last) {
        last = now;
        phase = elapsed = 0;
        previousBudget = budget;
        return null;
      }
      const delta = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (previousBudget !== budget) {
        phase = 0;
        previousBudget = budget;
      }
      phase += delta;
      elapsed += delta;
      const interval = 1 / budget;
      if (phase + 1e-9 < interval) return null;
      phase = Math.max(0, phase - Math.floor((phase + 1e-9) / interval) * interval);
      const step = Math.min(elapsed, 0.1);
      elapsed = 0;
      return step;
    },
  };
}
