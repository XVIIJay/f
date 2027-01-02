// The way in. The game itself is in game.js; this starts it in a process of its own with the settings that keep it even on a small shared machine.
// A host that sells half a processor does it by stopping everything once that half is used up, for up to a tenth of a second, and everybody feels
// it. The engine's helper threads spend that allowance in bursts, so there is one of them instead of four, one compiler instead of two, and more
// room for what is only needed for a moment, so that it is cleared away less often. docs/HOSTING.md has the numbers.
import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
export const EVEN = ['--v8-pool-size=1', '--max-semi-space-size=32', '--no-maglev'];
export const start = async o => (await import('./game.js')).start(o);
/** Everything said to us is passed on, and everything it says is passed back: whoever started us notices no difference. */
function launch(flags) {
  const t = Date.now(), kid = spawn(process.execPath, [...flags, fileURLToPath(import.meta.url), ...process.argv.slice(2)], { env: { ...process.env, GAME_PROCESS: '1' }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const tell = m => { if (kid.connected) kid.send(m); }, off = () => { if (kid.connected) kid.disconnect(); }, end = {}; for (const g of ['SIGINT', 'SIGTERM']) process.on(g, end[g] = () => kid.kill(g)); process.on('message', tell); process.on('disconnect', off); kid.on('message', m => process.send?.(m));
  kid.on('exit', (code, sig) => { process.off('message', tell); process.off('disconnect', off); for (const g in end) process.off(g, end[g]); /* an engine that does not know one of the settings says so with a 9 and goes */ if (code === 9 && flags.length && Date.now() - t < 5000) return launch([]); process.exit(code ?? (sig ? 1 : 0)); });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { if (process.env.GAME_PROCESS || process.argv.includes('--check')) { delete process.env.GAME_PROCESS; await (await import('./game.js')).main(); } else launch(EVEN); }
