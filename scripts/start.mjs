/**
 * Запуск `next start` с graceful shutdown для source-чекаута.
 *
 * Next CLI создаёт HTTP-сервер в своём процессе; preload `graceful-shim.cjs`
 * перехватывает его и закрывает по SIGTERM/SIGINT. Обёртка нужна, чтобы
 * сигнал, пришедший родительскому процессу (npm/systemd), дошёл до Next.
 * Второй preload, `lan-edge-shim.cjs`, в локальном edge подставляет IP сокета
 * в `x-real-ip` и убирает клиентский XFF (в proxy ничего не меняет).
 *
 * `next start` игнорирует HOSTNAME, поэтому bind задаётся `-H` через
 * resolveNextStartArgs: LAN слушает 0.0.0.0, если HOSTNAME не IP.
 *
 * До спавна `next start` вызывается `data-upgrade --auto`: офлайн-скрипт
 * успевает проверить и преобразовать старые данные, пока сервер не взял
 * `.instance.lock`. Ошибка преобразования останавливает запуск, чтобы не
 * поднимать сервер на неподготовленном data-dir.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveNextStartArgs } from './lib/start-args.mjs';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const nextBin = require.resolve('next/dist/bin/next');
const gracefulShim = join(here, 'graceful-shim.cjs');
const lanEdgeShim = join(here, 'lan-edge-shim.cjs');
const nextArgs = resolveNextStartArgs(process.argv.slice(2), process.env);

function autoUpgradeDisabled() {
  const raw = process.env.DCS_AUTO_UPGRADE;
  return (
    typeof raw === 'string' &&
    ['0', 'false', 'off', 'no'].includes(raw.trim().toLowerCase())
  );
}

function ensureDataBaseline() {
  if (autoUpgradeDisabled()) return;
  const result = spawnSync(
    process.execPath,
    [join(here, 'data-upgrade.mjs'), '--auto'],
    { stdio: 'inherit', env: process.env },
  );
  if (result.error) {
    console.error(
      `start: не удалось запустить data-upgrade --auto: ${result.error.message}`,
    );
    process.exit(1);
  }
  if (result.signal) {
    console.error(
      `start: data-upgrade --auto прерван сигналом ${result.signal}; сервер не запущен.`,
    );
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(
      `start: data-upgrade --auto завершился с кодом ${result.status}; сервер не запущен.`,
    );
    process.exit(result.status ?? 1);
  }
}

ensureDataBaseline();

const child = spawn(
  process.execPath,
  [
    '--require',
    gracefulShim,
    '--require',
    lanEdgeShim,
    nextBin,
    'start',
    ...nextArgs,
  ],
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
