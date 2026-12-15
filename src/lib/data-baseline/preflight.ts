import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { getDataDir } from '@/lib/storage';

import {
  DATA_UPGRADE_APPLY,
  DATA_UPGRADE_ARCHIVE_APPLY,
  DATA_UPGRADE_ARCHIVE_DRY_RUN,
  DATA_UPGRADE_DRY_RUN,
  getDataBaselineVersions,
  type DataBaselineVersions,
} from './versions';

/**
 * ─── LANDMARK: DATA BASELINE PREFLIGHT ─────────────────────────────────────
 * Стартовая проверка: каждый файл данных в рабочем и восстанавливаемом
 * (`.trash`) дереве должен быть на текущей версии схемы. Старый файл нельзя
 * молча отдать рантайму: сцена/стол v1 ушли бы в карантин при первом чтении,
 * а профиль/лист — остались бы нечитаемыми. Поэтому preflight вызывается
 * после захвата `.instance.lock` и до maintenance (нормализации, уборки,
 * карантина), а при нарушении старт прерывается списком файлов и командой
 * офлайн-скрипта.
 *
 * Проверка только читает данные: ничего не создаёт, не переписывает и не
 * карантинит. Обход намеренно узкий — только объекты схемы данных:
 *   users/<uid>/{user.json,characters,archive,trash}
 *   .trash/users/<shadow>/{user.json,characters,archive,trash}
 *   parties/<id>/{party.json,scenes}
 *   .trash/parties/<shadow>/{party.json,scenes}
 * Всё остальное (`.bak`, `history/`, `.quarantine/`, `mail/`, `shares.json`,
 * `index/`, `settings/`, секреты, `.state/`, `*.tmp`, `*.meta.json`, docs и
 * именные приглашения, которые остаются v1) не проверяется и не упоминается.
 *
 * Отдельного корневого маркера нет: пустой/новый data-dir без users/parties
 * проходит проверку, а версии живут в самих файлах.
 */
export type DataBaselineKind = 'profile' | 'character' | 'scene' | 'party';

export type DataBaselineViolationReason =
  | 'older'
  | 'newer'
  | 'missing_version'
  | 'invalid_version'
  | 'missing_system_id'
  | 'unknown_system'
  | 'unreadable';

export interface DataBaselineViolation {
  /** Путь относительно data-dir, всегда с `/`. */
  readonly path: string;
  readonly kind: DataBaselineKind;
  readonly reason: DataBaselineViolationReason;
  /** Целая числовая версия; `null` — отсутствует или нечисловая. */
  readonly version: number | null;
  /** Ожидаемая версия baseline; `null` — плагин не определён. */
  readonly expected: number | null;
  /** Безопасное описание отсутствующей/нечисловой версии для сообщения. */
  readonly versionText?: string;
  /** `systemId` листа, если он строкой (для сообщений об ошибках). */
  readonly systemId?: string;
  /** Причина, по которой файл не разобрался (без содержимого файла). */
  readonly detail?: string;
}

export interface DataBaselineChecked {
  profiles: number;
  characters: number;
  scenes: number;
  parties: number;
}

export interface DataBaselineReport {
  readonly dataDir: string;
  readonly versions: DataBaselineVersions;
  readonly checked: DataBaselineChecked;
  readonly violations: readonly DataBaselineViolation[];
  readonly ok: boolean;
}

export interface DataBaselinePreflightOptions {
  /** По умолчанию — `getDataDir()` (`DCS_DATA_DIR` или `<cwd>/data`). */
  dataDir?: string;
}

interface PreflightContext {
  dataDir: string;
  versions: DataBaselineVersions;
  checked: DataBaselineChecked;
  violations: DataBaselineViolation[];
}

type LoadResult =
  | { status: 'ok'; record: Record<string, unknown> }
  | { status: 'missing' }
  | { status: 'unreadable'; detail: string };

interface VersionInfo {
  value: number | null;
  text?: string;
  reason: 'ok' | 'missing_version' | 'invalid_version';
}

const KIND_LABELS: Record<DataBaselineKind, string> = {
  profile: 'профиль',
  character: 'лист',
  scene: 'сцена',
  party: 'стол',
};

/** Каталоги листов внутри пользователя (включая тень аккаунта). */
const SHEET_DIRS = ['characters', 'archive', 'trash'] as const;

/** `v`/`schemaVersion` как есть: только целое число считается версией. */
function inspectVersion(raw: unknown): VersionInfo {
  if (raw === undefined || raw === null) {
    return { value: null, text: 'отсутствует', reason: 'missing_version' };
  }
  if (typeof raw === 'number') {
    if (Number.isInteger(raw)) return { value: raw, reason: 'ok' };
    return { value: null, text: `нецелая (${raw})`, reason: 'invalid_version' };
  }
  // Значение из файла не печатаем: в повреждённой записи им может оказаться
  // что угодно (вплоть до секрета), а оператору достаточно типа и пути.
  if (typeof raw === 'string') {
    return {
      value: null,
      text: 'нечисловая (строка)',
      reason: 'invalid_version',
    };
  }
  if (typeof raw === 'boolean') {
    return {
      value: null,
      text: 'нечисловая (логическое)',
      reason: 'invalid_version',
    };
  }
  return { value: null, text: 'нечисловая', reason: 'invalid_version' };
}

function versionViolation(
  relativePath: string,
  kind: DataBaselineKind,
  rawVersion: unknown,
  expected: number,
  systemId?: string,
): DataBaselineViolation | null {
  const info = inspectVersion(rawVersion);
  const base = {
    path: relativePath,
    kind,
    version: info.value,
    expected,
    ...(info.text !== undefined ? { versionText: info.text } : {}),
    ...(systemId !== undefined ? { systemId } : {}),
  };
  if (info.value === null) {
    return {
      ...base,
      reason:
        info.reason === 'missing_version'
          ? 'missing_version'
          : 'invalid_version',
    };
  }
  if (info.value < expected) return { ...base, reason: 'older' };
  if (info.value > expected) return { ...base, reason: 'newer' };
  return null;
}

function unreadableViolation(
  relativePath: string,
  kind: DataBaselineKind,
  expected: number | null,
  detail: string,
): DataBaselineViolation {
  return {
    path: relativePath,
    kind,
    reason: 'unreadable',
    version: null,
    expected,
    detail,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dataPath(dataDir: string, relativePath: string): string {
  return path.join(dataDir, ...relativePath.split('/'));
}

/**
 * Прочитать JSON-объект файла. Отсутствие файла — не ошибка: `user.json` или
 * `party.json` может не быть в полупустом каталоге; битый/нечитаемый файл —
 * нарушение (его нельзя доказать на baseline и нельзя преобразовать).
 */
async function loadJsonRecord(
  ctx: PreflightContext,
  relativePath: string,
): Promise<LoadResult> {
  let raw: string;
  try {
    raw = await fs.readFile(dataPath(ctx.dataDir, relativePath), 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return { status: 'missing' };
    return { status: 'unreadable', detail: code ?? 'ошибка чтения' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: 'unreadable', detail: 'не JSON' };
  }
  if (!isRecord(parsed)) {
    return { status: 'unreadable', detail: 'JSON не объект' };
  }
  return { status: 'ok', record: parsed };
}

async function checkProfile(
  ctx: PreflightContext,
  relativePath: string,
): Promise<void> {
  const expected = ctx.versions.profile;
  const loaded = await loadJsonRecord(ctx, relativePath);
  if (loaded.status === 'missing') return;
  ctx.checked.profiles += 1;
  if (loaded.status === 'unreadable') {
    ctx.violations.push(
      unreadableViolation(relativePath, 'profile', expected, loaded.detail),
    );
    return;
  }
  const violation = versionViolation(
    relativePath,
    'profile',
    loaded.record.schemaVersion,
    expected,
  );
  if (violation) ctx.violations.push(violation);
}

async function checkCharacter(
  ctx: PreflightContext,
  relativePath: string,
): Promise<void> {
  const loaded = await loadJsonRecord(ctx, relativePath);
  if (loaded.status === 'missing') return;
  ctx.checked.characters += 1;
  if (loaded.status === 'unreadable') {
    // Плагин неизвестен, пока файл не разобран: ожидаемую версию не назвать.
    ctx.violations.push(
      unreadableViolation(relativePath, 'character', null, loaded.detail),
    );
    return;
  }

  const rawSystemId = loaded.record.systemId;
  const rawVersion = loaded.record.schemaVersion;
  if (typeof rawSystemId !== 'string' || rawSystemId.trim() === '') {
    const info = inspectVersion(rawVersion);
    ctx.violations.push({
      path: relativePath,
      kind: 'character',
      reason: 'missing_system_id',
      version: info.value,
      expected: null,
      ...(info.value === null && info.text ? { versionText: info.text } : {}),
    });
    return;
  }

  if (
    !Object.prototype.hasOwnProperty.call(ctx.versions.characters, rawSystemId)
  ) {
    const info = inspectVersion(rawVersion);
    ctx.violations.push({
      path: relativePath,
      kind: 'character',
      reason: 'unknown_system',
      version: info.value,
      expected: null,
      systemId: rawSystemId,
      ...(info.value === null && info.text ? { versionText: info.text } : {}),
    });
    return;
  }

  const expected = ctx.versions.characters[rawSystemId];
  const violation = versionViolation(
    relativePath,
    'character',
    rawVersion,
    expected,
    rawSystemId,
  );
  if (violation) ctx.violations.push(violation);
}

async function checkParty(
  ctx: PreflightContext,
  relativePath: string,
): Promise<void> {
  const expected = ctx.versions.party;
  const loaded = await loadJsonRecord(ctx, relativePath);
  if (loaded.status === 'missing') return;
  ctx.checked.parties += 1;
  if (loaded.status === 'unreadable') {
    ctx.violations.push(
      unreadableViolation(relativePath, 'party', expected, loaded.detail),
    );
    return;
  }
  const violation = versionViolation(
    relativePath,
    'party',
    loaded.record.v,
    expected,
  );
  if (violation) ctx.violations.push(violation);
}

async function checkScene(
  ctx: PreflightContext,
  relativePath: string,
): Promise<void> {
  const expected = ctx.versions.scene;
  const loaded = await loadJsonRecord(ctx, relativePath);
  if (loaded.status === 'missing') return;
  ctx.checked.scenes += 1;
  if (loaded.status === 'unreadable') {
    ctx.violations.push(
      unreadableViolation(relativePath, 'scene', expected, loaded.detail),
    );
    return;
  }
  const violation = versionViolation(
    relativePath,
    'scene',
    loaded.record.v,
    expected,
  );
  if (violation) ctx.violations.push(violation);
}

/**
 * Служебные/временные файлы в каталогах данных: `*.meta.json` — метаданные
 * корзины, `*.tmp`/`*.bak` (в т.ч. `x.bak.json`) — незавершённая запись или
 * архивная копия. `meta.json` в тени аккаунта/стола тоже не объект схемы.
 */
function isDataJsonFile(name: string): boolean {
  if (!name.endsWith('.json')) return false;
  if (name === 'meta.json' || name.endsWith('.meta.json')) return false;
  if (name.includes('.bak.') || name.includes('.tmp.')) return false;
  return true;
}

/** Каталоги-копии (`<id>.bak`, `<id>.tmp`) — тоже не объекты схемы. */
function isIgnoredDirectoryName(name: string): boolean {
  return name.endsWith('.bak') || name.endsWith('.tmp');
}

function compareNames(a: Dirent, b: Dirent): number {
  return a.name.localeCompare(b.name, 'en');
}

async function readDir(dir: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    // Нет каталога/это не каталог — проверять нечего. Остальные ошибки
    // (например, EACCES) не глотаем: без чтения нельзя подтвердить baseline.
    if (code === 'ENOENT' || code === 'ENOTDIR') return [];
    throw error;
  }
}

async function listDirectories(dir: string): Promise<Dirent[]> {
  return (await readDir(dir))
    .filter(
      (entry) => entry.isDirectory() && !isIgnoredDirectoryName(entry.name),
    )
    .sort(compareNames);
}

async function listDataFiles(dir: string): Promise<Dirent[]> {
  return (await readDir(dir))
    .filter((entry) => entry.isFile() && isDataJsonFile(entry.name))
    .sort(compareNames);
}

async function scanUsers(
  ctx: PreflightContext,
  rootDir: string,
  relativeRoot: string,
): Promise<void> {
  for (const userEntry of await listDirectories(rootDir)) {
    const base = path.posix.join(relativeRoot, userEntry.name);
    await checkProfile(ctx, `${base}/user.json`);
    for (const dirName of SHEET_DIRS) {
      const files = await listDataFiles(
        path.join(rootDir, userEntry.name, dirName),
      );
      for (const fileEntry of files) {
        await checkCharacter(ctx, `${base}/${dirName}/${fileEntry.name}`);
      }
    }
  }
}

async function scanParties(
  ctx: PreflightContext,
  rootDir: string,
  relativeRoot: string,
): Promise<void> {
  for (const partyEntry of await listDirectories(rootDir)) {
    const base = path.posix.join(relativeRoot, partyEntry.name);
    await checkParty(ctx, `${base}/party.json`);
    const scenes = await listDataFiles(
      path.join(rootDir, partyEntry.name, 'scenes'),
    );
    for (const sceneEntry of scenes) {
      await checkScene(ctx, `${base}/scenes/${sceneEntry.name}`);
    }
  }
}

/**
 * Проверить data-dir и вернуть отчёт (не бросает на нарушения версий).
 * Ошибки чтения каталогов (кроме отсутствия) пробрасываются: нельзя
 * подтвердить baseline, если дерево не читается.
 */
export async function runDataPreflight(
  options: DataBaselinePreflightOptions = {},
): Promise<DataBaselineReport> {
  const dataDir = options.dataDir
    ? path.resolve(options.dataDir)
    : getDataDir();
  const versions = getDataBaselineVersions();
  const ctx: PreflightContext = {
    dataDir,
    versions,
    checked: { profiles: 0, characters: 0, scenes: 0, parties: 0 },
    violations: [],
  };

  await scanUsers(ctx, path.join(dataDir, 'users'), 'users');
  await scanUsers(ctx, path.join(dataDir, '.trash', 'users'), '.trash/users');
  await scanParties(ctx, path.join(dataDir, 'parties'), 'parties');
  await scanParties(
    ctx,
    path.join(dataDir, '.trash', 'parties'),
    '.trash/parties',
  );

  ctx.violations.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  return {
    dataDir,
    versions,
    checked: ctx.checked,
    violations: ctx.violations,
    ok: ctx.violations.length === 0,
  };
}

function versionPhrase(violation: DataBaselineViolation): string | null {
  if (violation.version !== null) return `версия ${violation.version}`;
  if (violation.versionText) return `версия ${violation.versionText}`;
  return null;
}

function formatViolation(
  violation: DataBaselineViolation,
  versions: DataBaselineVersions,
): string {
  const label = KIND_LABELS[violation.kind];
  const suffix =
    violation.kind === 'character' &&
    violation.systemId &&
    violation.reason !== 'unknown_system'
      ? ` (${violation.systemId})`
      : '';
  const subject = `${label}${suffix}`;
  const version = versionPhrase(violation);

  switch (violation.reason) {
    case 'unreadable':
      return `${subject}: файл не читается как JSON-объект${
        violation.detail ? ` (${violation.detail})` : ''
      }`;
    case 'missing_system_id':
      return `${subject}: systemId отсутствует — плагин не определить${
        version ? `; ${version}` : ''
      }`;
    case 'unknown_system': {
      const known = Object.keys(versions.characters).join(', ') || 'нет';
      const rawId = violation.systemId ?? '';
      // JSON.stringify экранирует переводы строк/управляющие символы, длина
      // ограничена: повреждённое поле не должно раздувать лог.
      const shownId = JSON.stringify(
        rawId.length > 80 ? `${rawId.slice(0, 80)}…` : rawId,
      );
      return `${subject}: неизвестный systemId ${shownId} — плагин не установлен${
        version ? `; ${version}` : ''
      }; поддерживаемые: ${known}`;
    }
    case 'missing_version':
    case 'invalid_version':
      return `${subject}: ${version ?? 'версия отсутствует'}, требуется ${
        violation.expected
      }`;
    case 'older': {
      // Старую сцену рантайм уже не читает: конвертер живёт только в
      // офлайн-скрипте, поэтому оператору важно увидеть это в списке.
      const note =
        violation.kind === 'scene'
          ? '; старую сцену преобразует только офлайн-скрипт'
          : '';
      return `${subject}: ${version ?? 'версия отсутствует'}, требуется ${
        violation.expected
      } (ниже минимума${note})`;
    }
    case 'newer':
      return `${subject}: ${version ?? 'версия отсутствует'}, требуется ${
        violation.expected
      } (новее поддерживаемой)`;
  }
}

/** Сообщение оператору: список файлов/типов/версий и команды скрипта. */
export function formatDataBaselineError(report: DataBaselineReport): string {
  const lines = [
    `[dcs] preflight: данные в каталоге ${report.dataDir} не соответствуют текущей версии схемы — несовместимых файлов: ${report.violations.length}.`,
    'Сервер с такими данными не запускается; файлы не изменялись.',
    'Проверьте данные без записи:',
    `  в архиве: ${DATA_UPGRADE_ARCHIVE_DRY_RUN}`,
    `  из репозитория: ${DATA_UPGRADE_DRY_RUN}`,
    'После проверки отчёта примените изменения:',
    `  в архиве: ${DATA_UPGRADE_ARCHIVE_APPLY}`,
    `  из репозитория: ${DATA_UPGRADE_APPLY}`,
    '',
    'Несовместимые файлы:',
  ];
  for (const violation of report.violations) {
    lines.push(
      `  - ${violation.path}: ${formatViolation(violation, report.versions)}`,
    );
  }
  return lines.join('\n');
}

/** Старт с неподготовленным data-dir: сообщение уже готово к печати. */
export class DataBaselineError extends Error {
  readonly report: DataBaselineReport;

  constructor(report: DataBaselineReport) {
    super(formatDataBaselineError(report));
    this.name = 'DataBaselineError';
    this.report = report;
  }
}

/**
 * Бросить `DataBaselineError`, если хотя бы один файл не на текущей версии.
 * Вызывающий (startup) обязан не глотать ошибку и не начинать maintenance.
 */
export async function assertDataBaseline(
  options: DataBaselinePreflightOptions = {},
): Promise<DataBaselineReport> {
  const report = await runDataPreflight(options);
  if (!report.ok) throw new DataBaselineError(report);
  return report;
}
