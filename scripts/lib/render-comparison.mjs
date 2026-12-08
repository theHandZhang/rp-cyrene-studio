import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { pngDimensions } from './render-output.mjs';

const technique = { form: 'technique', view: 'full', width: 512, height: 640 };

// Keep these ordered. Each transition targets a different cached channel.
export const reuseShots = [
  { name: 'technique-reach', options: { ...technique, posture: 'reach_out', style: 'classic', panX: .025, panY: -.02 } },
  { name: 'technique-idle', options: technique },
  { name: 'heart-bright', options: { posture: 'heart_chest', expression: 'shy,ear_up', intensity: 'subtle',
    brightEyes: 1, faceBlush: .6, earBlush: .5, gaze: 'camera', head: 'tilt_left,chin_down',
    view: 'portrait', zoom: .733, panX: .029, panY: -.038, style: 'moonlight' } },
  { name: 'closed-dark', options: { expression: 'closed_smile', darkEyes: 1, tears: 1, tearTrail: 'stream',
    zoom: 1.25, projection: 'perspective', azimuth: -17 } },
  { name: 'mini-squeeze', options: { character: 'mini-cyrene', expression: 'squeeze_eyes,mouth_grin',
    posture: 'back_hands', faceBlush: .7, sweat: 1, style: 'classic' } },
  { name: 'mem-stars', options: { character: 'mem', view: 'full', posture: 'akimbo', expression: 'happy,ear_asymmetric',
    stars: 1, faceBlush: .4, head: 'tilt_right,turn_left', style: 'warm' } },
  { name: 'pray', options: { posture: 'pray', expression: 'happy,wink,ear_twitch', view: 'portrait', style: 'classic' } },
  { name: 'idle-head', options: { head: 'turn_right,chin_down', gaze: 'left' } },
  { name: 'mini-idle', options: { character: 'mini-cyrene', view: 'full', width: 384, height: 512 } },
  { name: 'mem-idle', options: { character: 'mem', width: 512, height: 512 } },
  { name: 'wide-pan', options: { view: 'full', width: 1280, height: 320, panX: .35, panY: -.025 } },
  // A previously rendered wink must not determine the transparent draw
  // order where a closed lid meets the cheek film in a later close-up.
  { name: 'wet-wink', options: { width: 512, height: 640, expression: 'playful,wink_right,ear_down', posture: 'akimbo',
    head: 'tilt_right,chin_up', tears: 1, style: 'sunset', azimuth: 18, elevation: 5, projection: 'perspective', zoom: .75 } },
  { name: 'dry-prayer', options: { width: 512, height: 640, posture: 'pray', expression: 'happy,wink,ear_twitch', view: 'portrait' } },
  { name: 'wet-stream', options: { width: 512, height: 640, expression: 'closed_smile', tears: 1, tearTrail: 'stream', zoom: 1.65 } },
  { name: 'technique-repeat-1', options: technique },
  { name: 'technique-repeat-2', options: technique },
];

function paeth(left, up, corner) {
  const a = Math.abs(up - corner), b = Math.abs(left - corner), c = Math.abs(left + up - 2 * corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

// Chromium screenshots use non-interlaced 8-bit RGB or RGBA. Compare the raw
// samples so canvas premultiplication cannot hide RGB differences at low alpha.
function decode(bytes) {
  const { width, height } = pngDimensions(bytes);
  assert.ok(bytes[24] === 8 && [2, 6].includes(bytes[25]) && bytes[28] === 0, 'Unsupported screenshot PNG');
  const channels = bytes[25] === 2 ? 3 : 4, stride = width * channels;
  const chunks = [];
  for (let i = 8; i < bytes.length;) {
    const size = bytes.readUInt32BE(i);
    if (bytes.toString('ascii', i + 4, i + 8) === 'IDAT') chunks.push(bytes.subarray(i + 8, i + 8 + size));
    i += 12 + size;
  }
  const raw = inflateSync(Buffer.concat(chunks), { maxOutputLength: (stride + 1) * height });
  assert.equal(raw.length, (stride + 1) * height);
  const data = Buffer.alloc(stride * height);
  let input = 0, output = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[input++];
    assert.ok(filter <= 4, 'Unexpected PNG filter');
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? data[output - channels] : 0;
      const up = y ? data[output - stride] : 0;
      const corner = y && x >= channels ? data[output - stride - channels] : 0;
      const prediction = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up
        : filter === 3 ? (left + up) >> 1 : paeth(left, up, corner);
      data[output++] = raw[input++] + prediction;
    }
  }
  return { data, channels, width, height };
}

export function comparePng(coldBytes, warmBytes) {
  const a = decode(coldBytes), b = decode(warmBytes);
  const { width, height } = a;
  assert.equal(b.width, width);
  assert.equal(b.height, height);
  let differentPixels = 0, maxRgbDelta = 0, maxAlphaDelta = 0;
  for (let i = 0, j = 0; i < a.data.length; i += a.channels, j += b.channels) {
    const rgb = Math.max(Math.abs(a.data[i] - b.data[j]), Math.abs(a.data[i + 1] - b.data[j + 1]),
      Math.abs(a.data[i + 2] - b.data[j + 2]));
    const alpha = Math.abs((a.channels === 4 ? a.data[i + 3] : 255) - (b.channels === 4 ? b.data[j + 3] : 255));
    if (rgb || alpha) differentPixels++;
    maxRgbDelta = Math.max(maxRgbDelta, rgb);
    maxAlphaDelta = Math.max(maxAlphaDelta, alpha);
  }
  return { width, height, differentPixels, maxRgbDelta, maxAlphaDelta, byteIdentical: coldBytes.equals(warmBytes) };
}
