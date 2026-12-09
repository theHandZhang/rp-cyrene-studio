import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertBuildOutput, copyRuntimeAssets } from './scripts/runtime-assets.mjs';
import { prepareDemoAssets } from './scripts/demo-assets.mjs';
import { demoHtml, privateHtml } from './scripts/demo-html.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(root, 'public');
const privateAssets = {
  name: 'private-runtime-asset-graph',
  transformIndexHtml: { order: 'pre', handler: privateHtml },
  async writeBundle(options) {
    const inventory = await copyRuntimeAssets(publicRoot, path.resolve(root, options.dir));
    console.log(`Private runtime assets: ${inventory.files.length} files, ${(inventory.totalBytes / 2 ** 20).toFixed(2)} MiB (historical exports excluded)`);
  },
};

function demoAssets() {
  let assets;
  return {
    name: 'demo-runtime-asset-graph',
    async config() {
      assets = await prepareDemoAssets(publicRoot);
      return { define: {
        'import.meta.env.RP_STUDIO_DEMO': 'true',
        'import.meta.env.RP_DEMO_MOTION_HASHES': JSON.stringify(assets.motionHashes),
      } };
    },
    transformIndexHtml: { order: 'pre', handler: demoHtml },
    generateBundle() {
      for (const [fileName, source] of assets.files)
        this.emitFile({ type: 'asset', fileName, source });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: 'User-agent: *\nDisallow: /\n' });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const demo = mode === 'demo';
  const input = { main: path.join(root, 'index.html') };
  if (!demo) input.render = path.join(root, 'render.html');
  return {
    publicDir: command === 'serve' && !demo ? 'public' : false,
    appType: demo ? 'mpa' : 'spa',
    build: {
      outDir: demo ? 'dist-demo' : 'dist',
      rolldownOptions: { input },
    },
    plugins: command !== 'build' ? [] : [{
      name: 'check-output-directory',
      configResolved(config) {
        // Must run before Vite empties outDir, even for command-line overrides.
        const out = path.resolve(config.root, config.build.outDir);
        assertBuildOutput(publicRoot, out);
        assertBuildOutput(path.join(root, demo ? 'dist' : 'dist-demo'), out);
        if (demo && (config.build.sourcemap || config.build.emptyOutDir === false))
          throw new Error('The demo requires a clean output directory without source maps.');
      },
    }, demo ? demoAssets() : privateAssets],
  };
});
