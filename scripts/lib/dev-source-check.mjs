import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { projectFiles } from './project-files.mjs';

/** The pinned Vite dev transform rewrites module specifiers and inserts the HMR
 * prelude. Compare all remaining source bytes so a missed filesystem event cannot
 * make QA certify stale cached code against fresh on-disk hashes. */
export function normalizeDevSource(text) {
  return text
    .replace(/^import\s+\{\s*createHotContext as __vite__createHotContext\s*\}\s+from\s+[^;]+;import\.meta\.hot\s*=\s*__vite__createHotContext\([^;]+\);/u, '')
    .replace(/^((?:import|export)\s+[\w$*{},\s]*?\s+from\s+|import\s+)(['"])[^'"]+\2/gmu, '$1"__module__"')
    .replace(/(\bimport\s*\(\s*)(['"])[^'"]+\2(?=\s*\))/gu, '$1"__module__"')
    .trim();
}

export async function verifyDevSources(baseUrl, directory) {
  const verified = [];
  for (const name of projectFiles(directory).filter(name => name.endsWith('.js'))) {
    const disk = normalizeDevSource(await readFile(path.join(directory, name), 'utf8'));
    let served = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await fetch(new URL(`/src/${name}`, baseUrl), { signal: AbortSignal.timeout(10000), headers: { 'Cache-Control': 'no-cache' } });
      if (!response.ok) throw new Error(`Dev-source preflight: HTTP ${response.status} for ${name}`);
      const text = await response.text();
      const match = /sourceMappingURL=data:application\/json[^,]*;base64,([^\s]+)/u.exec(text);
      served = normalizeDevSource(match ? JSON.parse(Buffer.from(match[1], 'base64')).sourcesContent[0] : text);
      if (served === disk) break;
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    if (served !== disk) throw new Error(`Dev server is serving stale/unsupported transformed source: ${name}. Re-save the source or restart only the confirmed 4175 demo before QA.`);
    verified.push({ file: name, normalizedBodySha256: createHash('sha256').update(disk).digest('hex') });
  }
  return verified;
}
