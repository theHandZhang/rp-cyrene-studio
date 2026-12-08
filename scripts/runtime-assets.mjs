import { readFile, realpath, stat, mkdir, copyFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  CYRENE_TECHNIQUE_HEADPIECES_SHA256,
  CYRENE_TECHNIQUE_TEXTURES,
  CYRENE_WAIST_ASSETS,
  RUNTIME_ASSETS,
} from '../src/resources/runtime-assets.js';
import { COMPANION_RENDER_SOURCES } from '../src/resources/companion-render-source.js';
import { POSTURES_V2 } from '../src/resources/companion-posture-libraries.js';
const entryHashes = new Map(Object.values(COMPANION_RENDER_SOURCES).map((row) => [row.url, row.sha256]));

function posturesDependency(kind, doc) {
  if (!Object.hasOwn(doc, 'posturesV2MotionLibrary')) return null;
  const id = kind === 'mini' ? 'mini-cyrene' : 'mem';
  const approved = POSTURES_V2[id];
  const { file, sha256 } = doc.posturesV2MotionLibrary ?? {};
  if (doc.schemaVersion !== 1 || doc.id !== id || file !== approved.file || sha256 !== approved.sha256)
    throw new Error(`Invalid ${id} postures-v2 asset identity`);
  // The pinned library bytes bind this assetId to exactly one companion GLB.
  if (doc.modelSha256 !== COMPANION_RENDER_SOURCES[id].modelSha256)
    throw new Error(`Invalid ${id} postures-v2 model binding`);
  return approved;
}

export function assetRelativePath(base, file) {
  if (
    typeof file !== 'string' ||
    !file ||
    file.includes('\\') ||
    /[:?#%\u0000]/u.test(file) ||
    file.startsWith('/') ||
    file.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error(`Unsafe runtime asset path: ${file}`);
  return path.posix.join(path.posix.dirname(base), file);
}

// Both GLBs and all seven external textures are pinned independently. These
// dependencies are assigned by the runtime, so traversing the GLBs misses them.
function techniqueAssets(relative) {
  return [
    [relative, CYRENE_TECHNIQUE_HEADPIECES_SHA256],
    ...Object.values(CYRENE_TECHNIQUE_TEXTURES).map(({ file, sha256 }) => [
      assetRelativePath(relative, file),
      sha256,
    ]),
    ...Object.values(CYRENE_WAIST_ASSETS).map(({ url, sha256 }) => [url.slice(1), sha256]),
  ];
}

/** Inspect only runtime fields, NOT provenance/source paths. Hash before copying;
 * unknown graph formats/missing files are build failures, never silent omission. */
export async function collectRuntimeAssets(publicRoot, entries = RUNTIME_ASSETS) {
  const root = await realpath(publicRoot),
    files = new Map();
  async function include(relative, expectedHash = null) {
    assetRelativePath('root', relative);
    if (files.has(relative)) {
      if (expectedHash && files.get(relative).sha256 !== expectedHash)
        throw new Error(`Conflicting asset identity: ${relative}`);
      return files.get(relative);
    }
    const filename = await realpath(path.join(root, relative));
    if (
      !path.relative(root, filename) ||
      path.relative(root, filename).startsWith('..') ||
      path.isAbsolute(path.relative(root, filename))
    )
      throw new Error(`Asset escapes public root: ${relative}`);
    const data = await readFile(filename),
      digest = createHash('sha256').update(data).digest('hex');
    if (expectedHash && digest !== expectedHash) throw new Error(`Asset SHA256 mismatch: ${relative}`);
    const row = { file: relative, bytes: data.length, sha256: digest };
    files.set(relative, row);
    if (relative.endsWith('.glb')) {
      if (
        data.length < 20 ||
        data.readUInt32LE(0) !== 0x46546c67 ||
        data.readUInt32LE(4) !== 2 ||
        data.readUInt32LE(8) !== data.length ||
        data.readUInt32LE(16) !== 0x4e4f534a
      )
        throw new Error(`Invalid GLB: ${relative}`);
      const jsonLength = data.readUInt32LE(12);
      if (jsonLength > data.length - 20) throw new Error(`Truncated GLB: ${relative}`);
      const doc = JSON.parse(data.subarray(20, 20 + jsonLength).toString('utf8'));
      for (const item of [...(doc.images ?? []), ...(doc.buffers ?? [])])
        if (item.uri && !item.uri.startsWith('data:')) await include(assetRelativePath(relative, item.uri));
    }
    return row;
  }
  for (const [kind, url] of Object.entries(entries)) {
    if (!url.startsWith('/assets/')) throw new Error(`Invalid entrypoint: ${kind}`);
    const relative = url.slice(1);
    const dependency = (file, hash) => include(assetRelativePath(relative, file), hash);
    if (kind === 'technique') {
      for (const [file, sha256] of techniqueAssets(relative)) await include(file, sha256);
      continue;
    }
    await include(relative, entryHashes.get(url));
    const doc = JSON.parse(await readFile(path.join(root, relative), 'utf8'));
    if (kind === 'adult') {
      if (doc.schemaVersion !== 4 || !doc.animationLibrary || !Array.isArray(doc.materials))
        throw new Error('Unsupported adult runtime graph');
      await dependency(doc.model, doc.animationLibrary.baseModelSha256);
      await dependency(doc.animationLibrary.file, doc.animationLibrary.sha256);
      for (const record of doc.materials)
        for (const binding of Object.values(record.textures ?? {})) {
          const file = binding?.file ?? binding?.png ?? binding?.texture?.file ?? binding?.texture?.png;
          if (file) await dependency(file, binding.sha256 ?? binding.texture?.sha256);
        }
    } else if (kind === 'hair') await dependency(doc.directions.uri, doc.directions.sha256);
    else if (kind === 'mini' || kind === 'mem') {
      const postures = posturesDependency(kind, doc);
      await dependency(doc.model, doc.modelSha256);
      if (doc.motionLibrary) await dependency(doc.motionLibrary.file, doc.motionLibrary.sha256);
      if (kind === 'mem' && doc.akimboMotionLibrary) {
        const { file, sha256 } = doc.akimboMotionLibrary;
        if (file !== 'akimbo.json' || !/^[a-f0-9]{64}$/u.test(sha256))
          throw new Error('Invalid Mem Akimbo01 asset identity');
        await dependency(file, sha256);
      }
      if (postures) await dependency(postures.file, postures.sha256);
    } else if (!['miniRender', 'memRender'].includes(kind))
      throw new Error(`Unknown entrypoint kind: ${kind}`);
  }
  await include('icon.svg');
  return {
    schemaVersion: 1,
    privateOnly: true,
    entrypoints: { ...entries },
    files: [...files.values()].sort((a, b) => a.file.localeCompare(b.file)),
    totalBytes: [...files.values()].reduce((total, row) => total + row.bytes, 0),
  };
}

export function assertBuildOutput(publicRoot, outDir) {
  const source = path.resolve(publicRoot),
    destination = path.resolve(outDir);
  const within = (parent, child) => {
    const relative = path.relative(parent, child);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  };
  if (within(source, destination) || within(destination, source))
    throw new Error('Build output must not overlap the immutable public asset source');
}

export async function copyRuntimeAssets(publicRoot, outDir) {
  assertBuildOutput(publicRoot, outDir);
  const inventory = await collectRuntimeAssets(publicRoot);
  for (const row of inventory.files) {
    const destination = path.join(outDir, row.file);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(publicRoot, row.file), destination);
    const copied = await readFile(destination);
    if (copied.length !== row.bytes || createHash('sha256').update(copied).digest('hex') !== row.sha256)
      throw new Error(`Asset changed during build: ${row.file}`);
  }
  await writeFile(path.join(outDir, 'asset-inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
  return inventory;
}

export async function verifyInventory(root, inventory) {
  if (inventory.schemaVersion !== 1 || !Array.isArray(inventory.files) || !inventory.files.length)
    throw new Error('Unknown or empty inventory schema');
  const base = await realpath(root);
  const companions = new Map();
  for (const kind of ['mini', 'mem']) {
    const url = inventory.entrypoints?.[kind];
    if (url) companions.set(url.slice(1), kind);
  }
  const hashes = new Map(inventory.files.map((row) => [row.file, row.sha256]));
  if (Object.hasOwn(inventory.entrypoints ?? {}, 'technique')) {
    const url = inventory.entrypoints.technique;
    if (typeof url !== 'string' || !url.startsWith('/assets/'))
      throw new Error('Invalid entrypoint: technique');
    for (const [file, sha256] of techniqueAssets(url.slice(1))) {
      if (hashes.get(file) !== sha256) throw new Error(`Incomplete technique inventory: ${file}`);
    }
  }
  for (const row of inventory.files) {
    assetRelativePath('root', row.file);
    const filename = await realpath(path.join(base, row.file));
    if (path.relative(base, filename).startsWith('..') || path.isAbsolute(path.relative(base, filename)))
      throw new Error('Inventory escapes root');
    if (!(await stat(filename)).isFile()) throw new Error(`Missing asset: ${row.file}`);
    const bytes = await readFile(filename);
    if (bytes.length !== row.bytes || createHash('sha256').update(bytes).digest('hex') !== row.sha256)
      throw new Error(`Backup mismatch: ${row.file}`);
    // A truncated inventory must not silently omit a registered sidecar or its model.
    if (companions.has(row.file)) {
      const doc = JSON.parse(bytes.toString('utf8'));
      const postures = posturesDependency(companions.get(row.file), doc);
      if (
        postures &&
        (hashes.get(assetRelativePath(row.file, postures.file)) !== postures.sha256 ||
          hashes.get(assetRelativePath(row.file, doc.model)) !== doc.modelSha256)
      )
        throw new Error(`Incomplete postures-v2 inventory: ${row.file}`);
      companions.delete(row.file);
    }
  }
  if (companions.size) throw new Error('Incomplete companion manifest inventory');
  return inventory.files.length;
}
