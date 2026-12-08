/** A posture-owned face override, separate from selectable emotional expressions.
 * The source pose is supplied by the asset bundle; transition timing is demo-authored.
 * Requested emotions continue underneath and are restored only after posture exit.
 */
export class PostureFaceController {
  constructor({ poseId = 'pray_closed', fadeIn = .20, fadeOut = .20 } = {}) {
    if (poseId !== 'pray_closed') throw new RangeError('Only the verified prayer face is supported.');
    for (const value of [fadeIn, fadeOut]) if (!Number.isFinite(value) || value <= 0) throw new RangeError('Face override transitions require positive finite durations.');
    this.poseId = poseId;
    this.fadeIn = fadeIn;
    this.fadeOut = fadeOut;
    this.weight = 0;
    this.active = false;
    this.transition = null;
  }

  static ownsFace(bodyState) {
    // Legacy callers only supplied stage; new multi-posture states identify its owner.
    const active = bodyState?.activePosture;
    return bodyState?.posture === 'pray' || (active === undefined
      ? ['enter', 'hold', 'exit'].includes(bodyState?.bodyStage)
      : active === 'pray' && bodyState?.bodyStage !== 'idle');
  }

  update(dt, bodyState) {
    const active = PostureFaceController.ownsFace(bodyState);
    if (active !== this.active) {
      this.active = active;
      this.transition = { from: this.weight, to: active ? 1 : 0, time: 0, duration: active ? this.fadeIn : this.fadeOut };
    }
    if (Number.isFinite(dt) && dt > 0 && this.transition) {
      const t = this.transition;
      t.time += dt;
      if (t.time >= t.duration) { this.weight = t.to; this.transition = null; }
      else {
        const x = t.time / t.duration;
        this.weight = t.from + (t.to - t.from) * x * x * (3 - 2 * x);
      }
    }
    return this.weight;
  }

  isLocked(bodyState) { return PostureFaceController.ownsFace(bodyState) || this.weight > 0; }

  compose(base, bodyState) {
    const weight = this.weight;
    const poseWeights = Object.fromEntries(Object.entries(base.poseWeights ?? {}).map(([id, w]) => [id, w * (1 - weight)]));
    poseWeights[this.poseId] = weight;
    const locked = this.isLocked(bodyState);
    return {
      ...base, poseWeights,
      requestedExpression: base.expression,
      effectiveExpression: locked ? this.poseId : base.expression,
      postureFaceLocked: locked,
      prayerFaceWeight: weight,
      prayerFaceTransitioning: this.transition !== null,
      canWink: !locked,
      winkWeight: (base.winkWeight ?? 0) * (1 - weight),
      gesture: weight === 1 ? null : base.gesture,
      blinkWeight: (base.blinkWeight ?? 0) * (1 - weight),
      blushWeight: poseWeights.shy ?? 0,
    };
  }
}
