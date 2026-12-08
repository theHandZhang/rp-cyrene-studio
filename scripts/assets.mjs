import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { collectRuntimeAssets, verifyInventory } from './runtime-assets.mjs';
import { RUNTIME_ASSETS } from '../src/resources/runtime-assets.js';

const [command, ...args] = process.argv.slice(2);
const value = (flag, fallback) => args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback;
const root = path.resolve(value('--root', 'public'));
if (command === 'check-startup') {
  // The launcher opens the default actor. The other actors load independently.
  try {
    await collectRuntimeAssets(root, { adult: RUNTIME_ASSETS.adult });
  } catch (error) {
    console.error(`Default character asset check failed (${RUNTIME_ASSETS.adult}): ${error.message}`);
    process.exitCode = 1;
  }
} else if (command === 'inventory') {
  const inventory = await collectRuntimeAssets(root);
  const out = value('--out');
  if (!out) throw new Error('Use inventory --out NEW_FILE [--root public]');
  await writeFile(out, JSON.stringify(inventory, null, 2) + '\n', { flag: 'wx' });
  console.log(`${inventory.files.length} private files, ${inventory.totalBytes} bytes; inventory: ${out}. This is NOT a backup.`);
} else if (command === 'verify') {
  const file = value('--inventory');
  if (!file) throw new Error('Use verify --root BACKUP_PUBLIC_ROOT --inventory MANIFEST');
  console.log(`Verified ${await verifyInventory(root, JSON.parse(await readFile(file, 'utf8')))} private asset files.`);
} else throw new Error('Use check-startup, inventory or verify. No assets are uploaded, deleted or regenerated.');
