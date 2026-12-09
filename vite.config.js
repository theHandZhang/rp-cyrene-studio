import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertBuildOutput, copyRuntimeAssets } from './scripts/runtime-assets.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig(({ command }) => ({
  // Serve public files in development. Build only the verified runtime graph.
  publicDir: command === 'serve' ? 'public' : false,
  build: {
    rolldownOptions: {
      input: { main: path.join(root, 'index.html'), render: path.join(root, 'render.html') },
    },
  },
  plugins: command !== 'build' ? [] : [{
    name: 'private-runtime-asset-graph',
    configResolved(config) {
      // Runs BEFORE Vite empties outDir, not after source assets could be erased.
      assertBuildOutput(path.join(root, 'public'), path.resolve(config.root, config.build.outDir));
    },
    async writeBundle(options) {
      const inventory = await copyRuntimeAssets(path.join(root, 'public'), path.resolve(root, options.dir));
      console.log(`Private runtime assets: ${inventory.files.length} files, ${(inventory.totalBytes / 2 ** 20).toFixed(2)} MiB (historical exports excluded)`);
    },
  }],
}));
