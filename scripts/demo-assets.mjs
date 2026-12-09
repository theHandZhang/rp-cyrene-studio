import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assetRelativePath, collectRuntimeAssets } from './runtime-assets.mjs';
import { verifiedMotions, verifiedPosturesV2, hasVerifiedMemAkimbo } from '../src/animation/companion-postures.js';
import { RUNTIME_ASSETS } from '../src/resources/runtime-assets.js';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const localPath = value => typeof value === 'string' && (path.win32.isAbsolute(value) || /^file:/iu.test(value));

// Drop offline provenance, never modify the source files or disable runtime hash checks.
export function demoJson(doc) {
  return Buffer.from(JSON.stringify(doc, (key, value) => {
    if (key === 'motionSource' || key === 'provenance' || localPath(value)) return undefined;
    return value;
  }));
}

function prepareMotions(manifestPath, manifest, files, motionHashes) {
  if (!verifiedMotions(manifest) || !verifiedPosturesV2(manifest)
    || (manifest.id === 'mem' && !hasVerifiedMemAkimbo(manifest)))
    throw new Error('Unapproved demo motion library: ' + manifestPath);

  for (const entry of [manifest.motionLibrary, manifest.posturesV2MotionLibrary, manifest.akimboMotionLibrary]) {
    if (!entry) continue;
    const file = assetRelativePath(manifestPath, entry.file);
    const source = files.get(file);
    if (!source || digest(source) !== entry.sha256) throw new Error('Invalid motion source: ' + file);
    const bytes = demoJson(JSON.parse(source));
    files.set(file, bytes);
    const hash = digest(bytes);
    motionHashes[entry.sha256] = hash;
    entry.sha256 = hash;
  }
}

export async function prepareDemoAssets(publicRoot) {
  const inventory = await collectRuntimeAssets(publicRoot);
  const files = new Map(), motionHashes = {};
  for (const row of inventory.files) {
    const bytes = await readFile(path.join(publicRoot, row.file));
    if (digest(bytes) !== row.sha256) throw new Error('Asset changed during build: ' + row.file);
    files.set(row.file, bytes);
  }
  for (const url of [RUNTIME_ASSETS.adult, RUNTIME_ASSETS.mini, RUNTIME_ASSETS.mem]) {
    const file = url.slice(1);
    const manifest = JSON.parse(files.get(file));
    if (url !== RUNTIME_ASSETS.adult) prepareMotions(file, manifest, files, motionHashes);
    files.set(file, demoJson(manifest));
  }
  // Pinned render metadata and GLBs must remain byte-identical. Fail closed if
  // a future export introduces a local path outside of the sanitized records.
  for (const [name, bytes] of files) {
    if (!/\.(?:json|glb)$/u.test(name)) continue;
    const json = name.endsWith('.glb') ? bytes.subarray(20, 20 + bytes.readUInt32LE(12)) : bytes;
    if (/"(?:[A-Za-z]:[\\/]|\\\\|file:|\/)/iu.test(json.toString('utf8')))
      throw new Error('Local path in demo asset: ' + name);
  }
  return { files, motionHashes };
}
