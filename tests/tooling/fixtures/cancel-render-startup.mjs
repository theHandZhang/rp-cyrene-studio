import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { listCharacters } from '../../../scripts/lib/character-renderer.mjs';

const controller = new AbortController();
const reason = new Error('Cancelled during Vite startup');
const listen = Server.prototype.listen;
let httpServer, boundPort;
// Vite can accept close() before its underlying HTTP listener has bound a port.
// Hold the real bind until the next turn to reproduce this ordering on every run.
Server.prototype.listen = function (...args) {
  httpServer = this;
  this.once('listening', () => { boundPort = this.address().port; });
  controller.abort(reason);
  setImmediate(() => listen.apply(this, args));
  return this;
};
await assert.rejects(
  listCharacters({ character: 'cyrene', browser: process.execPath }, { signal: controller.signal }),
  error => error === reason,
);
assert.ok(boundPort > 0, 'The test must reach a real loopback listen');
assert.equal(httpServer.listening, false, `Cancelled render still owns port ${boundPort}`);
