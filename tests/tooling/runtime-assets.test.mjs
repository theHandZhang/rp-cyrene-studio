import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import {
  CYRENE_TECHNIQUE_HEADPIECES_SHA256, CYRENE_TECHNIQUE_TEXTURES, CYRENE_WAIST_ASSETS, RUNTIME_ASSETS,
} from '../../src/resources/runtime-assets.js';
import { POSTURES_V2 } from '../../src/resources/companion-posture-libraries.js';
import { assetRelativePath, assertBuildOutput, collectRuntimeAssets, verifyInventory } from '../../scripts/runtime-assets.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function glb(doc = {}) {
  let json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, ...doc }));
  json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, ' ')]);
  const header = Buffer.alloc(20); header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4); header.writeUInt32LE(20 + json.length, 8); header.writeUInt32LE(json.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, json]);
}
async function fixture(relativeManifest = 'assets/current/manifest.json') {
  const project = await mkdtemp(path.join(os.tmpdir(), 'rp-runtime-graph-'));
  const root = path.join(project, 'public'), folder = path.dirname(path.join(root, relativeManifest));
  await mkdir(folder, { recursive: true });
  const bytes = glb(), image = Buffer.from('synthetic texture');
  await writeFile(path.join(root, 'icon.svg'), '<svg/>'); await writeFile(path.join(folder, 'model.glb'), bytes);
  await writeFile(path.join(folder, 'library.glb'), bytes); await writeFile(path.join(folder, 'color.png'), image);
  const doc = { schemaVersion: 4, model: 'model.glb', animationLibrary: { file: 'library.glb', sha256: hash(bytes), baseModelSha256: hash(bytes) },
    materials: [{ textures: { _MainTex: { file: 'color.png', sha256: hash(image) } } }], provenance: { file: 'DO-NOT-COPY.blend' } };
  await writeFile(path.join(root, relativeManifest), JSON.stringify(doc));
  await writeFile(path.join(root, 'historical-experiment.glb'), Buffer.alloc(200));
  return { project, root, folder, doc, entries: { adult: `/${relativeManifest}` }, dispose: () => rm(project, { recursive: true, force: true }) };
}

test('the Windows launcher reaches npm run dev without any historical assets', { skip: process.platform !== 'win32' }, async () => {
  const f = await fixture(RUNTIME_ASSETS.adult.slice(1));
  try {
    // Exercise the actual .cmd and its preflight against the clean fixture;
    // substitute only npm so CI neither installs packages nor starts a server.
    await copyFile(new URL('../../Start-Demo.cmd', import.meta.url), path.join(f.project, 'Start-Demo.cmd'));
    await mkdir(path.join(f.project, 'scripts'));
    const cli = new URL('../../scripts/assets.mjs', import.meta.url).href;
    await writeFile(path.join(f.project, 'scripts/assets.mjs'), `import ${JSON.stringify(cli)};\n`);
    await mkdir(path.join(f.project, 'node_modules/vite/bin'), { recursive: true });
    await writeFile(path.join(f.project, 'node_modules/vite/bin/vite.js'), '');
    await writeFile(path.join(f.project, 'npm.cmd'), '@echo off\r\nif not "%*"=="run dev" exit /b 2\r\necho DEV_COMMAND_REACHED\r\n');
    const result = spawnSync('cmd.exe', ['/d', '/c', 'Start-Demo.cmd'], { cwd: f.project, input: '\r\n', encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 0, result.stderr || result.stdout); assert.match(result.stdout, /DEV_COMMAND_REACHED/u);
  } finally { await f.dispose(); }
});
test('startup preflight accepts the current default bundle alone and rejects a missing current model', async () => {
  const f = await fixture(RUNTIME_ASSETS.adult.slice(1));
  const cli = fileURLToPath(new URL('../../scripts/assets.mjs', import.meta.url));
  const check = () => spawnSync(process.execPath, [cli, 'check-startup', '--root', f.root], { encoding: 'utf8', timeout: 10000 });
  try {
    const ready = check(); assert.equal(ready.status, 0, ready.stderr);
    await rm(path.join(f.folder, 'model.glb'));
    const missing = check(); assert.equal(missing.status, 1, missing.stderr); assert.match(missing.stderr, /model\.glb/u);
  } finally { await f.dispose(); }
});
test('build output cannot overlap immutable source or its ancestors', () => {
  const source = path.resolve('public');
  for (const destination of [source, path.join(source, 'dist'), path.dirname(source)]) assert.throws(() => assertBuildOutput(source, destination), /overlap/);
  assert.doesNotThrow(() => assertBuildOutput(source, path.resolve('dist')));
});

test('runtime graph follows explicit dependencies, deduplicates and excludes history/provenance', async () => {
  const f = await fixture();
  try {
    assert.deepEqual(Object.keys(RUNTIME_ASSETS).sort(), ['adult', 'hair', 'mem', 'memRender', 'mini', 'miniRender', 'technique']);
    await assert.rejects(collectRuntimeAssets(f.root, { environment: f.entries.adult }), /Unknown entrypoint kind: environment/);
    const inventory = await collectRuntimeAssets(f.root, f.entries);
    assert.equal(inventory.files.length, 5); assert.equal(inventory.privateOnly, true);
    assert.ok(inventory.files.every(r => !r.file.includes('historical') && !r.file.includes('DO-NOT')));
    assert.equal(await verifyInventory(f.root, inventory), 5);
    await writeFile(path.join(f.folder, 'color.png'), 'broken');
    await assert.rejects(verifyInventory(f.root, inventory), /mismatch/);
    await assert.rejects(collectRuntimeAssets(f.root, f.entries), /SHA256/);
  } finally { await f.dispose(); }
});
test('the runtime graph includes Mem Akimbo only through a valid optional asset identity', async () => {
  const relativeManifest = 'assets/companions-v1/mem/manifest.json';
  const f = await fixture(relativeManifest);
  const entries = { mem: `/${relativeManifest}` };
  const akimbo = Buffer.from('{"clips":[]}'), filename = path.join(f.folder, 'akimbo.json');
  const identity = { file: 'akimbo.json', sha256: hash(akimbo) };
  const collect = () => collectRuntimeAssets(f.root, entries);
  const configure = akimboMotionLibrary => writeFile(path.join(f.root, relativeManifest), JSON.stringify({
    schemaVersion: 1, id: 'mem', model: f.doc.model, modelSha256: f.doc.animationLibrary.baseModelSha256, akimboMotionLibrary,
  }));
  try {
    await writeFile(filename, akimbo);
    await configure(undefined);
    assert.equal((await collect()).files.some(row => row.file.endsWith('/akimbo.json')), false);
    await configure(identity);
    const inventory = await collect();
    assert.deepEqual(inventory.files.find(row => row.file.endsWith('/akimbo.json')), {
      file: 'assets/companions-v1/mem/akimbo.json', bytes: akimbo.length, sha256: identity.sha256,
    });
    assert.equal(await verifyInventory(f.root, inventory), 4);
    await configure({ ...identity, file: 'other.json' });
    await assert.rejects(collect(), /Invalid Mem Akimbo01 asset identity/u);
    await configure({ ...identity, sha256: 'invalid' });
    await assert.rejects(collect(), /Invalid Mem Akimbo01 asset identity/u);
    await configure({ ...identity, sha256: '0'.repeat(64) });
    await assert.rejects(collect(), /SHA256 mismatch.*akimbo\.json/u);
    await configure(identity);
    await rm(filename);
    await assert.rejects(collect(), /ENOENT.*akimbo\.json/u);
  } finally { await f.dispose(); }
});

for (const [kind, id] of [['mini', 'mini-cyrene'], ['mem', 'mem']]) {
  const relative = RUNTIME_ASSETS[kind].slice(1);
  const entries = { [kind]: RUNTIME_ASSETS[kind] };
  const { file, sha256, actions } = POSTURES_V2[id];
  const dir = new URL(`../../public/assets/companions-v1/${id}/`, import.meta.url);

  test(`${id} legacy manifests omit postures-v2 and registered identities are pinned`, async () => {
    const f = await fixture(relative);
    const collect = () => collectRuntimeAssets(f.root, entries);
    const configure = (posturesV2MotionLibrary, assetId = id) => writeFile(path.join(f.root, relative), JSON.stringify({
      schemaVersion: 1, id: assetId, model: f.doc.model, modelSha256: f.doc.animationLibrary.baseModelSha256, posturesV2MotionLibrary,
    }));
    try {
      await writeFile(path.join(f.folder, file), 'orphan');
      await configure(undefined);
      const legacy = await collect();
      assert.equal(legacy.files.some(row => row.file.endsWith(file)), false);
      assert.equal(await verifyInventory(f.root, legacy), 3);
      for (const invalid of [null, {}, { file: '../postures-v2.json', sha256 }, { file, sha256: hash('orphan') }]) {
        await configure(invalid);
        await assert.rejects(collect(), /postures-v2 asset identity/u);
      }
      await configure({ file, sha256 }, 'other');
      await assert.rejects(collect(), /postures-v2 asset identity/u);
      await configure({ file, sha256 });
      await assert.rejects(collect(), /postures-v2 model binding/u);
    } finally { await f.dispose(); }
  });

  test(`${id} private postures-v2 inventory requires approved bytes and complete coverage`,
    { skip: !existsSync(new URL(file, dir)) }, async () => {
      const f = await fixture(relative);
      const collect = () => collectRuntimeAssets(f.root, entries);
      try {
        const manifest = JSON.parse(await readFile(new URL('manifest.json', dir), 'utf8'));
        const library = JSON.parse(await readFile(new URL(file, dir), 'utf8'));
        assert.deepEqual(manifest.posturesV2MotionLibrary, { file, sha256 });
        assert.equal(library.assetId, id);
        assert.equal(library.modelSha256, manifest.modelSha256);
        assert.deepEqual(library.actions.map(a => a.id), actions.map(a => a.id));
        for (const asset of ['manifest.json', manifest.model, manifest.motionLibrary.file, manifest.akimboMotionLibrary?.file, file].filter(Boolean))
          await copyFile(new URL(asset, dir), path.join(f.folder, asset));
        const inventory = await collect();
        assert.equal(inventory.files.find(row => row.file.endsWith('/' + file))?.sha256, sha256);
        assert.equal(await verifyInventory(f.root, inventory), inventory.files.length);
        for (const missing of [file, manifest.model, 'manifest.json']) {
          const files = inventory.files.filter(row => !row.file.endsWith('/' + missing));
          await assert.rejects(verifyInventory(f.root, { ...inventory, files }), /Incomplete/u);
        }
        await writeFile(path.join(f.folder, file), 'damaged fixture');
        await assert.rejects(collect(), /SHA256 mismatch.*postures-v2\.json/u);
        await assert.rejects(verifyInventory(f.root, inventory), /Backup mismatch.*postures-v2\.json/u);
        await rm(path.join(f.folder, file));
        await assert.rejects(collect(), /ENOENT.*postures-v2\.json/u);
      } finally { await f.dispose(); }
    });
}

test('technique packaging rejects a valid GLB with the wrong identity', async () => {
  const f = await fixture();
  try {
    await assert.rejects(collectRuntimeAssets(f.root, { technique: '/assets/current/model.glb' }),
      /SHA256 mismatch: assets\/current\/model\.glb/u);
    const inventory = await collectRuntimeAssets(f.root, f.entries);
    inventory.entrypoints.technique = RUNTIME_ASSETS.technique;
    await assert.rejects(verifyInventory(f.root, inventory), /Incomplete technique inventory: .*headpieces\.glb/u);
    inventory.entrypoints.technique = '';
    await assert.rejects(verifyInventory(f.root, inventory), /Invalid entrypoint: technique/u);
  } finally { await f.dispose(); }
});

const techniqueDir = new URL('../../public/assets/cyrene-technique-v1/', import.meta.url);
const waistDir = new URL('../../public/assets/cyrene-waist-v1/', import.meta.url);
test('waist import validates all study bytes before installing once into a fresh private directory',
  { skip: !existsSync(waistDir) }, async () => {
    const f = await fixture();
    try {
      // Run the actual importer in an isolated project so a regression cannot touch public assets.
      for (const file of ['scripts/import-cyrene-waist.mjs', 'src/resources/runtime-assets.js']) {
        const target = path.join(f.project, file);
        await mkdir(path.dirname(target), { recursive: true });
        await copyFile(new URL('../../' + file, import.meta.url), target);
      }
      const study = path.join(f.project, 'test-results', 'study'), target = path.join(f.root, 'assets/cyrene-waist-v1');
      await mkdir(study, { recursive: true });
      const run = () => spawnSync(process.execPath, ['scripts/import-cyrene-waist.mjs', '--study', study],
        { cwd: f.project, encoding: 'utf8', timeout: 10000 });
      for (const [key, { url }] of Object.entries(CYRENE_WAIST_ASSETS)) {
        const file = path.basename(url);
        await copyFile(new URL(file, waistDir), path.join(study, key === 'mesh' ? 'effect02-study.glb' : file));
      }
      const ramp = path.basename(CYRENE_WAIST_ASSETS.ramp.url);
      await writeFile(path.join(study, ramp), 'damaged fixture');
      assert.match(run().stderr, /Unexpected study SHA256/u);
      assert.equal(existsSync(target), false);
      await copyFile(new URL(ramp, waistDir), path.join(study, ramp));
      const installed = run();
      assert.equal(installed.status, 0, installed.stderr);
      for (const { url, sha256 } of Object.values(CYRENE_WAIST_ASSETS)) {
        assert.equal(hash(await readFile(path.join(f.root, url.slice(1)))), sha256);
      }
      await writeFile(path.join(target, ramp), 'keep existing bytes');
      assert.match(run().stderr, /EEXIST/u);
      assert.equal(await readFile(path.join(target, ramp), 'utf8'), 'keep existing bytes');
    } finally { await f.dispose(); }
  });

test('technique inventory verifies both private GLBs and every texture',
  { skip: !existsSync(techniqueDir) || !existsSync(waistDir) }, async () => {
    const f = await fixture();
    try {
      const entries = { technique: '/assets/current/headpieces.glb' };
      const textures = Object.values(CYRENE_TECHNIQUE_TEXTURES);
      await mkdir(path.join(f.folder, 'textures'));
      for (const file of ['headpieces.glb', ...textures.map(row => row.file)]) {
        await copyFile(new URL(file, techniqueDir), path.join(f.folder, file));
      }
      const waist = Object.values(CYRENE_WAIST_ASSETS);
      assert.deepEqual(Object.keys(CYRENE_WAIST_ASSETS), ['mesh', 'effect', 'ramp']);
      await assert.rejects(collectRuntimeAssets(f.root, entries), /ENOENT.*waist\.glb/u);
      await mkdir(path.join(f.root, 'assets/cyrene-waist-v1'));
      for (const { url } of waist) {
        await copyFile(new URL(path.basename(url), waistDir), path.join(f.root, url.slice(1)));
      }
      const inventory = await collectRuntimeAssets(f.root, entries);
      assert.equal(inventory.files.length, 10);
      assert.equal(await verifyInventory(f.root, inventory), 10);
      for (const row of inventory.files.filter(item => item.file !== 'icon.svg')) {
        const missing = inventory.files.filter(item => item !== row);
        const repinned = inventory.files.map(item => item === row ? { ...row, sha256: hash('replacement') } : item);
        for (const files of [missing, repinned]) {
          await assert.rejects(verifyInventory(f.root, { ...inventory, files }),
            error => error.message === 'Incomplete technique inventory: ' + row.file);
        }
      }
      for (const { url, sha256 } of waist) {
        const file = url.slice(1), filename = path.join(f.root, file);
        assert.equal(inventory.files.find(row => row.file === file)?.sha256, sha256);
        await writeFile(filename, 'damaged fixture');
        await assert.rejects(collectRuntimeAssets(f.root, entries), error => error.message === 'Asset SHA256 mismatch: ' + file);
        await assert.rejects(verifyInventory(f.root, inventory), /Backup mismatch/u);
        await copyFile(new URL(path.basename(url), waistDir), filename);
      }
      for (const { file, sha256 } of [{ file: 'headpieces.glb', sha256: CYRENE_TECHNIQUE_HEADPIECES_SHA256 }, ...textures]) {
        assert.equal(inventory.files.find(row => row.file === 'assets/current/' + file)?.sha256, sha256);
      }
      for (const { file } of textures) {
        await writeFile(path.join(f.folder, file), 'damaged fixture');
        await assert.rejects(collectRuntimeAssets(f.root, entries), error => error.message === 'Asset SHA256 mismatch: assets/current/' + file);
        await copyFile(new URL(file, techniqueDir), path.join(f.folder, file));
      }
    } finally { await f.dispose(); }
  });
test('unsafe paths, missing assets, unsupported manifests and corrupted GLB are rejected', async () => {
  for (const file of ['../x', 'a/../b', '/etc/passwd', 'C:/file', 'a\\b', '%2e%2e/x', 'http://elsewhere/x', '', 'x?secret']) assert.throws(() => assetRelativePath('assets/a/manifest.json', file));
  const f = await fixture();
  try {
    await rm(path.join(f.folder, 'color.png')); await assert.rejects(collectRuntimeAssets(f.root, f.entries), /ENOENT/);
    f.doc.model = '../escape.glb'; await writeFile(path.join(f.folder, 'manifest.json'), JSON.stringify(f.doc));
    await assert.rejects(collectRuntimeAssets(f.root, f.entries), /Unsafe/);
    f.doc.schemaVersion = 9; await writeFile(path.join(f.folder, 'manifest.json'), JSON.stringify(f.doc));
    await assert.rejects(collectRuntimeAssets(f.root, f.entries), /Unsupported/);
  } finally { await f.dispose(); }
});
test('external GLB dependencies cannot escape the private graph or use remote URLs', async () => {
  const f = await fixture();
  try {
    const bytes = glb({ images: [{ uri: 'http://elsewhere/texture.png' }] });
    await writeFile(path.join(f.folder, 'model.glb'), bytes); f.doc.animationLibrary.baseModelSha256 = hash(bytes);
    await writeFile(path.join(f.folder, 'manifest.json'), JSON.stringify(f.doc));
    await assert.rejects(collectRuntimeAssets(f.root, f.entries), /Unsafe/);
  } finally { await f.dispose(); }
});
