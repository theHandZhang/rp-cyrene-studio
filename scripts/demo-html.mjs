// Keep the shared document directly usable by the local viewer. The demo
// transform runs before Vite discovers any scripts, links or asset references.
export function privateHtml(html) {
  return html.replace(/<!--demo [\s\S]*?-->|<!--\/?private-->/gu, '');
}

export function demoHtml(html) {
  const page = html
    .replace(/<!--private-->[\s\S]*?<!--\/private-->/gu, '')
    .replace(/<!--demo ([\s\S]*?)-->/gu, '$1');
  if (/<!--\/?(?:private|demo)\b|\b(?:Skill|CLI)\b|--(?:head|gaze|style)\b/iu.test(page))
    throw new Error('Unexpected private controls or incomplete demo marker in index.html');
  return page;
}
