import { PNG_EDGE_RANGE, RENDER_DEFAULTS, normalizeRenderOptions, renderError } from '../../src/app/render-contract.js';
import { EYE_EFFECT_DEFAULTS } from '../../src/animation/eye-effect-layer.js';
import { GAZE_MODES } from '../../src/animation/attention-controller.js';

const FLAGS = Object.freeze({
  character: 'character', form: 'form', expression: 'expression', intensity: 'intensity', posture: 'posture',
  'face-blush': 'faceBlush', 'ear-blush': 'earBlush', gaze: 'gaze', head: 'head', style: 'style', view: 'view',
  tears: 'tears', 'tear-trail': 'tearTrail', stars: 'stars', hearts: 'hearts', 'dark-eyes': 'darkEyes', 'bright-eyes': 'brightEyes', sweat: 'sweat',
  projection: 'projection', zoom: 'zoom', azimuth: 'azimuth', elevation: 'elevation', 'pan-x': 'panX', 'pan-y': 'panY',
  width: 'width', height: 'height', output: 'output',
  'timeout-ms': 'timeoutMs', browser: 'browser',
});
const NUMBERS = new Set(['faceBlush', 'earBlush', 'zoom', 'azimuth', 'elevation', 'panX', 'panY', 'width', 'height', 'timeoutMs']);
export const RENDER_HELP = `Usage:
  node scripts/render-character.mjs list [--character ID] [--browser PATH] [--timeout-ms N]
  node scripts/render-character.mjs render [options]

Character:
  --character cyrene|mini-cyrene|mem       default: cyrene
  --form normal|technique                 default: normal; cyrene only, omit for companions
  --expression IDS                       default: neutral; e.g. shy,wink_left,ear_up (list --character ID)
  --intensity normal|subtle               default: normal; softens the base face, mouth and brows
  --posture ID                           default: idle (see list --character ID for holds and samples)
                                         e.g. reach_out for Cyrene's palm-up invitation
                                         Cyrene's cheek_rest and shush allow --gaze and require --head off
  --face-blush 0..1                       default: 0; all three characters
  --ear-blush 0..1                        default: 0; cyrene only
  --tears auto|0|1                        0 off, 1 on; auto (default) follows hold_tears or companion teary
  --tear-trail off|drop|stream            default: off; fixed cheek tear sample, cyrene only
  --stars auto|0..1 --hearts auto|0..1    companion native eye effects; choose one
  --dark-eyes auto|0|1                    0 off, 1 on; auto (default) is off
  --bright-eyes auto|0|1                  cyrene only, auto is off; mutually exclusive with --dark-eyes 1
  --sweat auto|0..1                       companions only; auto follows Mem's shy face, any positive value is fully on
  --gaze ${GAZE_MODES.join('|')}     default: off
  --head off|IDS                         default: off; tilt_left|tilt_right, chin_down|chin_up,
                                         turn_left|turn_right (comma-separated, at most one per axis)
  --style frontlit|warm|daylight|sunset|moonlight|stage|classic
                                         default: frontlit
Camera and image:
  --view closeup|portrait|full            default: ${RENDER_DEFAULTS.view}
  --projection orthographic|perspective   default: orthographic
  --zoom 0.5..4                          default: 1
  --azimuth -180..180 --elevation -35..35  degrees; default: 0
  --pan-x -0.35..0.35 --pan-y -0.35..0.35  fraction of viewport width/height; +x aims right, +y up; default: 0
  --width ${PNG_EDGE_RANGE.join('..')} --height ${PNG_EDGE_RANGE.join('..')}     integer PNG pixels; default: ${RENDER_DEFAULTS.width} x ${RENDER_DEFAULTS.height}
                                         recommended 3:4 final: --width 3072 --height 4096
  --output PATH.png                      default: <cwd>/outputs/characters/<unique>.png
Runtime:
  --timeout-ms 1..600000                  default: 120000, plus resource cleanup
  --browser PATH                         local Chromium; otherwise RP_ASSETS_BROWSER/config/autodetect
  --help, -h                             show this help

All normal output is one JSON object on stdout; diagnostics/errors use stderr.
For argument errors, read error.details.allowedValues and error.details.suggestion.
Replace the indicated option in the original command; "omit --flag" removes the flag and its value.
For render results use path for file operations, and markdownPath verbatim in ![alt](<...>) for DSH.
No existing output is overwritten. No server needs to be running on 4175.
Closed or eye-occupying base faces require normal intensity. For cyrene, wink and
 ear_twitch in --expression use fixed representative frames, not live playback.
Body action samples use fixed frames from list --character. Scenes, videos,
 arbitrary sample times, URLs and scripts are not supported.
`;

export function cliErrorPacket(error) {
  const reason = error.cause ?? error;
  return { error: { code: reason.code ?? 'RENDER_FAILED', message: error.message ?? String(error),
    ...(reason.details && { details: reason.details }) } };
}

function omitArgument(option) {
  return { option, removeOptions: [option], suggestion: 'omit ' + option };
}

export function parseRenderCli(argv) {
  if (!Array.isArray(argv) || argv.some(arg => typeof arg !== 'string')) throw renderError('INVALID_ARGS', 'Arguments must be strings.');
  if (!argv.length || (argv.length === 1 && ['--help', '-h'].includes(argv[0]))) return { command: 'help', options: {} };
  const [command, ...args] = argv;
  if (!['list', 'render'].includes(command)) throw renderError('INVALID_ARGS', 'Expected list or render; use --help.');
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { command: 'help', options: {} };
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const match = /^--([a-z-]+)(?:=(.*))?$/u.exec(args[i]);
    const option = match ? '--' + match[1] : args[i];
    const key = match && Object.hasOwn(FLAGS, match[1]) ? FLAGS[match[1]] : null;
    if (!key || (command === 'list' && !['character', 'browser', 'timeoutMs'].includes(key)))
      throw renderError('INVALID_ARGS', `Unknown or inapplicable option: ${args[i]}`, omitArgument(option));
    if (Object.hasOwn(options, key)) throw renderError('INVALID_ARGS', `Duplicate option: --${match[1]}`);
    const value = match[2] ?? args[++i];
    if (value === undefined || !value.trim() || value.startsWith('--'))
      throw renderError('INVALID_ARGS', `Missing value for ${option}`, omitArgument(option));
    const numeric = NUMBERS.has(key) || (Object.hasOwn(EYE_EFFECT_DEFAULTS, key) && value !== 'auto');
    const number = numeric ? Number(value) : NaN;
    options[key] = Number.isNaN(number) ? value : number;
  }
  // Check the CLI's discrete values before the Node API normalizes positive weights to 1.
  // Let the shared contract reject any explicit companion request with an omission repair.
  if ((options.character ?? RENDER_DEFAULTS.character) === 'cyrene'
    && Object.hasOwn(options, 'brightEyes') && !['auto', 0, 1].includes(options.brightEyes))
    throw renderError('INVALID_ARGS', '--bright-eyes must be auto, 0 or 1.',
      { option: '--bright-eyes', allowedValues: ['auto', 0, 1], suggestion: '--bright-eyes auto' });
  const normalized = normalizeRenderOptions(options);
  for (const id of ['tears', 'darkEyes']) {
    if (Object.hasOwn(options, id)) options[id] = normalized[id];
  }
  return { command, options };
}
