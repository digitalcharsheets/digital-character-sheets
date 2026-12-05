/**
 * Запуск `next start` с graceful shutdown для source-чекаута.
 *
 * Next CLI создаёт HTTP-сервер в своём процессе; preload `graceful-shim.cjs`
 * перехватывает его и закрывает по SIGTERM/SIGINT. Обёртка нужна, чтобы
 * сигнал, пришедший родительскому процессу (npm/systemd), дошёл до Next.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const nextBin = require.resolve('next/dist/bin/next');
const shim = join(here, 'graceful-shim.cjs');

const child = spawn(
  process.execPath,
  ['--require', shim, nextBin, 'start', ...process.argv.slice(2)],
  { stdio: 'inherit', env: process.env },
);

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (child.exitCode === null && !child.killed) child.kill(signal);
  });
}

child.on('error', (error) => {
  console.error(`start: не удалось запустить next start: ${error.message}`);
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code ?? 1);
});
