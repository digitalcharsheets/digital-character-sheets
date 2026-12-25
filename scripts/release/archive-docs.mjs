import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * ─── LANDMARK: ARCHIVE DOCS ─────────────────────────────────────────────────
 * Архивный README и RUNNING — единственные операторские документы, которые
 * видит пользователь распакованной поставки. Они собираются из шаблонов
 * `templates/` с версией, коммитом и датой сборки, а не копируются из
 * dev-README: иначе оператор получает инструкцию про исходники и команды
 * репозитория, которых в архиве нет.
 *
 * Модуль чистый (кроме чтения собственных шаблонов): release.mjs вызывает
 * renderArchiveDocs до упаковки, а тесты проверяют рендер и ссылки без
 * сборки standalone. Список копируемых файлов — единый источник правды для
 * release.mjs и проверок состава архива.
 */

const HERE = dirname(fileURLToPath(import.meta.url));

export const ARCHIVE_TEMPLATES_DIR = join(HERE, 'templates');

export const ARCHIVE_DOC_TEMPLATES = Object.freeze({
  readme: 'archive-README.md',
  running: 'RUNNING.md',
});

export const ARCHIVE_DOC_PLACEHOLDERS = Object.freeze([
  'VERSION',
  'COMMIT',
  'BUILD_DATE',
]);

/**
 * Файлы репозитория, которые попадают в архив как есть, без переименования.
 * Пути одновременно являются целями относительных ссылок из RUNNING.md и
 * архивного README; операторский набор `ops/` копируется отдельно по
 * `ARCHIVE_OPS_SOURCES`, потому что в репозитории у него другие имена.
 */
export const ARCHIVE_COPIED_FILES = Object.freeze([
  '.env.example',
  'CHANGELOG.md',
  'LICENSE',
  'NOTICE',
  'dcs.config.example.json',
  'dcs.config.private.example.json',
  'docs/deployment.md',
  'docs/lan.md',
]);

/**
 * Документы, которые release.mjs генерирует из шаблонов. Корневой README.md
 * репозитория сюда не входит: это dev-README, и в архив он не копируется.
 */
export const ARCHIVE_GENERATED_DOCS = Object.freeze([
  'README.md',
  'RUNNING.md',
]);

/**
 * Операторские файлы `ops/`: источник в репозитории → путь в архиве.
 * Скрипты и unit лежат не в `ops/` репозитория, потому что в чекауте у них
 * своё место (`scripts/`, `scripts/deploy/`) и свои обёртки; в архив они
 * попадают под операторскими именами. Один список задаёт и копирование в
 * release.mjs, и состав `ops/`, который проверяет link-check.
 */
export const ARCHIVE_OPS_SOURCES = Object.freeze([
  Object.freeze({
    source: 'scripts/dcs-backup.mjs',
    target: 'ops/dcs-backup.mjs',
  }),
  Object.freeze({
    source: 'scripts/data-upgrade.mjs',
    target: 'ops/data-upgrade.mjs',
  }),
  Object.freeze({
    source: 'scripts/deploy/dcs-prod-archive.service',
    target: 'ops/dcs-prod.service',
  }),
]);

/** Операторские файлы архива (`ops/`), которые обязаны быть в stage. */
export const ARCHIVE_OPS_FILES = Object.freeze(
  ARCHIVE_OPS_SOURCES.map((entry) => entry.target),
);

/**
 * Лаунчер и обёртки запуска: источник в репозитории → путь в архиве.
 * В L0-архиве они уже есть и используют установленный Node.js; в L1-комплекте
 * рядом добавляется `runtime/`, который обёртки предпочитают системному node.
 */
export const ARCHIVE_LAUNCHER_SOURCES = Object.freeze([
  Object.freeze({
    source: 'scripts/launcher.mjs',
    target: 'launcher.mjs',
  }),
  // Desktop-агент и его модули лежат рядом с launcher.mjs: launcher грузит
  // агента динамически, а агент импортирует их по тем же относительным путям.
  Object.freeze({
    source: 'scripts/desktop-protocol.mjs',
    target: 'desktop-protocol.mjs',
  }),
  Object.freeze({
    source: 'scripts/desktop-settings.mjs',
    target: 'desktop-settings.mjs',
  }),
  Object.freeze({
    source: 'scripts/desktop-agent.mjs',
    target: 'desktop-agent.mjs',
  }),
  Object.freeze({
    source: 'scripts/desktop-ops.mjs',
    target: 'desktop-ops.mjs',
  }),
  // Помощник `dcs-tray.exe --uninstall-data`: запускается из appDir,
  // импортирует соседние desktop-ops/desktop-settings/launcher.
  Object.freeze({
    source: 'scripts/desktop-uninstall.mjs',
    target: 'desktop-uninstall.mjs',
  }),
  Object.freeze({
    source: 'scripts/launcher/start.cmd',
    target: 'start.cmd',
  }),
  Object.freeze({
    source: 'scripts/launcher/start.command',
    target: 'start.command',
  }),
  Object.freeze({
    source: 'scripts/launcher/start.sh',
    target: 'start.sh',
  }),
]);

/** Файлы лаунчера и обёрток, которые обязаны быть в stage. */
export const ARCHIVE_LAUNCHER_FILES = Object.freeze(
  ARCHIVE_LAUNCHER_SOURCES.map((entry) => entry.target),
);

/** Файлы архива, на которые может ссылаться RUNNING.md. */
export const ARCHIVE_KNOWN_TARGETS = Object.freeze([
  ...ARCHIVE_GENERATED_DOCS,
  ...ARCHIVE_COPIED_FILES,
  'THIRD-PARTY-NOTICES.md',
  'keys/README.md',
  'keys/allowed_signers',
  'licenses/README.md',
  ...ARCHIVE_OPS_FILES,
  ...ARCHIVE_LAUNCHER_FILES,
]);

/**
 * Цели ссылок архивного README: короткая страница ведёт только на документы
 * и шаблоны поставки. Операторские скрипты и unit описаны в RUNNING.md,
 * поэтому markdown-ссылок на `ops/` в README нет.
 */
export const ARCHIVE_README_TARGETS = Object.freeze([
  'RUNNING.md',
  'docs/lan.md',
  'docs/deployment.md',
  'dcs.config.example.json',
  'dcs.config.private.example.json',
  'CHANGELOG.md',
  'LICENSE',
  'NOTICE',
  'keys/README.md',
  'licenses/README.md',
]);

const PLACEHOLDER_RE = /\{\{([A-Z][A-Z0-9_]*)\}\}/g;
const ANY_PLACEHOLDER_RE = /\{\{[^}]*\}\}/;
const LINK_RE = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

function readTemplate(name) {
  return readFileSync(join(ARCHIVE_TEMPLATES_DIR, name), 'utf8');
}

function normalizeValue(value, field, fallback) {
  const text =
    value === undefined || value === null ? '' : String(value).trim();
  if (text) return text;
  if (fallback !== undefined) return fallback;
  throw new Error(`renderArchiveDocs: не задано поле "${field}"`);
}

/**
 * Подставить значения в `{{PLACEHOLDER}}`-шаблон. Неизвестный или пустой
 * плейсхолдер — ошибка: лучше упасть до упаковки, чем отдать оператору
 * документ с `{{VERSION}}` внутри.
 *
 * @param {string} template
 * @param {Record<string, string>} values
 * @returns {string}
 */
export function renderTemplate(template, values = {}) {
  const rendered = template.replace(PLACEHOLDER_RE, (match, key) => {
    const value = values[key];
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error(`renderTemplate: нет значения для ${match}`);
    }
    return value;
  });
  const leftover = rendered.match(ANY_PLACEHOLDER_RE);
  if (leftover) {
    throw new Error(`renderTemplate: нераскрытый плейсхолдер ${leftover[0]}`);
  }
  return rendered;
}

/**
 * Собрать архивный README и RUNNING из шаблонов. Коммит может отсутствовать
 * (сборка не из git) — тогда в документах честно печатается `unknown`.
 *
 * @param {{ version?: string, commit?: string, buildDate?: string }} values
 * @returns {{ readme: string, running: string }}
 */
export function renderArchiveDocs(values = {}) {
  const replacements = {
    VERSION: normalizeValue(values.version, 'version'),
    COMMIT: normalizeValue(values.commit, 'commit', 'unknown'),
    BUILD_DATE: normalizeValue(values.buildDate, 'buildDate'),
  };

  return {
    readme: renderTemplate(
      readTemplate(ARCHIVE_DOC_TEMPLATES.readme),
      replacements,
    ),
    running: renderTemplate(
      readTemplate(ARCHIVE_DOC_TEMPLATES.running),
      replacements,
    ),
  };
}

function isExternalTarget(target) {
  if (!target) return true;
  if (target.startsWith('#') || target.startsWith('/')) return true;
  // Схема (`https:`, `mailto:`, `tel:`) — не файл архива.
  return /^[a-z][a-z0-9+.-]*:/i.test(target);
}

export function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function cleanLinkTarget(raw) {
  const target = raw.replace(/^<|>$/g, '');
  if (isExternalTarget(target)) return null;
  const withoutSuffix = target.split(/[?#]/)[0];
  if (!withoutSuffix) return null;
  return withoutSuffix.replace(/\\/g, '/');
}

function collapseRelativePath(target) {
  const parts = [];
  for (const part of target.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (parts.length > 0) parts.pop();
      else parts.push('..');
      continue;
    }
    parts.push(part);
  }
  return parts.length > 0 ? parts.join('/') : null;
}

/**
 * Сырые относительные цели markdown-ссылок с номером строки: `{ target,
 * line }`. Цели нужны link-check в координатах документа (относительно его
 * каталога), поэтому `../` здесь не схлопывается и якорь/query отбрасываются
 * только вместе с внешними схемами и абсолютными путями.
 *
 * @param {string} markdown
 * @returns {{ target: string, line: number }[]}
 */
export function extractMarkdownLinkTargets(markdown) {
  const targets = [];
  for (const match of markdown.matchAll(LINK_RE)) {
    const target = cleanLinkTarget(match[1]);
    if (!target) continue;
    targets.push({
      target,
      line: lineNumberAt(markdown, match.index ?? 0),
    });
  }
  return targets;
}

/**
 * Относительные цели markdown-ссылок документа (без якорей, query и
 * внешних схем), схлопнутые без учёта каталога документа: `[e](docs/../LICENSE)`
 * → `LICENSE`. Удобны проверкам шаблонов; link-check по stage работает с
 * `extractMarkdownLinkTargets`, чтобы разрешать путь от каталога документа.
 *
 * @param {string} markdown
 * @returns {string[]}
 */
export function extractRelativeMarkdownLinks(markdown) {
  const targets = [];
  for (const { target } of extractMarkdownLinkTargets(markdown)) {
    const normalized = collapseRelativePath(target);
    if (normalized) targets.push(normalized);
  }
  return targets;
}
