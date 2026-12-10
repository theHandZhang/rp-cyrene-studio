/** Paint the CSS layers below #character-render in render.html at output resolution.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 */
export function drawStageBackdrop(ctx, width, height) {
  const x = width / 2;
  const y = height * 0.42;
  const vmin = Math.min(width, height) / 100;

  // The default CSS ellipse passes through the farthest corner (bottom right).
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(x, height - y);
  const stage = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2);
  // CSS interpolates premultiplied colors. Blend each stop over #171522 first
  // so Canvas's unpremultiplied interpolation gives the same opaque result.
  const base = [0x17, 0x15, 0x22];
  const overBase = (rgb, alpha) =>
    `rgb(${rgb.map((channel, i) => channel * alpha + base[i] * (1 - alpha)).join(', ')})`;
  stage.addColorStop(0, overBase([92, 66, 106], 0.34));
  stage.addColorStop(0.46, overBase([40, 37, 58], 0.52));
  stage.addColorStop(0.86, '#151722');
  ctx.fillStyle = stage;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();

  // Approximate the inset and outer box shadows with their radial falloff.
  // Sample a Gaussian edge every standard deviation (half the CSS blur)
  // to avoid two full-resolution blur passes.
  ctx.save();
  const radius = 31 * vmin;
  const border = Math.max(1, Math.floor(0.13 * vmin));
  const spread = 2.6 * vmin;
  const innerBlur = 10 * vmin;
  const outerBlur = 12 * vmin;
  const extent = radius + border + spread + outerBlur * 1.5;
  const halo = ctx.createRadialGradient(x, y, 0, x, y, extent);
  const inner = (offset, weight) =>
    halo.addColorStop((radius - innerBlur * offset) / extent, `rgba(142, 131, 180, ${0.05 * weight})`);
  const outer = (offset, weight) =>
    halo.addColorStop((radius + border + offset) / extent, `rgba(175, 130, 178, ${0.04 * weight})`);
  inner(1.5, 0);
  inner(1, 0.023);
  inner(0.5, 0.159);
  inner(0, 0.5);
  outer(0, 0.67);
  outer(spread, 0.5);
  outer(spread + outerBlur * 0.5, 0.159);
  outer(spread + outerBlur, 0.023);
  outer(spread + outerBlur * 1.5, 0);
  ctx.fillStyle = halo;
  ctx.fillRect(x - extent, y - extent, extent * 2, extent * 2);

  // The solid border sits outside the 62vmin content box. The pseudo-element
  // is positioned from its padding edge and draws the dashed border inside.
  ctx.lineWidth = border;
  ctx.strokeStyle = 'rgba(230, 194, 232, 0.06)';
  ctx.beginPath();
  ctx.arc(x, y, radius + border / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(223, 194, 223, 0.05)';
  ctx.setLineDash([3 * border, 3 * border]);
  ctx.beginPath();
  ctx.arc(x, y, radius + 3.9 * vmin - border / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
