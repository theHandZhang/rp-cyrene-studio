import { cliErrorPacket, parseRenderCli, RENDER_HELP } from './lib/render-cli.mjs';
import { renderCharacter, listCharacters } from './lib/character-renderer.mjs';

const controller = new AbortController();
const interrupt = () => controller.abort(Object.assign(new Error('Render interrupted by the caller.'), { code: 'RENDER_CANCELLED' }));
process.once('SIGINT', interrupt);
process.once('SIGTERM', interrupt);
try {
  const { command, options } = parseRenderCli(process.argv.slice(2));
  if (command === 'help') process.stdout.write(RENDER_HELP);
  else {
    const value = await (command === 'render' ? renderCharacter : listCharacters)(options, { signal: controller.signal });
    process.stdout.write(JSON.stringify(value) + '\n');
  }
} catch (error) {
  process.stderr.write(JSON.stringify(cliErrorPacket(error)) + '\n');
  process.exitCode = controller.signal.aborted ? 130 : 1;
} finally {
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', interrupt);
}
