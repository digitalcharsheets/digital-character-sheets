/**
 * ─── LANDMARK: L1 RUNTIME KITS ──────────────────────────────────────────────
 * L1-комплект — тот же JS-payload, что и L0-архив, плюс приватный Node.js и
 * обёртки запуска. Здесь живут две вещи:
 *
 *   1. `ensureRuntime(target)` — скачать официальный архив Node.js из
 *      `scripts/runtime.json`, сверить SHA-256, распаковать в кэш и вернуть
 *      путь к бинарю. Кэш переживает пересборки: `.cache/runtime` рядом с
 *      репозиторием или `RUNTIME_CACHE` (в CI — кэшируемый каталог).
 *   2. `buildKits()` — для каждого target скопировать L0-stage (без `.git` и
 *      `data`), добавить `runtime/`, перевести `start.cmd` в CRLF, дописать
 *      раздел Node.js в `NOTICE` и упаковать: win/mac — zip с Unix-режимами
 *      (`0755` у исполняемых), Linux — tar.gz.
 *
 * Сборка идёт на Linux и не требует Windows/macOS: рантайм — официальные
 * архивы nodejs.org с зафиксированным SHA-256, упаковка — `python3`/`zip` и
 * `tar`. L0-stage не мутируется: все изменения делаются в копии комплекта.
 *
 * SHA-256 рантайма — граница доверия: без совпадения архив не распаковывается
 * и не попадает в комплект. Версия, URL и хэш пишутся в `runtime/README.txt`
 * каждого комплекта, упоминание Node.js — в `NOTICE` и `runtime/LICENSE`.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Корень репозитория: `scripts/release/runtime.mjs` → `../..`. */
export const DEFAULT_ROOT = resolve(HERE, '../..');

/** Манифест рантайма относительно корня репозитория. */
export const RUNTIME_MANIFEST_FILE = 'scripts/runtime.json';

/** Кэш по умолчанию, если не задан `cacheDir` и `RUNTIME_CACHE`. */
export const DEFAULT_RUNTIME_CACHE = join('.cache', 'runtime');

/** Заголовок раздела Node.js в `NOTICE`; по нему же ловится дубль. */
export const NODE_NOTICE_HEADING = 'Node.js runtime';

/** Файл-отметка в каталоге распакованного рантайма (кэш, не комплект). */
const RUNTIME_STAMP_FILE = 'runtime.stamp.json';

const TARGET_RE = /^(win|mac|linux)-(x64|arm64)$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const ARCHIVE_RE =
  /^node-v(\d+\.\d+\.\d+)-(win|darwin|linux)-(x64|arm64)\.(zip|tar\.gz|tar\.xz)$/;
const DOWNLOAD_TIMEOUT_MS = 300_000;
const TOOL_TIMEOUT_MS = 180_000;
const PACK_TIMEOUT_MS = 600_000;

/** Обязательные файлы L0-stage: без них комплект заведомо неполон. */
const REQUIRED_STAGE_FILES = [
  'server.js',
  'package.json',
  'start.js',
  'launcher.mjs',
  'start.cmd',
  'start.command',
  'start.sh',
  'NOTICE',
];

/** Верхнеуровневые каталоги stage, которые не попадают в комплект. */
const SKIPPED_STAGE_ENTRIES = new Set(['.git', 'data']);

/** Ошибка сборки/подготовки рантайма с понятным текстом для release.mjs. */
export class RuntimeError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'RuntimeError';
  }
}

/** @param {unknown} error */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/** @param {string} text */
function trimOutput(text, limit = 600) {
  const value = String(text ?? '').trim();
  return value.length > limit ? `…${value.slice(-limit)}` : value;
}

/**
 * Запустить внешний инструмент, не печатая его вывод в консоль.
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd?: string, timeoutMs?: number }} [options]
 */
function runTool(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    timeout: options.timeoutMs ?? TOOL_TIMEOUT_MS,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  const missing = result.error?.code === 'ENOENT';
  return {
    ok: !result.error && result.status === 0,
    missing,
    status: result.status,
    signal: result.signal,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error,
  };
}

/** Имя каталога внутри архива Node.js: `node-v<ver>-<platform>-<arch>`. */
function archiveRootOf(archive) {
  return String(archive).replace(/\.(?:zip|tar\.gz|tar\.xz)$/, '');
}

/** ОС Node.js для target: `win` | `darwin` | `linux`. */
function nodePlatformOf(target) {
  if (target.startsWith('win-')) return 'win';
  if (target.startsWith('mac-')) return 'darwin';
  return 'linux';
}

/** Формат упаковки комплекта: win/mac — zip, Linux — tar.gz. */
function packageFormatOf(target) {
  return target.startsWith('linux-') ? 'tar.gz' : 'zip';
}

/** Путь node внутри комплекта: `runtime/node` или `runtime/node.exe`. */
function kitRuntimePathOf(target) {
  return target.startsWith('win-') ? 'runtime/node.exe' : 'runtime/node';
}

/**
 * Проверить манифест `scripts/runtime.json` и вернуть нормализованную копию.
 *
 * Манифест — часть границы доверия: без версии, https-базы, известного
 * target, архива ровно под этот target и 64-hex SHA-256 сборка не начнётся.
 * `nodePath` обязан указывать на `node`/`node.exe` внутри архива: иначе
 * `ensureRuntime` распакует не тот файл.
 *
 * @param {unknown} input
 */
export function validateRuntimeManifest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RuntimeError('runtime.json: ожидается объект');
  }
  const raw = /** @type {Record<string, any>} */ (input);
  const version = typeof raw.version === 'string' ? raw.version.trim() : '';
  if (!VERSION_RE.test(version)) {
    throw new RuntimeError(
      `runtime.json: version="${String(raw.version ?? '')}" — нужна версия вида 24.24.0`,
    );
  }

  let base;
  try {
    base = new URL(String(raw.base ?? ''));
  } catch {
    throw new RuntimeError(
      `runtime.json: base="${String(raw.base ?? '')}" — нужен https-URL каталога dist nodejs.org`,
    );
  }
  if (base.protocol !== 'https:') {
    throw new RuntimeError(
      `runtime.json: base="${base.href}" — нужен https (архивы рантайма качаются только по HTTPS)`,
    );
  }
  const normalizedBase = base.href.replace(/\/+$/, '');

  if (
    !raw.targets ||
    typeof raw.targets !== 'object' ||
    Array.isArray(raw.targets)
  ) {
    throw new RuntimeError('runtime.json: targets должен быть объектом');
  }
  const targetNames = Object.keys(raw.targets);
  if (targetNames.length === 0) {
    throw new RuntimeError(
      'runtime.json: targets пуст — нужен хотя бы один target',
    );
  }

  /** @type {Record<string, { archive: string, sha256: string, nodePath: string }>} */
  const targets = {};
  for (const target of targetNames) {
    if (!TARGET_RE.test(target)) {
      throw new RuntimeError(
        `runtime.json: target "${target}" не поддерживается (ожидается win-x64, mac-arm64, linux-x64)`,
      );
    }
    const entry = raw.targets[target];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new RuntimeError(
        `runtime.json: targets["${target}"] должен быть объектом`,
      );
    }
    const archive =
      typeof entry.archive === 'string' ? entry.archive.trim() : '';
    if (!archive || archive !== basename(archive)) {
      throw new RuntimeError(
        `runtime.json: targets["${target}"].archive="${String(entry.archive ?? '')}" — нужно имя архива без пути`,
      );
    }
    const match = ARCHIVE_RE.exec(archive);
    const expectedPlatform = nodePlatformOf(target);
    const [, archiveVersion, archivePlatform, archiveArch, extension] =
      match ?? [];
    if (
      !match ||
      archiveVersion !== version ||
      archivePlatform !== expectedPlatform ||
      archiveArch !== target.split('-')[1] ||
      (expectedPlatform === 'win') !== (extension === 'zip')
    ) {
      throw new RuntimeError(
        `runtime.json: targets["${target}"].archive="${archive}" не соответствует ` +
          `target/версии (ожидается node-v${version}-${expectedPlatform}-${target.split('-')[1]}.` +
          `${expectedPlatform === 'win' ? 'zip' : 'tar.*'})`,
      );
    }
    const sha256 = typeof entry.sha256 === 'string' ? entry.sha256.trim() : '';
    if (!SHA256_RE.test(sha256)) {
      throw new RuntimeError(
        `runtime.json: targets["${target}"].sha256 должен быть 64 hex-символами`,
      );
    }
    const archiveRoot = archiveRootOf(archive);
    const expectedNodePath =
      expectedPlatform === 'win'
        ? `${archiveRoot}/node.exe`
        : `${archiveRoot}/bin/node`;
    const nodePath =
      typeof entry.nodePath === 'string' ? entry.nodePath.trim() : '';
    if (nodePath !== expectedNodePath) {
      throw new RuntimeError(
        `runtime.json: targets["${target}"].nodePath="${nodePath}" — ожидается "${expectedNodePath}"`,
      );
    }
    targets[target] = Object.freeze({ archive, sha256, nodePath });
  }

  return Object.freeze({
    version,
    base: normalizedBase,
    targets: Object.freeze(targets),
  });
}

/**
 * Прочитать и проверить `scripts/runtime.json`.
 * @param {string} [root]
 */
export function loadRuntimeManifest(root = DEFAULT_ROOT) {
  const file = join(root, RUNTIME_MANIFEST_FILE);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    throw new RuntimeError(
      `не удалось прочитать ${RUNTIME_MANIFEST_FILE}: ${errorMessage(error)}`,
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new RuntimeError(
      `${RUNTIME_MANIFEST_FILE}: некорректный JSON (${errorMessage(error)})`,
    );
  }
  return validateRuntimeManifest(parsed);
}

/** Описание target: архивы, пути и формат упаковки. */
function resolveTargetSpec(manifest, target) {
  const entry = manifest?.targets?.[target];
  if (!entry) {
    const available = Object.keys(manifest?.targets ?? {}).join(', ');
    throw new RuntimeError(
      `неизвестный target "${target}"; доступны: ${available || '(нет)'}`,
    );
  }
  const archiveRoot = archiveRootOf(entry.archive);
  return {
    target,
    ...entry,
    archiveRoot,
    archiveUrl: `${manifest.base}/v${manifest.version}/${entry.archive}`,
    licensePath: `${archiveRoot}/LICENSE`,
    runtimePath: kitRuntimePathOf(target),
    packageFormat: packageFormatOf(target),
  };
}

/**
 * URL архива Node.js для target.
 * @param {ReturnType<typeof validateRuntimeManifest>} manifest
 * @param {string} target
 */
export function runtimeArchiveUrl(manifest, target) {
  return resolveTargetSpec(manifest, target).archiveUrl;
}

/**
 * Кэш рантайма: явный `cacheDir`, затем `RUNTIME_CACHE`, затем
 * `<root>/.cache/runtime`. Относительный путь считается от cwd.
 */
function resolveCacheDir({ root, cacheDir }) {
  const configured = String(cacheDir ?? process.env.RUNTIME_CACHE ?? '').trim();
  return configured ? resolve(configured) : join(root, DEFAULT_RUNTIME_CACHE);
}

/**
 * SHA-256 файла (hex). Архивы рантайма ~30–50 МБ: читаем целиком, это
 * проще и быстрее стриминга с ручной сборкой чанков.
 * @param {string} file
 */
export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * Собрать содержимое `SHA256SUMS`: по строке `<sha256>  <basename>` на файл,
 * в переданном порядке, с завершающим переводом строки. Формат совместим с
 * `sha256sum -c`; порядок артефактов задаёт release.mjs (L0, затем комплекты).
 * @param {string[]} files
 * @param {(file: string) => string} [hashFile]
 */
export function formatSha256Sums(files, hashFile = sha256File) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new RuntimeError('formatSha256Sums: пустой список файлов');
  }
  return `${files.map((file) => `${hashFile(file)}  ${basename(file)}`).join('\n')}\n`;
}

/** Прочитать JSON-отметку распакованного рантайма; битая/чужая — null. */
function readRuntimeStamp(stampPath) {
  try {
    const parsed = JSON.parse(readFileSync(stampPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Годится ли уже распакованный рантайм: отметка совпадает, node на месте. */
function isExtractionValid({ nodePath, stampPath, spec, version }) {
  if (!existsSync(nodePath)) return false;
  const stamp = readRuntimeStamp(stampPath);
  return Boolean(
    stamp &&
    stamp.target === spec.target &&
    stamp.version === version &&
    stamp.archive === spec.archive &&
    stamp.sha256 === spec.sha256,
  );
}

/**
 * Скачать/взять из кэша архив рантайма и проверить SHA-256. Повреждённый
 * кэш-архив удаляется и скачивается заново; при несовпадении после скачивания
 * файл не сохраняется — в комплект не должен попасть непроверенный бинарь.
 */
async function ensureArchive({ archivePath, spec, target, fetchImpl, log }) {
  if (existsSync(archivePath)) {
    const cached = sha256File(archivePath);
    if (cached === spec.sha256) {
      log(`L1: ${target}: архив рантайма взят из кэша (${spec.archive})`);
      return;
    }
    log(
      `L1: ${target}: кэш-архив ${spec.archive} повреждён (SHA-256 не совпал), скачиваю заново`,
    );
    rmSync(archivePath, { force: true });
  }

  log(`L1: ${target}: скачиваю ${spec.archiveUrl}`);
  if (typeof fetchImpl !== 'function') {
    throw new RuntimeError(
      'fetch недоступен: нужен Node.js >= 18 или запуск на Node 24; ' +
        `положите ${spec.archive} в кэш ${dirname(archivePath)} вручную`,
    );
  }
  let response;
  try {
    response = await fetchImpl(spec.archiveUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch (error) {
    throw new RuntimeError(
      `не удалось скачать ${spec.archiveUrl}: ${errorMessage(error)}. ` +
        `Проверьте доступ к nodejs.org или положите ${spec.archive} в кэш ${dirname(archivePath)}`,
    );
  }
  if (!response?.ok) {
    throw new RuntimeError(
      `не удалось скачать ${spec.archiveUrl}: HTTP ${response?.status ?? '?'} ${response?.statusText ?? ''}`.trim(),
    );
  }
  let bytes;
  try {
    bytes = Buffer.from(await response.arrayBuffer());
  } catch (error) {
    throw new RuntimeError(
      `не удалось дочитать ${spec.archiveUrl}: ${errorMessage(error)}`,
    );
  }
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== spec.sha256) {
    throw new RuntimeError(
      `SHA-256 не совпал для ${spec.archive}: ожидалось ${spec.sha256}, получено ${actual}. ` +
        'Скачанный файл отброшен; проверьте целостность архива/кэш',
    );
  }
  const tempPath = `${archivePath}.${process.pid}.part`;
  try {
    writeFileSync(tempPath, bytes);
    renameSync(tempPath, archivePath);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw new RuntimeError(
      `не удалось сохранить ${spec.archive} в кэш: ${errorMessage(error)}`,
    );
  }
  log(
    `L1: ${target}: скачано ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MiB, SHA-256 совпал`,
  );
}

/** Распаковать zip: `unzip`, при его отсутствии — `python3 -m zipfile -e`. */
function extractZip(archivePath, destDir) {
  const unzip = runTool('unzip', ['-q', '-o', archivePath, '-d', destDir]);
  if (unzip.ok) return;
  if (!unzip.missing) {
    throw new RuntimeError(
      `unzip не смог распаковать ${basename(archivePath)}: ${trimOutput(unzip.stderr || unzip.stdout)}`,
    );
  }
  for (const python of ['python3', 'python']) {
    const result = runTool(python, [
      '-m',
      'zipfile',
      '-e',
      archivePath,
      destDir,
    ]);
    if (result.ok) return;
    if (!result.missing) {
      throw new RuntimeError(
        `${python} -m zipfile не смог распаковать ${basename(archivePath)}: ${trimOutput(result.stderr || result.stdout)}`,
      );
    }
  }
  throw new RuntimeError(
    `нечем распаковать ${basename(archivePath)}: нужен unzip или python3 (zipfile)`,
  );
}

/** Распаковать tar.gz/tar.xz через системный `tar -xf`. */
function extractTar(archivePath, destDir) {
  const result = runTool('tar', ['-xf', archivePath, '-C', destDir]);
  if (result.missing) {
    throw new RuntimeError(
      `нечем распаковать ${basename(archivePath)}: нужен tar`,
    );
  }
  if (!result.ok) {
    throw new RuntimeError(
      `tar не смог распаковать ${basename(archivePath)}: ${trimOutput(result.stderr || result.stdout)}`,
    );
  }
}

/**
 * Распаковать архив в `destDir` через временный каталог рядом: недописанный
 * или неполный рантайм не должен остаться под именем готового кэша.
 */
function extractRuntimeArchive({ archivePath, target, extractDir, spec, log }) {
  const tempDir = `${extractDir}.tmp-${process.pid}-${Date.now().toString(36)}`;
  rmSync(tempDir, { recursive: true, force: true });
  mkdirSync(tempDir, { recursive: true });
  try {
    if (spec.archive.endsWith('.zip')) {
      extractZip(archivePath, tempDir);
    } else {
      extractTar(archivePath, tempDir);
    }
    const unpackedNode = join(tempDir, ...spec.nodePath.split('/'));
    if (!existsSync(unpackedNode)) {
      throw new RuntimeError(
        `в архиве ${spec.archive} нет ${spec.nodePath} — неожиданная структура архива`,
      );
    }
    rmSync(extractDir, { recursive: true, force: true });
    renameSync(tempDir, extractDir);
  } catch (error) {
    rmSync(tempDir, { recursive: true, force: true });
    if (error instanceof RuntimeError) throw error;
    throw new RuntimeError(
      `не удалось распаковать ${spec.archive}: ${errorMessage(error)}`,
    );
  }
  log(`L1: ${target}: рантайм распакован в ${extractDir}`);
}

/**
 * Подготовить рантайм target: скачать (или взять из кэша), проверить SHA-256,
 * распаковать и вернуть путь к бинарю `node` (`node.exe`).
 *
 * Кэш: `<cacheDir>/<archive>` — архив, `<cacheDir>/<target>/` — распакованное
 * дерево с отметкой `runtime.stamp.json`. Готовая распаковка с совпавшей
 * отметкой переиспользуется без сети.
 *
 * @param {string} target
 * @param {{
 *   root?: string,
 *   cacheDir?: string,
 *   manifest?: ReturnType<typeof validateRuntimeManifest>,
 *   fetchImpl?: typeof fetch,
 *   log?: (message: string) => void,
 * }} [options]
 * @returns {Promise<string>} путь к node-бинарю в кэше
 */
export async function ensureRuntime(target, options = {}) {
  const {
    root = DEFAULT_ROOT,
    cacheDir,
    manifest: providedManifest,
    fetchImpl = globalThis.fetch,
    log = () => {},
  } = options;
  const manifest = providedManifest
    ? validateRuntimeManifest(providedManifest)
    : loadRuntimeManifest(root);
  const spec = resolveTargetSpec(manifest, target);
  const cache = resolveCacheDir({ root, cacheDir });
  const extractDir = join(cache, target);
  const archivePath = join(cache, spec.archive);
  const nodePath = join(extractDir, ...spec.nodePath.split('/'));
  const stampPath = join(extractDir, RUNTIME_STAMP_FILE);

  if (
    isExtractionValid({
      nodePath,
      stampPath,
      spec,
      version: manifest.version,
    })
  ) {
    log(`L1: ${target}: рантайм взят из кэша ${extractDir}`);
    return nodePath;
  }

  mkdirSync(cache, { recursive: true });
  await ensureArchive({ archivePath, spec, target, fetchImpl, log });
  extractRuntimeArchive({ archivePath, target, extractDir, spec, log });
  if (!existsSync(nodePath)) {
    throw new RuntimeError(`после распаковки нет ${nodePath}`);
  }
  writeFileSync(
    stampPath,
    `${JSON.stringify(
      {
        target: spec.target,
        version: manifest.version,
        archive: spec.archive,
        sha256: spec.sha256,
      },
      null,
      2,
    )}\n`,
  );
  log(`L1: ${target}: рантайм готов ${nodePath}`);
  return nodePath;
}

/** Путь к LICENSE Node.js рядом с распакованным бинарём в кэше. */
function runtimeLicenseSource(nodeSource, target) {
  return target.startsWith('win-')
    ? join(dirname(nodeSource), 'LICENSE')
    : join(dirname(dirname(nodeSource)), 'LICENSE');
}

/** Текст `runtime/README.txt` комплекта: версия, URL, SHA-256, лицензия. */
function renderRuntimeReadme({ manifest, spec, folder }) {
  return [
    'Node.js runtime for Digital Character Sheets',
    '============================================',
    '',
    `Kit:      ${folder} (${spec.target})`,
    `Node.js:  ${manifest.version}`,
    `Archive:  ${spec.archiveUrl}`,
    `SHA-256:  ${spec.sha256}`,
    `License:  MIT; the full text is in runtime/LICENSE in this kit`,
    '          (https://nodejs.org/).',
    '',
    'This is the official Node.js build pinned for this release. The kit starts',
    `the application with ${spec.runtimePath} through launcher.mjs; start.cmd,`,
    'start.command and start.sh pick the bundled runtime automatically.',
    '',
    'Do not replace this binary with a different Node.js build: the kit is',
    'tested with exactly this version. Node.js is a trademark of the OpenJS',
    'Foundation; Digital Character Sheets is not affiliated with or endorsed by',
    'the Node.js project.',
    '',
  ].join('\n');
}

/** Раздел Node.js для `NOTICE`: версия, URL, `runtime/LICENSE`. */
export function nodeNoticeSection(manifest) {
  return [
    NODE_NOTICE_HEADING,
    '-'.repeat(NODE_NOTICE_HEADING.length),
    'The L1 kits built from this release bundle the official Node.js runtime,',
    `version ${manifest.version}, downloaded from ${manifest.base}/v${manifest.version}/`,
    'and verified by SHA-256 at build time. Node.js is licensed under the MIT',
    'license; the full text is included as runtime/LICENSE in each kit and at',
    `https://github.com/nodejs/node/blob/v${manifest.version}/LICENSE.`,
    '',
    'The exact archive URL and SHA-256 for each kit are recorded in',
    'runtime/README.txt.',
    '',
  ].join('\n');
}

/**
 * Дописать раздел Node.js в NOTICE комплекта. Идемпотентно: если раздел уже
 * есть (например, его добавили в репозиторий), второй раз не дублируется.
 * @param {string} text
 * @param {ReturnType<typeof validateRuntimeManifest>} manifest
 */
export function appendNodeNotice(text, manifest) {
  const source = String(text ?? '');
  const headingRe = new RegExp(
    `^${NODE_NOTICE_HEADING.replace(/\./g, '\\.')}\\s*$`,
    'm',
  );
  if (headingRe.test(source))
    return source.endsWith('\n') ? source : `${source}\n`;
  const trimmed = source.replace(/\s+$/, '');
  return `${trimmed ? `${trimmed}\n\n` : ''}${nodeNoticeSection(manifest)}`;
}

/** Перевести текст в CRLF: `start.cmd` в комплекте обязан быть CRLF. */
function toCrlf(text) {
  return String(text).replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n');
}

/** Проверить, что stage содержит обязательные файлы L0-комплекта. */
function assertStage(stageDir) {
  if (!existsSync(stageDir) || !statSync(stageDir).isDirectory()) {
    throw new RuntimeError(
      `stage не найден: ${stageDir} (сначала соберите L0-архив)`,
    );
  }
  const missing = REQUIRED_STAGE_FILES.filter(
    (relativePath) => !existsSync(join(stageDir, relativePath)),
  );
  if (missing.length > 0) {
    throw new RuntimeError(
      `в stage нет обязательных файлов L0-комплекта: ${missing.join(', ')} ` +
        '(сначала соберите L0-архив release.mjs)',
    );
  }
}

/**
 * Скопировать stage в каталог комплекта: верхнеуровневые `.git` и `data` не
 * переносятся. Копируется всё остальное (payload, docs, ops, обёртки), после
 * чего `runtime/` и `NOTICE` заменяются/дополняются в копии.
 */
function copyStage(stageDir, kitDir) {
  mkdirSync(kitDir, { recursive: true });
  for (const entry of readdirSync(stageDir)) {
    if (SKIPPED_STAGE_ENTRIES.has(entry)) continue;
    cpSync(join(stageDir, entry), join(kitDir, entry), { recursive: true });
  }
}

/**
 * Список файлов комплекта с размерами и режимами: относительные POSIX-пути,
 * чтобы результат `buildKits` можно было сверять без знания ОС сборки.
 */
function listKitFiles(kitDir) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const stats = lstatSync(full);
      if (stats.isDirectory()) {
        walk(full);
      } else {
        files.push({
          path: relative(kitDir, full).split('\\').join('/'),
          size: stats.size,
          mode: stats.mode & 0o777,
        });
      }
    }
  };
  walk(kitDir);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

/** Встроенный скрипт zip-упаковки: Unix-режимы и symlink'и как в `zip`. */
const ZIP_PYTHON_SCRIPT = [
  'import os, sys, time, zipfile',
  'dist, root, archive_path = sys.argv[1], sys.argv[2], sys.argv[3]',
  'base = os.path.join(dist, root)',
  'if not os.path.isdir(base):',
  "    sys.stderr.write('нет каталога комплекта: %s\\n' % base)",
  '    sys.exit(1)',
  "with zipfile.ZipFile(archive_path, 'w', zipfile.ZIP_DEFLATED) as zf:",
  '    for dirpath, dirnames, filenames in os.walk(base):',
  '        dirnames.sort()',
  '        filenames.sort()',
  '        for name in filenames:',
  '            full = os.path.join(dirpath, name)',
  "            rel = os.path.relpath(full, dist).replace(os.sep, '/')",
  '            st = os.lstat(full)',
  '            zi = zipfile.ZipInfo(rel)',
  '            zi.create_system = 3',
  '            zi.external_attr = (st.st_mode & 0xFFFF) << 16',
  '            t = time.localtime(st.st_mtime)',
  '            zi.date_time = (max(t.tm_year, 1980), t.tm_mon, t.tm_mday, t.tm_hour, t.tm_min, t.tm_sec)',
  '            if os.path.islink(full):',
  '                zi.compress_type = zipfile.ZIP_STORED',
  "                zf.writestr(zi, os.readlink(full).encode('utf-8'))",
  '            else:',
  '                zi.compress_type = zipfile.ZIP_DEFLATED',
  "                with open(full, 'rb') as src:",
  '                    zf.writestr(zi, src.read())',
  '',
].join('\n');

/**
 * Упаковать каталог комплекта в zip. Основной путь — `python3` с явным
 * external_attr из режима файла: только так `start.command`/`start.sh` и
 * `runtime/node` получают `0755` в архиве, иначе macOS/Linux после
 * распаковки видят «permission denied». Фолбэк — Info-ZIP `zip`, если
 * python3 недоступен.
 */
function packZip({ distDir, root, archivePath }) {
  rmSync(archivePath, { force: true });
  const failures = [];
  for (const python of ['python3', 'python']) {
    const result = runTool(
      python,
      ['-c', ZIP_PYTHON_SCRIPT, distDir, root, archivePath],
      { timeoutMs: PACK_TIMEOUT_MS },
    );
    if (result.ok) return;
    if (result.missing) {
      failures.push(`${python}: не найден`);
      continue;
    }
    rmSync(archivePath, { force: true });
    failures.push(
      `${python}: ${trimOutput(result.stderr || result.stdout || result.error?.message)}`,
    );
    break;
  }
  const zip = runTool('zip', ['-qr', archivePath, root], {
    cwd: distDir,
    timeoutMs: PACK_TIMEOUT_MS,
  });
  if (zip.ok) return;
  rmSync(archivePath, { force: true });
  failures.push(
    zip.missing
      ? 'zip: не найден'
      : `zip: ${trimOutput(zip.stderr || zip.stdout || zip.error?.message)}`,
  );
  throw new RuntimeError(
    `нечем упаковать ${basename(archivePath)}: нужен python3 (zipfile) или zip; ${failures.join('; ')}`,
  );
}

/** Упаковать каталог комплекта в tar.gz (`tar -czf`, как L0-архив). */
function packTarGz({ distDir, root, archivePath }) {
  rmSync(archivePath, { force: true });
  const result = runTool('tar', ['-czf', archivePath, '-C', distDir, root], {
    timeoutMs: PACK_TIMEOUT_MS,
  });
  if (result.ok) return;
  rmSync(archivePath, { force: true });
  if (result.missing) {
    throw new RuntimeError(
      `нечем упаковать ${basename(archivePath)}: нужен tar`,
    );
  }
  throw new RuntimeError(
    `tar не смог упаковать ${basename(archivePath)}: ${trimOutput(result.stderr || result.stdout)}`,
  );
}

/**
 * Собрать L1-комплекты из L0-stage.
 *
 * Для каждого target: `dist/<folder>-<target>/` = копия stage (без `.git` и
 * `data`) + `runtime/node(.exe)` (0755) + `runtime/LICENSE` + `runtime/README.txt`;
 * `start.cmd` в копии переводится в CRLF, `start.command`/`start.sh` получают
 * 0755, в `NOTICE` дописывается раздел Node.js. Архив: win/mac — zip, Linux —
 * tar.gz; корень архива — `<folder>-<target>/`.
 *
 * L0-stage не изменяется. Возвращает список комплектов/архивов и полный
 * перечень файлов с размерами и режимами.
 *
 * @param {{
 *   root?: string,
 *   stageDir: string,
 *   distDir: string,
 *   folder: string,
 *   version: string,
 *   targets?: string[],
 *   cacheDir?: string,
 *   manifest?: ReturnType<typeof validateRuntimeManifest>,
 *   fetchImpl?: typeof fetch,
 *   trayExe?: string путь к собранному dcs-tray.exe (обязателен для win-x64),
 *   log?: (message: string) => void,
 * }} options
 */
export async function buildKits(options) {
  const {
    root = DEFAULT_ROOT,
    stageDir,
    distDir,
    folder,
    version,
    targets: requestedTargets,
    cacheDir,
    manifest: providedManifest,
    fetchImpl,
    trayExe,
    log = () => {},
  } = options ?? {};
  if (typeof folder !== 'string' || folder.trim() === '') {
    throw new RuntimeError('buildKits: не задан folder (например, dcs-0.49.0)');
  }
  if (typeof version !== 'string' || version.trim() === '') {
    throw new RuntimeError('buildKits: не задана version');
  }
  if (typeof stageDir !== 'string' || typeof distDir !== 'string') {
    throw new RuntimeError('buildKits: нужны stageDir и distDir');
  }
  const resolvedStageDir = resolve(stageDir);
  const resolvedDistDir = resolve(distDir);
  if (resolvedStageDir === resolvedDistDir) {
    throw new RuntimeError('buildKits: stageDir и distDir не должны совпадать');
  }
  assertStage(resolvedStageDir);

  const manifest = providedManifest
    ? validateRuntimeManifest(providedManifest)
    : loadRuntimeManifest(root);
  const targets = requestedTargets ?? Object.keys(manifest.targets);
  if (!Array.isArray(targets) || targets.length === 0) {
    throw new RuntimeError('buildKits: список targets пуст');
  }
  const uniqueTargets = [...new Set(targets)];
  for (const target of uniqueTargets) resolveTargetSpec(manifest, target);

  // dcs-tray.exe — Windows-only helper; в win-x64 kit он обязателен, в
  // mac/linux комплекты не попадает. Собирается до buildKits (release.mjs).
  let resolvedTrayExe = null;
  if (uniqueTargets.includes('win-x64')) {
    if (typeof trayExe !== 'string' || trayExe.trim() === '') {
      throw new RuntimeError(
        'win-x64 kit: не передан trayExe (соберите dcs-tray.exe: node scripts/wintray/build-wintray.mjs)',
      );
    }
    resolvedTrayExe = resolve(trayExe);
    if (!existsSync(resolvedTrayExe) || !statSync(resolvedTrayExe).isFile()) {
      throw new RuntimeError(
        `win-x64 kit: нет собранного dcs-tray.exe (${resolvedTrayExe})`,
      );
    }
  }
  mkdirSync(resolvedDistDir, { recursive: true });

  const kits = [];
  for (const target of uniqueTargets) {
    const spec = resolveTargetSpec(manifest, target);
    const kitRoot = `${folder}-${target}`;
    const kitDir = join(resolvedDistDir, kitRoot);
    const archivePath = join(
      resolvedDistDir,
      `${kitRoot}.${spec.packageFormat === 'zip' ? 'zip' : 'tar.gz'}`,
    );
    log(`L1: ${target}: собираю ${kitRoot}`);

    rmSync(kitDir, { recursive: true, force: true });
    rmSync(archivePath, { force: true });
    try {
      const nodeSource = await ensureRuntime(target, {
        root,
        cacheDir,
        manifest,
        fetchImpl,
        log,
      });
      const licenseSource = runtimeLicenseSource(nodeSource, target);
      if (!existsSync(licenseSource)) {
        throw new RuntimeError(
          `в архиве рантайма ${target} нет LICENSE рядом с node (${licenseSource})`,
        );
      }

      copyStage(resolvedStageDir, kitDir);

      // runtime/ в комплекте всегда наш: возможный старый runtime из stage не
      // должен смешиваться с закреплённым бинарём.
      const runtimeDir = join(kitDir, 'runtime');
      rmSync(runtimeDir, { recursive: true, force: true });
      mkdirSync(runtimeDir, { recursive: true });
      const runtimeNode = join(kitDir, ...spec.runtimePath.split('/'));
      cpSync(nodeSource, runtimeNode);
      chmodSync(runtimeNode, 0o755);
      cpSync(licenseSource, join(runtimeDir, 'LICENSE'));
      writeFileSync(
        join(runtimeDir, 'README.txt'),
        renderRuntimeReadme({ manifest, spec, folder }),
      );

      if (target === 'win-x64') {
        const trayTarget = join(kitDir, 'dcs-tray.exe');
        cpSync(resolvedTrayExe, trayTarget);
        chmodSync(trayTarget, 0o755);
      }

      // start.cmd в репозитории и L0-архиве — LF; cmd.exe разбирает LF
      // многострочные файлы со сдвигом, поэтому только в комплекте — CRLF.
      const cmdSource = readFileSync(
        join(resolvedStageDir, 'start.cmd'),
        'utf8',
      );
      writeFileSync(join(kitDir, 'start.cmd'), toCrlf(cmdSource));
      for (const relativePath of [
        'start.command',
        'start.sh',
        spec.runtimePath,
      ]) {
        chmodSync(join(kitDir, ...relativePath.split('/')), 0o755);
      }

      const noticeSource = readFileSync(
        join(resolvedStageDir, 'NOTICE'),
        'utf8',
      );
      writeFileSync(
        join(kitDir, 'NOTICE'),
        appendNodeNotice(noticeSource, manifest),
      );

      if (spec.packageFormat === 'zip') {
        packZip({ distDir: resolvedDistDir, root: kitRoot, archivePath });
      } else {
        packTarGz({ distDir: resolvedDistDir, root: kitRoot, archivePath });
      }

      const files = listKitFiles(kitDir);
      const archive = {
        target,
        format: spec.packageFormat,
        root: kitRoot,
        file: basename(archivePath),
        path: archivePath,
        size: statSync(archivePath).size,
      };
      kits.push({
        target,
        root: kitRoot,
        dir: kitDir,
        tray:
          target === 'win-x64'
            ? {
                file: 'dcs-tray.exe',
                bytes: statSync(join(kitDir, 'dcs-tray.exe')).size,
                sha256: createHash('sha256')
                  .update(readFileSync(join(kitDir, 'dcs-tray.exe')))
                  .digest('hex'),
              }
            : null,
        runtime: {
          version: manifest.version,
          archive: spec.archive,
          archiveUrl: spec.archiveUrl,
          sha256: spec.sha256,
          node: spec.runtimePath,
          license: 'runtime/LICENSE',
          readme: 'runtime/README.txt',
        },
        archive,
        files,
      });
      log(
        `L1: ${target}: готово — ${archive.file} (${(archive.size / 1024 / 1024).toFixed(1)} MiB, файлов ${files.length})`,
      );
    } catch (error) {
      // Недоделанный комплект/архив не должен выглядеть готовым артефактом.
      rmSync(kitDir, { recursive: true, force: true });
      rmSync(archivePath, { force: true });
      if (error instanceof RuntimeError) {
        throw new RuntimeError(`комплект ${target}: ${error.message}`);
      }
      throw new RuntimeError(`комплект ${target}: ${errorMessage(error)}`);
    }
  }

  const archives = kits.map((kit) => kit.archive);
  const files = kits.flatMap((kit) =>
    kit.files.map((file) => ({ ...file, target: kit.target })),
  );
  return {
    version,
    targets: kits.map((kit) => kit.target),
    kits,
    archives,
    files,
  };
}
