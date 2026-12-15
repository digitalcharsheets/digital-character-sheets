#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/dcs-backup.mjs — переносимый архив data-dir с ротацией и SHA-256
 * ============================================================================
 *
 *  Операторский бэкап для распакованного архива (там он лежит как
 *  `ops/dcs-backup.mjs`) и для чекаута репозитория (`scripts/dcs-backup.mjs`).
 *  Автономный: только `node:*`, без зависимостей проекта; внешний только
 *  системный `tar` (spawnSync с массивом аргументов, без shell — пути с
 *  пробелами и кириллицей безопасны).
 *
 *  Один архив = весь data-dir, включая скрытые файлы и секреты
 *  (`.session-secret`, `.totp-key`, `.initial-admin.txt`, живой
 *  `.instance.lock`): `tar -czf <partial> -C <data-dir> .`, как в
 *  `scripts/dcs-backup.sh`. Ничего не фильтруется: для согласованной копии
 *  остановите сервер (tar — снимок по файлам, а не транзакция).
 *
 *  Что делает:
 *    • создаёт `dcs-backup-<UTC>.tar.gz` (UTC ISO, `:` и `.` заменены на `-`,
 *      с миллисекундами — два запуска в одну секунду не совпадут по имени);
 *    • пишет `<архив>.partial`, проверяет `tar -tzf`, только потом
 *      переименовывает; при сбое partial удаляется;
 *    • архив и sidecar — 0600, каталог архивов — 0700; sidecar
 *      `<архив>.sha256` в формате sha256sum (`<hex>  <basename>\n`), SHA-256
 *      считается Node crypto (без sha256sum);
 *    • каталог архивов не может лежать внутри data-dir (иначе архив попал бы
 *      в себя; out-dir = родитель data-dir допустим, как в dcs-backup.sh);
 *    • lock `<out>/.dcs-backup.lock` (mkdir exclusive) от параллельного
 *      запуска; снимается в finally; брошенный lock — ошибка, как в shell;
 *    • ротация удаляет только свои `dcs-backup-*.tar.gz` (+ `.sha256`) сверх
 *      `--keep`; только что созданный архив не удаляется никогда; чужие файлы
 *      (и каталоги с похожим именем) не трогаются;
 *    • отчёт: пользователей, листов, столов, размер архива; содержимое
 *      секретов не печатается — только имена/счётчики;
 *    • `--dry-run` ничего не пишет (ни out, ни lock, ни архив) и печатает
 *      план и счётчики.
 *
 *  Коды возврата: 0 — успех (включая dry-run и --help); 1 — ошибка.
 *
 *  Связано: scripts/dcs-backup.sh (shell-версия из репозитория),
 *           docs/lan.md §Backups and restore, scripts/release/templates/RUNNING.md §12.
 * ============================================================================
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

// ── контракт имён и прав ────────────────────────────────────────────────────

const ARCHIVE_PREFIX = 'dcs-backup-';
const ARCHIVE_SUFFIX = '.tar.gz';
const ARCHIVE_RE = /^dcs-backup-.*\.tar\.gz$/;
const SIDECAR_SUFFIX = '.sha256';
const PARTIAL_SUFFIX = '.partial';
const LOCK_NAME = '.dcs-backup.lock';
const DEFAULT_KEEP = 7;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

const SECRETS_WARNING =
  'архив содержит персональные данные и секреты (.session-secret, .totp-key, ' +
  '.initial-admin.txt и др.): храните его вне data-dir и общего доступа, ' +
  'копируйте offsite и не передавайте третьим лицам';

// ── вывод ───────────────────────────────────────────────────────────────────

const colorOut = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const colorErr = Boolean(process.stderr.isTTY) && !process.env.NO_COLOR;

function style(enabled, code, text) {
  return enabled ? `\x1b[${code}m${text}\x1b[0m` : text;
}

function step(text) {
  process.stdout.write(`\n${style(colorOut, '36', '▶')} ${text}\n`);
}

function ok(text) {
  process.stdout.write(`${style(colorOut, '32', '✓')} ${text}\n`);
}

function dim(text) {
  process.stdout.write(`${style(colorOut, '2', text)}\n`);
}

function note(text) {
  process.stdout.write(`${style(colorOut, '33', '!')} ${text}\n`);
}

function fail(message) {
  process.stderr.write(`${style(colorErr, '31', '✗')} ${message}\n`);
}

// ── ошибки и CLI ────────────────────────────────────────────────────────────

class CliError extends Error {}
class BackupError extends Error {}

function usage() {
  return `dcs-backup — архив data-dir с ротацией и проверкой целостности

Использование:
  node ops/dcs-backup.mjs [флаги]       # в распакованном архиве
  node scripts/dcs-backup.mjs [флаги]   # в репозитории

Флаги:
  -d, --data-dir DIR   каталог данных (по умолчанию $DCS_DATA_DIR или ./data)
  -o, --out DIR        каталог архивов (по умолчанию $DCS_BACKUP_DIR или ./backups)
                       (синоним: --out-dir)
  -k, --keep N         сколько последних архивов хранить, минимум 1
                       (по умолчанию $DCS_BACKUP_KEEP или 7)
      --dry-run        только показать план и счётчики, ничего не записывать
  -h, --help           эта справка

Переменные окружения: DCS_DATA_DIR, DCS_BACKUP_DIR, DCS_BACKUP_KEEP.

Что делает:
  • создаёт dcs-backup-<UTC>.tar.gz со всем содержимым data-dir, включая
    скрытые файлы и секреты (.session-secret, .totp-key, .initial-admin.txt);
  • пишет .partial, проверяет архив tar -tzf и только потом переименовывает;
  • ставит права 600 на архив и sidecar, 700 на каталог архивов;
  • рядом кладёт <архив>.sha256 в формате sha256sum (<hex>  <имя>);
  • держит lock <out>/.dcs-backup.lock, чтобы два бэкапа не шли одновременно;
  • удаляет только свои старые dcs-backup-*.tar.gz (вместе с .sha256),
    оставляя последние --keep; чужие файлы не трогает;
  • печатает отчёт: пользователей, листов, столов, размер архива.

Ограничения:
  • --out не должен лежать внутри data-dir;
  • нужен системный tar в PATH;
  • tar — снимок по файлам, а не транзакция: для согласованной копии
    остановите сервер; живой .instance.lock тоже попадёт в архив.

Безопасность:
  Архив содержит персональные данные и секреты (.session-secret, .totp-key,
  .initial-admin.txt): храните его вне data-dir и общего доступа, копируйте
  offsite (rsync/scp/объектное хранилище) и не кладите в архив приложения.

Примеры:
  # обычный бэкап (сервер лучше остановить)
  DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out /var/backups/dcs --keep 14

  # посмотреть план и счётчики без записи
  DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out /var/backups/dcs --dry-run

  # cron (ежедневно в 03:15)
  15 3 * * * cd /opt/dcs/current && DCS_DATA_DIR=/var/lib/dcs node ops/dcs-backup.mjs --out /var/backups/dcs --keep 14

Коды возврата: 0 — успех (включая dry-run и --help); 1 — ошибка.
`;
}

const VALUE_FLAGS = new Map([
  ['-d', 'dataDir'],
  ['--data-dir', 'dataDir'],
  ['-o', 'outDir'],
  ['--out', 'outDir'],
  ['--out-dir', 'outDir'],
  ['-k', 'keep'],
  ['--keep', 'keep'],
]);

function parseArgs(argv) {
  const options = {
    dataDir: null,
    outDir: null,
    keep: null,
    dryRun: false,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-h' || arg === '--help') {
      options.help = true;
      return options;
    }
    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }

    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const key = VALUE_FLAGS.get(name);
    if (!key) {
      throw new CliError(`Неизвестный аргумент: ${arg} (см. --help).`);
    }

    let value;
    if (eq !== -1) {
      value = arg.slice(eq + 1);
    } else {
      const next = argv[index + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new CliError(`Флаг ${name} требует значение (см. --help).`);
      }
      value = next;
      index += 1;
    }
    if ((key === 'dataDir' || key === 'outDir') && value.trim() === '') {
      throw new CliError(`Флаг ${name} не может быть пустым (см. --help).`);
    }
    options[key] = value;
  }

  return options;
}

function envValue(name) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return null;
  return raw.trim();
}

function resolveKeep(options) {
  const raw =
    options.keep ?? envValue('DCS_BACKUP_KEEP') ?? String(DEFAULT_KEEP);
  if (!/^\d+$/.test(raw)) {
    throw new CliError(
      `--keep (или DCS_BACKUP_KEEP) должен быть целым числом >= 1: ${raw}`,
    );
  }
  const keep = Number(raw);
  if (!Number.isSafeInteger(keep) || keep < 1) {
    throw new CliError(
      `--keep (или DCS_BACKUP_KEEP) должен быть целым числом >= 1: ${raw}`,
    );
  }
  return keep;
}

// ── пути, проверки, tar ─────────────────────────────────────────────────────

function ensureDataDir(dataDir) {
  let stat;
  try {
    stat = statSync(dataDir);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') {
      throw new BackupError(`нет каталога данных: ${dataDir}`);
    }
    throw new BackupError(
      `не удалось открыть каталог данных ${dataDir}: ${error?.code ?? error?.message}`,
    );
  }
  if (!stat.isDirectory()) {
    throw new BackupError(
      `нет каталога данных: ${dataDir} (это файл, а не каталог)`,
    );
  }
}

function ensureOutDirIsNotFile(outDir) {
  if (!existsSync(outDir)) return;
  let stat;
  try {
    stat = statSync(outDir);
  } catch (error) {
    throw new BackupError(
      `не удалось открыть каталог архивов ${outDir}: ${error?.code ?? error?.message}`,
    );
  }
  if (!stat.isDirectory()) {
    throw new BackupError(
      `каталог архивов указывает на файл, а не на каталог: ${outDir}`,
    );
  }
}

/**
 * Канонический путь для проверки вложенности: realpath ближайшего
 * существующего предка + оставшиеся сегменты. Так симлинк `out -> data`
 * ловится даже до создания каталога архивов.
 */
function canonicalPath(target) {
  const absolute = path.resolve(target);
  const tail = [];
  let current = absolute;
  for (;;) {
    try {
      return path.join(realpathSync(current), ...tail);
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') {
        throw new BackupError(
          `не удалось проверить путь ${target}: ${error?.code ?? error?.message}`,
        );
      }
      const parent = path.dirname(current);
      if (parent === current) return absolute;
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
}

function compareKey(target) {
  // На регистронезависимых ФС (Windows, macOS по умолчанию) `data` и `Data` —
  // один каталог; иначе out мог бы «проскочить» проверку и оказаться внутри.
  const key =
    process.platform === 'win32' || process.platform === 'darwin'
      ? target.toLowerCase()
      : target;
  return key;
}

function isInside(parent, child) {
  const relative = path.relative(compareKey(parent), compareKey(child));
  return (
    relative === '' ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative))
  );
}

function tarSpawnError(error) {
  if (error?.code === 'ENOENT') {
    return new BackupError(
      'Не найдено: tar. Установите tar (Linux: apt-get install -y tar; ' +
        'macOS: xcode-select --install; Windows: tar.exe из System32) ' +
        'или добавьте его в PATH.',
    );
  }
  return new BackupError(
    `не удалось запустить tar: ${error?.code ?? error?.message ?? 'ошибка'}`,
  );
}

function ensureTar() {
  const probe = spawnSync('tar', ['--version'], { stdio: 'ignore' });
  if (probe.error) throw tarSpawnError(probe.error);
  // Ненулевой код `--version` у экзотического tar не повод отказываться:
  // наличие бинарника важнее, а реальные ошибки покажет `-czf`/`-tzf`.
}

function stderrHint(stderr) {
  const text = String(stderr ?? '').trim();
  if (!text) return '';
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  const last = lines[lines.length - 1] ?? '';
  const clipped = last.length > 300 ? `${last.slice(0, 300)}…` : last;
  return `: ${clipped}`;
}

function runTarCreate(dataDir, partialPath) {
  const result = spawnSync('tar', ['-czf', partialPath, '-C', dataDir, '.'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw tarSpawnError(result.error);
  if (result.status !== 0) {
    throw new BackupError(
      `не удалось создать архив (tar exit ${result.status})${stderrHint(result.stderr)}`,
    );
  }
}

function verifyTar(partialPath) {
  // stdout не буферизуем: на большом дереве листинг не нужен, важен код
  // выхода — как `tar -tzf "$TMP" >/dev/null` в shell-версии.
  const result = spawnSync('tar', ['-tzf', partialPath], {
    stdio: ['ignore', 'ignore', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
  });
  if (result.error) throw tarSpawnError(result.error);
  if (result.status !== 0) {
    throw new BackupError(
      `архив не прошёл проверку целостности (tar -tzf)${stderrHint(result.stderr)}`,
    );
  }
}

// ── отчёт: счётчики и размер ────────────────────────────────────────────────

function collectStats(dataDir) {
  let users = 0;
  let sheets = 0;
  let parties = 0;

  const countSheets = (dir, inCharacters) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        countSheets(full, inCharacters || entry.name === 'characters');
      } else if (
        entry.isFile() &&
        inCharacters &&
        entry.name.endsWith('.json')
      ) {
        sheets += 1;
      }
    }
  };

  try {
    const usersDir = path.join(dataDir, 'users');
    if (existsSync(usersDir)) {
      for (const entry of readdirSync(usersDir, { withFileTypes: true })) {
        if (entry.isDirectory()) users += 1;
      }
      countSheets(usersDir, false);
    }

    const partiesDir = path.join(dataDir, 'parties');
    if (existsSync(partiesDir)) {
      for (const entry of readdirSync(partiesDir, { withFileTypes: true })) {
        if (entry.isDirectory()) parties += 1;
      }
    }
  } catch (error) {
    throw new BackupError(
      `не удалось прочитать data-dir для отчёта: ${error?.code ?? error?.message}`,
    );
  }

  return { users, sheets, parties };
}

function humanSize(bytes) {
  if (bytes < 1024) return `${bytes} Б`;
  const units = ['КБ', 'МБ', 'ГБ', 'ТБ'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[index]}`;
}

// ── архив, sidecar, права ───────────────────────────────────────────────────

function stampForFile(date) {
  // UTC ISO с заменой `:` и `.` на `-`: 2026-12-15T15-40-00-123Z.
  return date.toISOString().replace(/[:.]/g, '-');
}

function pickArchivePath(outDir, stamp) {
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${attempt}`;
    const candidate = path.join(
      outDir,
      `${ARCHIVE_PREFIX}${stamp}${suffix}${ARCHIVE_SUFFIX}`,
    );
    const taken = [
      '',
      PARTIAL_SUFFIX,
      SIDECAR_SUFFIX,
      `${SIDECAR_SUFFIX}${PARTIAL_SUFFIX}`,
    ].some((tail) => existsSync(`${candidate}${tail}`));
    if (!taken) return candidate;
  }
  throw new BackupError(
    `не удалось подобрать свободное имя архива в ${outDir} для ${stamp}`,
  );
}

function createExclusiveFile(filePath, mode) {
  let fd;
  try {
    fd = openSync(filePath, 'wx', mode);
  } catch (error) {
    throw new BackupError(
      `не удалось создать файл ${filePath}: ${error?.code ?? error?.message}`,
    );
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function writeExclusiveFile(filePath, text, mode) {
  let fd;
  try {
    fd = openSync(filePath, 'wx', mode);
    writeFileSync(fd, text, 'utf8');
    try {
      fsyncSync(fd);
    } catch {
      /* fsync — best effort: часть ФС его не поддерживает */
    }
  } catch (error) {
    throw new BackupError(
      `не удалось записать ${filePath}: ${error?.code ?? error?.message}`,
    );
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function unlinkQuiet(filePath) {
  try {
    unlinkSync(filePath);
  } catch {
    /* файла могло не быть */
  }
}

function chmodOptional(filePath, mode) {
  try {
    chmodSync(filePath, mode);
  } catch (error) {
    note(
      `не удалось выставить права ${mode.toString(8)} на ${filePath}: ` +
        `${error?.code ?? error?.message} (права выставлены при создании)`,
    );
  }
}

function sha256File(filePath) {
  const hash = createHash('sha256');
  let fd;
  try {
    fd = openSync(filePath, 'r');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    for (;;) {
      const read = readSync(fd, buffer, 0, buffer.length, null);
      if (read <= 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } catch (error) {
    throw new BackupError(
      `не удалось прочитать архив для SHA-256: ${error?.code ?? error?.message}`,
    );
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return hash.digest('hex');
}

// ── lock ────────────────────────────────────────────────────────────────────

function acquireLock(lockPath) {
  try {
    mkdirSync(lockPath, { mode: DIR_MODE });
  } catch (error) {
    if (error?.code === 'EEXIST') {
      throw new BackupError(
        `бэкап уже идёт: ${lockPath} (если процесс не запущен, удалите каталог lock вручную)`,
      );
    }
    throw new BackupError(
      `не удалось создать lock ${lockPath}: ${error?.code ?? error?.message}`,
    );
  }
}

function releaseLock(lockPath) {
  try {
    rmdirSync(lockPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      note(
        `не удалось снять lock ${lockPath}: ${error?.code ?? error?.message}`,
      );
    }
  }
}

function prepareOutDir(outDir) {
  try {
    if (!existsSync(outDir)) {
      mkdirSync(outDir, { recursive: true, mode: DIR_MODE });
    }
  } catch (error) {
    throw new BackupError(
      `не удалось создать каталог архивов ${outDir}: ${error?.code ?? error?.message}`,
    );
  }
  let stat;
  try {
    stat = statSync(outDir);
  } catch (error) {
    throw new BackupError(
      `не удалось открыть каталог архивов ${outDir}: ${error?.code ?? error?.message}`,
    );
  }
  if (!stat.isDirectory()) {
    throw new BackupError(
      `каталог архивов указывает на файл, а не на каталог: ${outDir}`,
    );
  }
  chmodOptional(outDir, DIR_MODE);
}

// ── ротация ─────────────────────────────────────────────────────────────────

function listOwnArchives(outDir) {
  if (!existsSync(outDir)) return [];
  let entries;
  try {
    entries = readdirSync(outDir, { withFileTypes: true });
  } catch (error) {
    throw new BackupError(
      `не удалось прочитать каталог архивов ${outDir}: ${error?.code ?? error?.message}`,
    );
  }
  const result = [];
  for (const entry of entries) {
    if (!entry.isFile() || !ARCHIVE_RE.test(entry.name)) continue;
    const file = path.join(outDir, entry.name);
    try {
      result.push({ file, name: entry.name, mtimeMs: statSync(file).mtimeMs });
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        throw new BackupError(
          `не удалось прочитать ${file}: ${error?.code ?? error?.message}`,
        );
      }
    }
  }
  return result;
}

/** Свежие сверху; при равном mtime — по имени (лексикографически больше = новее). */
function compareNewestFirst(left, right) {
  if (right.mtimeMs !== left.mtimeMs) return right.mtimeMs - left.mtimeMs;
  if (left.name === right.name) return 0;
  return left.name < right.name ? 1 : -1;
}

function rotate(outDir, keep, currentArchive) {
  const currentName = path.basename(currentArchive);
  const candidates = listOwnArchives(outDir)
    .filter((item) => item.name !== currentName)
    .sort(compareNewestFirst);
  // Только что созданный архив защищён: из старых оставляем keep − 1.
  const keepOld = Math.max(0, keep - 1);
  const removed = candidates.slice(keepOld);

  for (const item of removed) {
    try {
      unlinkSync(item.file);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        throw new BackupError(
          `не удалось удалить старый архив ${item.file}: ` +
            `${error?.code ?? error?.message} (новый архив: ${currentArchive})`,
        );
      }
    }
    const sidecar = `${item.file}${SIDECAR_SUFFIX}`;
    try {
      unlinkSync(sidecar);
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        throw new BackupError(
          `не удалось удалить старый sidecar ${sidecar}: ` +
            `${error?.code ?? error?.message} (новый архив: ${currentArchive})`,
        );
      }
    }
  }

  return removed;
}

// ── сценарии: dry-run и реальный бэкап ──────────────────────────────────────

function runDryRun(ctx) {
  const stamp = stampForFile(new Date());
  const archivePath = pickArchivePath(ctx.outDir, stamp);
  const existing = listOwnArchives(ctx.outDir).sort(compareNewestFirst);
  const plannedRemoval = existing.slice(Math.max(0, ctx.keep - 1));
  const outExists = existsSync(ctx.outDir);
  const lockPath = path.join(ctx.outDir, LOCK_NAME);

  step('DRY-RUN: только план, файлы не создаются и не изменяются');
  dim(`  data-dir: ${ctx.dataDir}`);
  dim(
    `  out: ${ctx.outDir} ${
      outExists ? '(существует; права будут 700)' : '(будет создан, 700)'
    }`,
  );
  dim(`  архив: ${archivePath} (0600)`);
  dim(`  checksum: ${sidecarPathOf(archivePath)} (0600)`);
  dim(`  lock: ${lockPath} (на время копирования)`);
  dim(
    '  tar: tar -czf <архив>.partial -C <data-dir> . → tar -tzf → переименование',
  );
  ok(
    `пользователей: ${ctx.stats.users}, листов: ${ctx.stats.sheets}, ` +
      `столов: ${ctx.stats.parties}, храню: ${ctx.keep}`,
  );
  if (plannedRemoval.length > 0) {
    dim(`  будет удалено старых архивов: ${plannedRemoval.length}`);
    for (const item of plannedRemoval) {
      dim(`    - ${item.name} (+ ${SIDECAR_SUFFIX})`);
    }
  } else {
    dim('  будет удалено старых архивов: 0');
  }
  if (existsSync(lockPath)) {
    note(
      `lock уже существует: ${lockPath} — реальный запуск завершится ошибкой ` +
        '«бэкап уже идёт» (если процесс не запущен, удалите каталог lock вручную)',
    );
  }
  dim('  размер: будет известен после создания архива');
  note(SECRETS_WARNING);
  return 0;
}

function sidecarPathOf(archivePath) {
  return `${archivePath}${SIDECAR_SUFFIX}`;
}

function runBackup(ctx) {
  prepareOutDir(ctx.outDir);
  const lockPath = path.join(ctx.outDir, LOCK_NAME);
  acquireLock(lockPath);
  try {
    const archivePath = pickArchivePath(ctx.outDir, stampForFile(new Date()));
    step(`архивирую ${ctx.dataDir} → ${archivePath}`);
    const archive = writeArchiveAt(ctx, archivePath);
    const removed = rotate(ctx.outDir, ctx.keep, archive.archivePath);

    ok(`архив: ${archive.archivePath}`);
    ok(`размер: ${humanSize(archive.bytes)} (${archive.bytes} байт)`);
    ok(`sha256: ${archive.hash}  ${path.basename(archive.archivePath)}`);
    dim(`  checksum: ${archive.sidecarPath}`);
    ok(
      `пользователей: ${ctx.stats.users}, листов: ${ctx.stats.sheets}, ` +
        `столов: ${ctx.stats.parties}, храню: ${ctx.keep}`,
    );
    if (removed.length > 0) {
      ok(`ротация: удалено старых архивов: ${removed.length}`);
      for (const item of removed) {
        dim(`    - ${item.name} (+ ${SIDECAR_SUFFIX})`);
      }
    } else {
      dim('  ротация: удалено старых архивов: 0');
    }
    note(SECRETS_WARNING);
    return 0;
  } finally {
    releaseLock(lockPath);
  }
}

function writeArchiveAt(ctx, archivePath) {
  const partialPath = `${archivePath}${PARTIAL_SUFFIX}`;
  const sidecarPath = sidecarPathOf(archivePath);
  const sidecarPartialPath = `${sidecarPath}${PARTIAL_SUFFIX}`;

  let partialCreated = false;
  let sidecarPartialCreated = false;
  let archiveRenamed = false;
  let sidecarRenamed = false;

  try {
    // Файл создаём сразу с 0600: архив с секретами не должен ни секунды
    // лежать доступным другим; tar открывает существующий файл и пишет в него.
    createExclusiveFile(partialPath, FILE_MODE);
    partialCreated = true;

    runTarCreate(ctx.dataDir, partialPath);
    verifyTar(partialPath);
    chmodOptional(partialPath, FILE_MODE);

    const hash = sha256File(partialPath);
    const bytes = statSync(partialPath).size;
    const sidecarText = `${hash}  ${path.basename(archivePath)}\n`;

    writeExclusiveFile(sidecarPartialPath, sidecarText, FILE_MODE);
    sidecarPartialCreated = true;
    chmodOptional(sidecarPartialPath, FILE_MODE);

    renameSync(partialPath, archivePath);
    partialCreated = false;
    archiveRenamed = true;
    chmodOptional(archivePath, FILE_MODE);

    renameSync(sidecarPartialPath, sidecarPath);
    sidecarPartialCreated = false;
    sidecarRenamed = true;
    chmodOptional(sidecarPath, FILE_MODE);

    return { archivePath, sidecarPath, hash, bytes };
  } catch (error) {
    if (partialCreated) unlinkQuiet(partialPath);
    if (sidecarPartialCreated) unlinkQuiet(sidecarPartialPath);
    // Не оставляем «половину» пары: архив без sidecar (или наоборот).
    if (archiveRenamed && !sidecarRenamed) unlinkQuiet(archivePath);
    if (sidecarRenamed && !archiveRenamed) unlinkQuiet(sidecarPath);
    throw error;
  }
}

// ── main ────────────────────────────────────────────────────────────────────

function main(argv) {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      process.stdout.write(usage());
      return 0;
    }

    const keep = resolveKeep(options);
    const dataDir = path.resolve(
      options.dataDir ?? envValue('DCS_DATA_DIR') ?? './data',
    );
    const outDir = path.resolve(
      options.outDir ?? envValue('DCS_BACKUP_DIR') ?? './backups',
    );

    ensureDataDir(dataDir);
    ensureOutDirIsNotFile(outDir);

    const dataReal = realpathSync(dataDir);
    const outCanonical = canonicalPath(outDir);
    if (isInside(dataReal, outCanonical)) {
      throw new BackupError(
        `каталог архивов не должен лежать внутри data-dir: ${outDir} ` +
          `(data-dir: ${dataDir})`,
      );
    }

    ensureTar();
    const stats = collectStats(dataDir);
    const ctx = { dataDir, outDir, keep, stats };
    return options.dryRun ? runDryRun(ctx) : runBackup(ctx);
  } catch (error) {
    if (error instanceof CliError || error instanceof BackupError) {
      fail(error.message);
      return 1;
    }
    fail(`непредвиденная ошибка: ${error?.message ?? String(error)}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
