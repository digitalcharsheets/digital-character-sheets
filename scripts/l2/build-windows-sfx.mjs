#!/usr/bin/env node
/**
 * ─── LANDMARK: L2 WINDOWS SFX BUILDER ──────────────────────────────────────
 * Собирает один `dcs-<version>-win-x64-sfx.exe` из L1-комплекта `win-x64`:
 * 7zSD.sfx + config + .7z с `install.cmd` и содержимым комплекта.
 *
 * `install.cmd` (шаблон рядом) копирует приложение из временного каталога SFX
 * в `%LOCALAPPDATA%\DigitalCharsheets\app` (`robocopy /MIR`) и запускает
 * `start.cmd`; данные лаунчер держит в `%LOCALAPPDATA%\DigitalCharsheets\data`,
 * поэтому переживают обновление и удаление приложения. 7zSD после выхода
 * install.cmd удаляет временный каталог.
 *
 * Сборка не требует Windows/Linux-бинарников, кроме `7z`/`7za` для упаковки;
 * SFX-модуль завендорен в `vendor/7zSD.sfx` (7-Zip Extra 9.20, LGPL — см.
 * `vendor/License-7-Zip.txt`). OS-подписи нет: SmartScreen покажет одно
 * подтверждение, инструкция — в docs.
 *
 * Использование:
 *   node scripts/l2/build-windows-sfx.mjs \
 *     [--kit-dir dist/dcs-0.57.0-win-x64] \
 *     [--out dist/dcs-0.57.0-win-x64-sfx.exe] \
 *     [--stub scripts/l2/vendor/7zSD.sfx] [--7za /path/to/7za] \
 *     [--version 0.57.0] [--keep] [--help]
 *
 * Коды возврата: 0 — успех; 1 — ошибка.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = resolve(HERE, '../..');
export const DEFAULT_STUB = join(HERE, 'vendor', '7zSD.sfx');
export const DEFAULT_VERSION = JSON.parse(
  readFileSync(join(DEFAULT_ROOT, 'package.json'), 'utf8'),
).version;

/** Каталог установки приложения; данные лаунчера лежат рядом в data/. */
export const APP_TARGET = '%LOCALAPPDATA%\\DigitalCharsheets\\app';

/** Обязательные файлы L1-комплекта win-x64; без них SFX не собрать. */
export const REQUIRED_KIT_FILES = [
  'server.js',
  'package.json',
  'start.js',
  'launcher.mjs',
  'start.cmd',
  'start.command',
  'start.sh',
  'NOTICE',
  'runtime/node.exe',
];

/** Команда запускает install.cmd из временного каталога SFX. */
export const INSTALL_CONFIG_MARKER = ';!@Install@!UTF-8!';

class SfxError extends Error {}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function assertFile(path, label) {
  if (!existsSync(path)) throw new SfxError(`${label}: нет файла ${path}`);
  if (!statSync(path).isFile()) throw new SfxError(`${label}: не файл ${path}`);
}

/** Проверить комплект до упаковки и вернуть сводку по файлам. */
export function validateKitDir(kitDir) {
  const resolved = resolve(kitDir);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new SfxError(
      `комплект не найден: ${resolved} (сначала release --kits)`,
    );
  }
  const missing = REQUIRED_KIT_FILES.filter(
    (relative) => !existsSync(join(resolved, ...relative.split('/'))),
  );
  if (missing.length > 0) {
    throw new SfxError(
      `в комплекте ${resolved} нет обязательных файлов: ${missing.join(', ')}`,
    );
  }
  if (existsSync(join(resolved, 'data'))) {
    throw new SfxError(
      `в комплекте ${resolved} есть data/ — данные пользователя не входят в SFX`,
    );
  }
  return { dir: resolved, required: REQUIRED_KIT_FILES.length };
}

/** Найти `7z`/`7za` для упаковки; `DCS_7ZA` важнее PATH. */
export function findSevenZip({
  env = process.env,
  probe = (command) => {
    const result = spawnSync(command, ['i'], { stdio: 'ignore' });
    return !result.error && result.status === 0;
  },
} = {}) {
  const candidates = [env.DCS_7ZA?.trim(), '7z', '7za'].filter(Boolean);
  for (const candidate of candidates) {
    if (probe(candidate)) return candidate;
  }
  throw new SfxError(
    'не найден 7z/7za: установите p7zip-full (CI ubuntu-latest содержит 7z) или задайте DCS_7ZA=/path/to/7za',
  );
}

/** Текст install.cmd: шаблон + CRLF (cmd.exe разбирает LF многострочно со сдвигом). */
export function renderInstallCmd({
  template = readFileSync(join(HERE, 'install.cmd'), 'utf8'),
  target = APP_TARGET,
} = {}) {
  if (!template.includes('{{APP_TARGET}}')) {
    throw new SfxError('install.cmd: нет плейсхолдера {{APP_TARGET}}');
  }
  return template
    .replaceAll('{{APP_TARGET}}', target)
    .replace(/\r?\n/g, '\r\n');
}

/** Конфиг 7zSD: распаковка, затем `cmd.exe /c install.cmd` из temp-каталога. */
export function renderSfxConfig({ version = DEFAULT_VERSION } = {}) {
  const title = `Digital Character Sheets ${version}`;
  return [
    INSTALL_CONFIG_MARKER,
    `Title="${title}"`,
    'Progress="yes"',
    'ExecuteFile="cmd.exe"',
    'ExecuteParameters="/c install.cmd"',
    ';!@InstallEnd@!',
    '',
  ].join('\r\n');
}

/** Склеить `stub + config + archive` и вернуть SHA-256/размер. */
export function concatenateSfx({
  stubPath = DEFAULT_STUB,
  config,
  archivePath,
  outPath,
}) {
  assertFile(stubPath, 'SFX-модуль');
  assertFile(archivePath, '7z-архив');
  const stub = readFileSync(stubPath);
  if (stub.length < 2 || stub[0] !== 0x4d || stub[1] !== 0x5a) {
    throw new SfxError(`SFX-модуль ${stubPath} не PE-файл (нет MZ)`);
  }
  const configBytes = Buffer.from(config, 'utf8');
  if (!config.includes(INSTALL_CONFIG_MARKER)) {
    throw new SfxError('config: нет маркера ;!@Install@!UTF-8!');
  }
  const archive = readFileSync(archivePath);
  const output = Buffer.concat([stub, configBytes, archive]);
  const resolvedOut = resolve(outPath);
  mkdirSync(dirname(resolvedOut), { recursive: true });
  const partial = `${resolvedOut}.partial`;
  writeFileSync(partial, output);
  renameSync(partial, resolvedOut);
  const sha256 = createHash('sha256').update(output).digest('hex');
  return { path: resolvedOut, size: output.length, sha256 };
}

function runSevenZip(sevenZip, args, { cwd, log = () => {} }) {
  log(`7z: ${basename(sevenZip)} ${args.join(' ')}`);
  const result = spawnSync(sevenZip, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) {
    throw new SfxError(`7z не запущен: ${errorMessage(result.error)}`);
  }
  if (result.status !== 0) {
    throw new SfxError(
      `7z завершился с кодом ${result.status}: ${(result.stderr || result.stdout || '').trim().slice(-500)}`,
    );
  }
  return result.stdout ?? '';
}

/** Список файлов в собранном 7z-архиве (проверка состава). */
export function listArchive(sevenZip, archivePath) {
  const out = runSevenZip(sevenZip, ['l', '-ba', archivePath], {
    cwd: dirname(resolve(archivePath)),
  });
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/).at(-1))
    .filter(Boolean);
}

/**
 * Собрать Windows SFX из L1-комплекта.
 * @param {object} options
 * @param {string} options.kitDir каталог `dist/dcs-<version>-win-x64`
 * @param {string} [options.outPath]
 * @param {string} [options.stubPath]
 * @param {string} [options.sevenZip]
 * @param {string} [options.version]
 * @param {boolean} [options.keep] оставить временный каталог
 * @param {(line: string) => void} [options.log]
 */
export function buildWindowsSfx({
  kitDir,
  outPath,
  stubPath = DEFAULT_STUB,
  sevenZip,
  version = DEFAULT_VERSION,
  keep = false,
  log = () => {},
}) {
  const kit = validateKitDir(kitDir);
  const sevenZipBin = sevenZip || findSevenZip();
  assertFile(stubPath, 'SFX-модуль');
  const resolvedOut = resolve(
    outPath ?? join(DEFAULT_ROOT, 'dist', `dcs-${version}-win-x64-sfx.exe`),
  );
  const workRoot = mkdtempSync(join(tmpdir(), 'dcs-l2-sfx-'));
  const stageDir = join(workRoot, 'stage');
  const archivePath = join(workRoot, 'payload.7z');
  try {
    log(`L2: копирую комплект ${kit.dir}`);
    cpSync(kit.dir, stageDir, {
      recursive: true,
      // Данные пользователя не входят в комплект; корневой data/ (если он
      // случайно оказался рядом) не должен попасть в SFX.
      filter: (source) => resolve(source) !== join(kit.dir, 'data'),
    });
    writeFileSync(join(stageDir, 'install.cmd'), renderInstallCmd());
    log('L2: упаковываю .7z (LZMA)');
    runSevenZip(
      sevenZipBin,
      ['a', '-t7z', '-mx=5', '-m0=LZMA', '-mmt=on', archivePath, '.'],
      { cwd: stageDir, log },
    );
    const entries = listArchive(sevenZipBin, archivePath);
    for (const required of ['install.cmd', 'start.cmd', 'runtime/node.exe']) {
      if (!entries.includes(required) && !entries.includes(`./${required}`)) {
        throw new SfxError(
          `в 7z-архиве нет ${required} (есть: ${entries.slice(0, 8).join(', ')})`,
        );
      }
    }
    log('L2: склеиваю stub + config + archive');
    const result = concatenateSfx({
      stubPath,
      config: renderSfxConfig({ version }),
      archivePath,
      outPath: resolvedOut,
    });
    return {
      ...result,
      kitDir: kit.dir,
      entries: entries.length,
      version,
    };
  } finally {
    if (keep) {
      log(`L2: временный каталог сохранён: ${workRoot}`);
    } else {
      rmSync(workRoot, { recursive: true, force: true });
    }
  }
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--keep':
        options.keep = true;
        break;
      case '--kit-dir':
        options.kitDir = argv[++index];
        break;
      case '--out':
        options.outPath = argv[++index];
        break;
      case '--stub':
        options.stubPath = argv[++index];
        break;
      case '--7za':
        options.sevenZip = argv[++index];
        break;
      case '--version':
        options.version = argv[++index];
        break;
      default:
        throw new SfxError(`неизвестный аргумент: ${arg} (см. --help)`);
    }
  }
  return options;
}

function usage() {
  return `Сборка L2 Windows SFX (один .exe из L1-комплекта win-x64)

  node scripts/l2/build-windows-sfx.mjs [флаги]

  --kit-dir DIR   комплект dist/dcs-<version>-win-x64 (по умолчанию из package.json)
  --out FILE      куда положить .exe (по умолчанию dist/dcs-<version>-win-x64-sfx.exe)
  --stub FILE     SFX-модуль (по умолчанию scripts/l2/vendor/7zSD.sfx)
  --7za FILE      путь к 7z/7za (иначе DCS_7ZA или PATH)
  --version X.Y.Z версия для имени/заголовка (по умолчанию из package.json)
  --keep          оставить временный каталог сборки
  -h, --help      эта справка
`;
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(usage());
      return;
    }
    const version = options.version ?? DEFAULT_VERSION;
    const kitDir =
      options.kitDir ?? join(DEFAULT_ROOT, 'dist', `dcs-${version}-win-x64`);
    const report = buildWindowsSfx({
      ...options,
      version,
      kitDir,
      log: (line) => console.log(line),
    });
    console.log(
      `L2: готово — ${basename(report.path)} (${(report.size / 1024 / 1024).toFixed(1)} MiB, файлов в архиве ${report.entries})`,
    );
    console.log(`L2: SHA-256 ${report.sha256}`);
  } catch (error) {
    console.error(`[l2-sfx] ОШИБКА: ${errorMessage(error)}`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
