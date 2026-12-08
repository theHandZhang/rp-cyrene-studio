import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { projectRoot } from './local-config.mjs';
import { projectFiles } from './lib/project-files.mjs';
const web = projectRoot;
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: web, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
};
const tests = () => {
  const files = projectFiles(path.join(web, 'tests')).filter(n => n.endsWith('.test.mjs'));
  if (!files.length) throw new Error('No Web unit tests discovered');
  run(process.execPath, ['--test', ...process.argv.slice(3), ...files.map(n => `tests/${n}`)]);
};
const mode = process.argv[2] ?? 'check';
if (mode === 'test') tests();
else if (mode === 'check' || mode === 'web') {
  run(process.execPath, ['node_modules/eslint/bin/eslint.js', '.']);
  run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'jsconfig.check.json']);
  tests();
} else throw new Error(`Unknown check mode: ${mode}`);
