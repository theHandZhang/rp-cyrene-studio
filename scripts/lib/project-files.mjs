import { readdirSync } from 'node:fs';
import path from 'node:path';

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
