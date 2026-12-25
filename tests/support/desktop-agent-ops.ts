import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DesktopAgentSetup } from './desktop-agent';

/**
 * ─── LANDMARK: DESKTOP AGENT OPS FIXTURES ─────────────────────────────────
 * Общие помощники интеграционных тестов команд `backup`/`restore`/`moveData`:
 * настоящий `dcs-backup.mjs` в фейковом app, запись файлов данных, запуск
 * сервера до running и путь бэкапов по умолчанию.
 */

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO_ROOT = path.join(HERE, '..', '..');

/** Положить настоящий dcs-backup.mjs в `ops/` фейкового приложения. */
export function installFakeBackupScript(appDir: string): void {
  const ops = path.join(appDir, 'ops');
  fs.mkdirSync(ops, { recursive: true });
  fs.copyFileSync(
    path.join(REPO_ROOT, 'scripts', 'dcs-backup.mjs'),
    path.join(ops, 'dcs-backup.mjs'),
  );
}

/** Записать файл в data-dir (создаёт подкаталоги, возвращает путь). */
export function writeDataFile(
  dataDir: string,
  name: string,
  text: string,
): string {
  const file = path.join(dataDir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

/** Дождаться stopped, отправить start и дождаться running. */
export async function startAgentRunning(
  setup: DesktopAgentSetup,
): Promise<void> {
  await setup.agent.waitForState((s) => s.state === 'stopped');
  const started = await setup.agent.send('start');
  if (started.ok !== true) {
    throw new Error(`start не прошёл: ${JSON.stringify(started.error)}`);
  }
  await setup.agent.waitForState((s) => s.state === 'running');
}

/** backup-dir по умолчанию — соседняя `backups` у data-dir. */
export function defaultBackupDirOf(setup: DesktopAgentSetup): string {
  return path.join(path.dirname(setup.dataDir), 'backups');
}
