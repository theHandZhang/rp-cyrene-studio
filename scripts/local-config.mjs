import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function localConfig() {
  const file = process.env.RP_ASSETS_CONFIG ?? path.join(projectRoot, '.local-config.json');
  if (!existsSync(file)) return {};
  const value = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, ''));
  if (!value || Array.isArray(value) || typeof value !== 'object')
    throw new Error('Local configuration must be a JSON object');
  return value;
}
export function browserExecutable(explicit) {
  const configured = explicit ?? process.env.RP_ASSETS_BROWSER ?? localConfig().browser;
  if (configured !== undefined) {
    if (
      typeof configured !== 'string' ||
      !configured ||
      !existsSync(configured) ||
      !statSync(configured).isFile()
    )
      throw new Error('Configured browser is missing; set RP_ASSETS_BROWSER or .local-config.json browser');
    return path.resolve(configured);
  }
  const candidates =
    process.platform === 'win32'
      ? [
          `${process.env.PROGRAMFILES ?? 'C:/Program Files'}/Google/Chrome/Application/chrome.exe`,
          ...(process.env.LOCALAPPDATA
            ? [path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe')]
            : []),
          `${process.env['PROGRAMFILES(X86)'] ?? 'C:/Program Files (x86)'}/Microsoft/Edge/Application/msedge.exe`,
        ]
      : process.platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'];
  const found = candidates.find(existsSync);
  if (!found)
    throw new Error(
      'No local Chromium browser found. Set RP_ASSETS_BROWSER; no browser is downloaded automatically.',
    );
  return found;
}
