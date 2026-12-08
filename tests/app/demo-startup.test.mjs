import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDemoStartup } from '../../src/demo-startup.js';

const closeup = { projection: 'orthographic', view: 'closeup', zoom: 1 };

test('default entry matches the Skill orthographic close-up at 100%', () => {
  assert.deepEqual(resolveDemoStartup(''), closeup);
});
test('explicit empty scene query restores legacy avatar-only startup', () => {
  assert.deepEqual(resolveDemoStartup('?sceneManifestUrl='), { projection: 'orthographic', view: 'portrait', zoom: 1 });
});
test('old scene URLs yield only character camera options', () => {
  for (const manifest of ['/assets/aedes-elysiae-v1-street/manifest.json', '/custom/manifest.json']) {
    assert.deepEqual(resolveDemoStartup('?sceneManifestUrl=' + encodeURIComponent(manifest)), closeup);
  }
});
test('projection choice is independent of scene choice', () => {
  assert.equal(resolveDemoStartup('?projection=perspective').projection, 'perspective');
  assert.deepEqual(resolveDemoStartup('?sceneManifestUrl=custom.json&projection=perspective'), { ...closeup, projection: 'perspective' });
  assert.equal(resolveDemoStartup('?projection=orthographic').projection, 'orthographic');
  assert.equal(resolveDemoStartup('?sceneManifestUrl=&projection=perspective').projection, 'perspective');
});
test('unknown explicit projection uses legacy orthographic fallback', () => {
  assert.equal(resolveDemoStartup('?projection=invalid').projection, 'orthographic');
  assert.equal(resolveDemoStartup('?projection=').projection, 'orthographic');
});
test('unrelated query preserves camera defaults', () => {
  assert.deepEqual(resolveDemoStartup('?foo=bar'), closeup);
});
test('all independent character links start in close-up with the scene off', () => {
  for (const id of ['cyrene', 'mini-cyrene', 'mem']) {
    assert.deepEqual(resolveDemoStartup(`?character=${id}`), closeup);
  }
});
