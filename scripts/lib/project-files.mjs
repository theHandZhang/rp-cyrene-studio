import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

/** Sorted, root-relative POSIX paths; never follow directory symlinks. */
export function projectFiles(directory) {
  const files = [];
  function visit(relative) {
    for (const entry of readdirSync(path.join(directory, relative), { withFileTypes: true })) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(name);
      else if (entry.isFile()) files.push(name);
    }
  }
  visit('');
  return files.sort();
}

/** Includes nested modules, tests and tools, but never private assets or outputs. */
export function sourceHashes(web) {
  const names = ['index.html', 'render.html', 'package.json', 'package-lock.json',
    'vite.config.js', 'eslint.config.js', 'jsconfig.check.json', '.prettierrc.json'];
  for (const directory of ['src', 'scripts', 'tests']) {
    names.push(...projectFiles(path.join(web, directory)).map(name => `${directory}/${name}`));
  }
  return Object.fromEntries(names.sort().map(name => [name,
    createHash('sha256').update(readFileSync(path.join(web, name))).digest('hex')]));
}
