// Run from web-demo after export-effect02-study.py. Validate all input bytes
// before creating the private bundle. Never replace a previous installation.
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { CYRENE_WAIST_ASSETS } from '../src/resources/runtime-assets.js';

const { values } = parseArgs({ options: { study: { type: 'string' } } });
if (!values.study) throw new Error('Usage: node scripts/import-cyrene-waist.mjs --study test-results/EXPORT');
const web = fileURLToPath(new URL('../', import.meta.url));
const study = await realpath(values.study);
if (path.dirname(study) !== (await realpath(path.join(web, 'test-results')))) {
  throw new Error('Select a direct child of web-demo/test-results');
}
const destination = path.join(web, 'public/assets/cyrene-waist-v1');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const verified = [];
for (const [key, { url, sha256 }] of Object.entries(CYRENE_WAIST_ASSETS)) {
  const file = path.posix.basename(url);
  const source = key === 'mesh' ? 'effect02-study.glb' : file;
  const bytes = await readFile(path.join(study, source));
  if (digest(bytes) !== sha256) throw new Error(`Unexpected study SHA256: ${source}`);
  verified.push({ file, bytes, sha256 });
}
await mkdir(destination);
for (const { file, bytes, sha256 } of verified) {
  const filename = path.join(destination, file);
  await writeFile(filename, bytes, { flag: 'wx' });
  if (digest(await readFile(filename)) !== sha256) throw new Error(`Installation failed: ${file}`);
  console.log(file, sha256);
}
