import { randomUUID } from 'node:crypto';
import fs, { lstat, mkdir, open, rm } from 'node:fs/promises';
import path from 'node:path';
import { renderError } from '../../src/app/render-contract.js';

export function renderOutputPath(options, cwd = process.cwd()) {
  return path.resolve(cwd, options.output ?? path.join('outputs', 'characters',
    `${options.character}-${new Date().toISOString().replace(/[:.]/gu, '-')}-${randomUUID()}.png`));
}
// DSH splits off fragments before decoding the destination once. Encode from
// the filesystem spelling, never from a URL: a literal "%23" must become "%2523".
export function renderResultPaths(output, platform = process.platform) {
  const windows = platform === 'win32';
  const filePath = windows ? output.replaceAll('\\', '/') : output;
  if (!filePath.isWellFormed() || /[\u0000-\u001f\u007f]/u.test(filePath))
    throw renderError('INVALID_ARGS', 'Output path must be valid Unicode without ASCII control characters for a DSH file link.');
  const markdownPath = filePath.split('/').map((segment, i) =>
    windows && i === 0 && /^[a-z]:$/iu.test(segment) ? segment : encodeURIComponent(segment)).join('/');
  return { path: filePath, markdownPath };
}

export async function assertOutputAvailable(target) {
  try { await lstat(target); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw renderError('OUTPUT_EXISTS', `Refusing to overwrite existing output: ${target}`);
}
export function pngDimensions(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    || bytes.toString('ascii', 12, 16) !== 'IHDR') throw renderError('INVALID_PNG', 'Screenshot did not produce a PNG.');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** Publish a complete file with an atomic, no-clobber hard link on the SAME volume.
 * No rename-over-existing race; an existing file, directory or symlink always wins.
 * Cancellation is checked before publication; a completed publication is retained.
 */
export async function writeUniquePng(target, bytes, { signal } = {}) {
  pngDimensions(bytes);
  signal?.throwIfAborted();
  await assertOutputAvailable(target);
  await mkdir(path.dirname(target), { recursive: true });
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  let file, owned = false;
  try {
    signal?.throwIfAborted();
    file = await open(temp, 'wx'); owned = true;
    await file.writeFile(bytes); await file.close(); file = null;
    signal?.throwIfAborted();
    try { await fs.link(temp, target); }
    catch (error) {
      if (error.code === 'EEXIST') throw renderError('OUTPUT_EXISTS', `Refusing to overwrite existing output: ${target}`);
      if (['EPERM', 'ENOTSUP', 'EXDEV'].includes(error.code))
        throw renderError('OUTPUT_LINK_FAILED',
          `Cannot publish PNG at ${target} using a hard link (${error.code}). Choose a writable output directory on a volume that supports hard links.`,
          { systemCode: error.code });
      throw error;
    }
  } finally {
    try { await file?.close(); }
    finally { if (owned) await rm(temp, { force: true }); }
  }
}
