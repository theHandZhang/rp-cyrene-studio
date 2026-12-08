import { readFile } from 'node:fs/promises';

const renderPagePath = new URL('../../render.html', import.meta.url);
let backdropMarkupPromise = null;

async function backdropMarkup() {
  backdropMarkupPromise ??= readFile(renderPagePath, 'utf8')
    .then(html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, ''));
  return backdropMarkupPromise;
}

// Capture the exact static Web Demo stage backdrop from render.html for a given
// viewport so opaque PNG silhouette checks compare against the real background.
export function createStageBackdropCache(page) {
  const cache = new Map();
  return async (width, height) => {
    const key = `${width}x${height}`;
    if (cache.has(key)) return cache.get(key);
    const current = page.viewportSize();
    if (!current || current.width !== width || current.height !== height)
      await page.setViewportSize({ width, height });
    await page.setContent(await backdropMarkup(), { waitUntil: 'domcontentloaded' });
    const bytes = await page.screenshot({ type: 'png' });
    const base64 = bytes.toString('base64');
    cache.set(key, base64);
    return base64;
  };
}

// Runs in the verification browser. Accepts either a transparent PNG base64
// string (alpha > 8) or { base64, backdropBase64 } to isolate the character
// silhouette against the opaque Web Demo stage backdrop.
export async function measureSilhouette(input) {
  const base64 = typeof input === 'string' ? input : input.base64;
  const backdropBase64 = typeof input === 'string' ? null : input.backdropBase64 ?? null;
  async function loadPixels(srcBase64) {
    const img = new Image();
    img.src = 'data:image/png;base64,' + srcBase64;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return { width: img.width, height: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data };
  }
  const { width, height, data } = await loadPixels(base64);
  const backdrop = backdropBase64 ? await loadPixels(backdropBase64) : null;
  if (backdrop && (backdrop.width !== width || backdrop.height !== height))
    throw new Error(`Backdrop dimensions ${backdrop.width}x${backdrop.height} differ from ${width}x${height}.`);
  let xMin = width, xMax = -1, yMin = height, yMax = -1, visiblePixels = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const hit = backdrop
        ? Math.max(Math.abs(data[i] - backdrop.data[i]), Math.abs(data[i + 1] - backdrop.data[i + 1]),
          Math.abs(data[i + 2] - backdrop.data[i + 2])) > 3
        : data[i + 3] > 8;
      if (!hit) continue;
      xMin = Math.min(xMin, x);
      xMax = Math.max(xMax, x);
      yMin = Math.min(yMin, y);
      yMax = y;
      visiblePixels++;
    }
  }
  return {
    width, height, visiblePixels,
    margins: { left: xMin, right: width - 1 - xMax, top: yMin, bottom: height - 1 - yMax },
  };
}

// Verify the decoded PNG independently of the renderer's WebGL diagnostic.
// A bust/portrait may frame out the lower body. Full views must clear all edges.
export function checkFraming({ width, height, visiblePixels, margins }, view) {
  const minMargin = Math.max(2, Math.ceil(Math.min(width, height) * .006));
  const requiredEdges = ['top', 'left', 'right'];
  if (view === 'full') requiredEdges.push('bottom');
  const croppedEdges = requiredEdges.filter(edge => margins[edge] < minMargin);
  const substantial = visiblePixels >= width * height * .025;
  return { passed: substantial && croppedEdges.length === 0, minMargin, requiredEdges, croppedEdges, substantial };
}

// Draw each complete source frame using contain-fit. The original saved PNGs
// remain available next to this review copy at their native resolution.
export async function drawContactSheet(rows) {
  const columns = 6, cardWidth = 460, imageHeight = 368, cardHeight = 502;
  const gap = 14, padding = 28, headerHeight = 80;
  const canvas = document.createElement('canvas');
  canvas.width = padding * 2 + columns * cardWidth + (columns - 1) * gap;
  canvas.height = headerHeight + padding + Math.ceil(rows.length / columns) * (cardHeight + gap) - gap;
  const g = canvas.getContext('2d');
  const font = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
  g.fillStyle = '#242c38';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#fcfaf8';
  g.font = 'bold 34px ' + font;
  g.fillText('剧情切片实拍', padding, 53);
  g.font = '20px ' + font;
  g.fillStyle = '#d2d9e2';
  g.fillText('M11  /  RP 导演评测 v3  /  昔涟、小昔涟与迷迷  /  ' + rows.length + ' 格', padding + 245, 51);
  for (const [i, row] of rows.entries()) {
    const x = padding + i % columns * (cardWidth + gap);
    const y = headerHeight + Math.floor(i / columns) * (cardHeight + gap);
    const img = new Image();
    img.src = 'data:image/png;base64,' + row.base64;
    await img.decode();
    g.fillStyle = '#151722';
    g.fillRect(x, y, cardWidth, imageHeight);
    const scale = Math.min(cardWidth / img.width, imageHeight / img.height);
    const w = img.width * scale, h = img.height * scale;
    g.drawImage(img, x + (cardWidth - w) / 2, y + (imageHeight - h) / 2, w, h);
    const textTop = y + imageHeight;
    g.fillStyle = '#fbfaf8';
    g.fillRect(x, textTop, cardWidth, cardHeight - imageHeight);
    g.font = 'bold 26px ' + font;
    g.fillStyle = '#243044';
    g.fillText(row.title, x + 14, textTop + 36);
    g.font = '18px ' + font;
    g.fillStyle = '#4b5566';
    // These captions are Chinese prose. Wrap by measured glyph width rather
    // than slicing UTF-8 bytes or clipping the last words at a card boundary.
    let line = '', yText = textTop + 65;
    for (const ch of row.scene) {
      if (line && g.measureText(line + ch).width > cardWidth - 28) {
        g.fillText(line, x + 14, yText);
        line = '';
        yText += 24;
      }
      line += ch;
    }
    g.fillText(line, x + 14, yText);
    g.font = '16px monospace';
    g.fillStyle = '#635777';
    g.fillText(row.cue, x + 14, textTop + 121, cardWidth - 28);
  }
  return canvas.toDataURL('image/png').split(',')[1];
}
