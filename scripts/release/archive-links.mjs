import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

import {
  ARCHIVE_COPIED_FILES,
  ARCHIVE_GENERATED_DOCS,
  ARCHIVE_LAUNCHER_FILES,
  ARCHIVE_OPS_FILES,
  extractMarkdownLinkTargets,
  lineNumberAt,
} from './archive-docs.mjs';

/**
 * ─── LANDMARK: ARCHIVE LINK CHECK ──────────────────────────────────────────
 * Релизный гейт операторской документации архива. RUNNING.md, архивный
 * README и docs/lan.md читает оператор распакованной поставки; ссылка на
 * отсутствующий файл или команда вида `node scripts/...` ломает управление
 * из архива. Поэтому до упаковки проверяются:
 *
 * 1. относительные markdown-ссылки в RUNNING.md, README.md, docs/lan.md и
 *    markdown-файлах `ops/` разрешаются в существующие файлы внутри stage;
 * 2. команды `node <скрипт>` и упоминания файлов/каталогов архива в этих
 *    документах ведут на реальные файлы stage;
 * 3. в RUNNING/README/ops-документах нет ссылок на репозиторий (`scripts/`,
 *    `src/`, `tests/`, contributor-доки `docs/*`, `npm`): из архива их не
 *    запустить. docs/lan.md — гид по LAN-режиму — может упоминать
 *    репозиторные альтернативы инлайн-кодом с пометкой «from the repository»,
 *    но markdown-ссылка на них запрещена;
 * 4. все файлы `ops/` на месте, а unit и ops-скрипты ссылаются на реальные
 *    файлы архива (ExecStart, DCS_CONFIG_PATH, EnvironmentFile).
 *
 * docs/deployment.md намеренно не разбирается: его contributor-ссылки
 * справочные и помечены, но сам файл обязан быть в stage. Модуль чистый:
 * читает stage и возвращает все ошибки списком, чтобы release.mjs напечатал
 * их до падения, а не останавливался на первой.
 */

/** Документы, которые link-check разбирает как операторские. */
export const ARCHIVE_LINK_DOCS = Object.freeze([
  'RUNNING.md',
  'README.md',
  'docs/lan.md',
]);

/**
 * Документы, где недопустимы dev-команды и репозиторные пути даже в
 * инлайн-коде. docs/lan.md сюда не входит: он описывает и альтернативы из
 * чекаута, помечая их «from the repository».
 */
export const ARCHIVE_STRICT_DOCS = Object.freeze(['RUNNING.md', 'README.md']);

/**
 * Contributor-документ поставки: ссылки внутри него справочные (см.
 * docs/deployment.md), но файл обязан лежать в stage.
 */
export const ARCHIVE_CONTRIBUTOR_DOCS = Object.freeze(['docs/deployment.md']);

export const ARCHIVE_OPS_DIR = 'ops';
export const ARCHIVE_UNIT_FILE = 'ops/dcs-prod.service';
export const ARCHIVE_UNIT_ROOT = '/opt/dcs/current';

/** Каталоги репозитория, которых в архиве нет: ссылка на них — ошибка. */
export const ARCHIVE_REPO_ONLY_PREFIXES = Object.freeze([
  'scripts/',
  'src/',
  'tests/',
  'vendor/',
  '.git/',
]);

/**
 * Из `docs/` в архив идут только lan.md и deployment.md; остальные страницы
 * (development.md, api.md, adr/…) — contributor-доки чекаута. Ссылка на них
 * из операторских документов — тот же выход в репозиторий.
 */
const ARCHIVE_SHIPPED_DOCS = Object.freeze([
  'docs/lan.md',
  'docs/deployment.md',
]);

/**
 * Файлы архива, которые операторские документы называют по имени. Упоминание
 * обязано существовать; `dcs.config.json`, `.env.local`, `runtime/` и прочие
 * пользовательские/L1-файлы сюда не входят. Лаунчер и обёртки входят в
 * L0-архив, поэтому их упоминания тоже проверяются.
 */
const ARCHIVE_MENTION_FILES = Object.freeze([
  ...ARCHIVE_COPIED_FILES,
  ...ARCHIVE_GENERATED_DOCS,
  ...ARCHIVE_OPS_FILES,
  ...ARCHIVE_LAUNCHER_FILES,
  'THIRD-PARTY-NOTICES.md',
  'server.js',
  'start.js',
  'lan-edge-shim.cjs',
  'keys/README.md',
  'keys/allowed_signers',
  'licenses/README.md',
]);

/** Каталоги архива, упоминаемые в документах как `ops/`, `keys/` и т.п. */
const ARCHIVE_MENTION_DIRS = Object.freeze([
  '.next/',
  'node_modules/',
  'public/',
  'ops/',
  'keys/',
  'licenses/',
]);

const NODE_COMMAND_RE = /\bnode\s+([A-Za-z0-9_./\\-]+\.(?:mjs|js|cjs))\b/g;
const REPO_INLINE_RE =
  /(?<![A-Za-z0-9_.-])((?:scripts|src|tests|vendor|\.git)\/[A-Za-z0-9._/-]+)/g;
const NPM_DEV_RE = /\bnpm\s+(?:run|ci|install|test|start|exec)\b/g;
// Пути операторских каталогов архива: любое упоминание `ops/...`, `keys/...`
// или `licenses/...` должно вести на существующий файл. `docs/` не входит:
// docs/lan.md перечисляет contributor-доки репозитория без префикса.
const ARCHIVE_DIR_PATH_RE =
  /(?<![A-Za-z0-9_.-])((?:ops|keys|licenses)\/[A-Za-z0-9._/-]+)/g;

function where(file, line) {
  return line ? `${file}:${line}` : file;
}

function isFile(file) {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function isDirectory(file) {
  try {
    return statSync(file).isDirectory();
  } catch {
    return false;
  }
}

function stagePath(stageDir, relative) {
  return join(stageDir, ...relative.split('/'));
}

function normalizeRepoPath(value) {
  return value.replace(/\\/g, '/').replace(/^\.\//, '');
}

function isRepoOnlyPath(value) {
  const normalized = normalizeRepoPath(value);
  if (
    ARCHIVE_REPO_ONLY_PREFIXES.some(
      (prefix) =>
        normalized === prefix.slice(0, -1) || normalized.startsWith(prefix),
    )
  ) {
    return true;
  }
  return (
    normalized.startsWith('docs/') && !ARCHIVE_SHIPPED_DOCS.includes(normalized)
  );
}

function isEscapingStage(relative) {
  return relative === '..' || relative.startsWith('../');
}

function resolveFromDoc(docPath, target) {
  const base = posix.dirname(docPath);
  const joined = base === '.' ? target : posix.join(base, target);
  return posix.normalize(joined).replace(/^\.\//, '');
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function checkMarkdownLinks(stageDir, docPath, markdown, errors, stats) {
  for (const { target, line } of extractMarkdownLinkTargets(markdown)) {
    stats.links += 1;
    const at = where(docPath, line);
    const resolved = resolveFromDoc(docPath, target);
    if (isEscapingStage(resolved)) {
      errors.push(`${at}: ссылка «${target}» выходит за пределы архива`);
      continue;
    }
    if (isRepoOnlyPath(resolved)) {
      errors.push(
        `${at}: ссылка «${target}» ведёт в файл репозитория (${resolved}); в архиве его нет`,
      );
      continue;
    }
    const absolute = stagePath(stageDir, resolved);
    if (!isFile(absolute)) {
      errors.push(
        isDirectory(absolute)
          ? `${at}: ссылка «${target}» ведёт на каталог, а не файл (${resolved})`
          : `${at}: ссылка «${target}» не найдена в архиве (${resolved})`,
      );
    }
  }
}

function checkNodeCommands(stageDir, docPath, markdown, errors, stats) {
  for (const match of markdown.matchAll(NODE_COMMAND_RE)) {
    stats.paths += 1;
    const at = where(docPath, lineNumberAt(markdown, match.index ?? 0));
    const script = normalizeRepoPath(match[1]);
    if (isRepoOnlyPath(script)) {
      errors.push(
        `${at}: команда «node ${match[1]}» ведёт в файл репозитория; в архиве его нет`,
      );
      continue;
    }
    if (isEscapingStage(posix.normalize(script))) {
      errors.push(
        `${at}: команда «node ${match[1]}» выходит за пределы архива`,
      );
      continue;
    }
    if (!isFile(stagePath(stageDir, posix.normalize(script)))) {
      errors.push(
        `${at}: команда «node ${match[1]}» ссылается на отсутствующий файл архива`,
      );
    }
  }
}

function checkMentions(
  stageDir,
  filePath,
  markdown,
  errors,
  stats,
  { strictRepoInline },
) {
  if (strictRepoInline) {
    for (const match of markdown.matchAll(REPO_INLINE_RE)) {
      stats.paths += 1;
      errors.push(
        `${where(filePath, lineNumberAt(markdown, match.index ?? 0))}: путь «${match[1]}» ведёт в файл репозитория; в архиве его нет`,
      );
    }
    for (const match of markdown.matchAll(NPM_DEV_RE)) {
      stats.paths += 1;
      errors.push(
        `${where(filePath, lineNumberAt(markdown, match.index ?? 0))}: dev-команда «${match[0]}» не работает в архиве`,
      );
    }
  }

  for (const file of ARCHIVE_MENTION_FILES) {
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_.-])${escapeRegExp(file)}(?![A-Za-z0-9_.-])`,
      'g',
    );
    for (const match of markdown.matchAll(pattern)) {
      stats.paths += 1;
      if (!isFile(stagePath(stageDir, file))) {
        errors.push(
          `${where(filePath, lineNumberAt(markdown, match.index ?? 0))}: путь «${file}» отсутствует в архиве`,
        );
      }
    }
  }

  for (const match of markdown.matchAll(ARCHIVE_DIR_PATH_RE)) {
    const target = match[1].replace(/[.,;:]+$/, '');
    if (ARCHIVE_MENTION_FILES.includes(target)) continue;
    stats.paths += 1;
    if (!isFile(stagePath(stageDir, target))) {
      errors.push(
        `${where(filePath, lineNumberAt(markdown, match.index ?? 0))}: путь «${target}» отсутствует в архиве`,
      );
    }
  }

  for (const dir of ARCHIVE_MENTION_DIRS) {
    const name = dir.slice(0, -1);
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_.-])${escapeRegExp(name)}/(?![A-Za-z0-9_.-])`,
      'g',
    );
    for (const match of markdown.matchAll(pattern)) {
      stats.paths += 1;
      if (!isDirectory(stagePath(stageDir, name))) {
        errors.push(
          `${where(filePath, lineNumberAt(markdown, match.index ?? 0))}: каталог «${dir}» отсутствует в архиве`,
        );
      }
    }
  }
}

function stripUnitRoot(value) {
  const prefix = `${ARCHIVE_UNIT_ROOT}/`;
  return value.startsWith(prefix) ? value.slice(prefix.length) : null;
}

function checkUnitFile(stageDir, filePath, text, errors, stats) {
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index].trim();
    if (!raw || raw.startsWith('#') || raw.startsWith(';')) continue;
    const at = where(filePath, index + 1);

    if (raw.startsWith('ExecStart=')) {
      const command = raw.slice('ExecStart='.length);
      const match = /(?:^|\/|\s)node\s+([^\s]+)/.exec(command);
      if (!match) {
        errors.push(
          `${at}: ExecStart должен запускать node <скрипт> из архива`,
        );
        continue;
      }
      const script = match[1];
      stats.paths += 1;
      let relative;
      if (script.startsWith('/')) {
        relative = stripUnitRoot(script);
        if (!relative) {
          errors.push(
            `${at}: ExecStart «${script}» вне каталога архива ${ARCHIVE_UNIT_ROOT}`,
          );
          continue;
        }
      } else {
        relative = posix.normalize(script);
      }
      if (isEscapingStage(relative) || !isFile(stagePath(stageDir, relative))) {
        errors.push(
          `${at}: ExecStart ссылается на «${script}», которого нет в архиве`,
        );
      }
      continue;
    }

    if (raw.startsWith('Environment=')) {
      const assignment = raw.slice('Environment='.length).trim();
      const eq = assignment.indexOf('=');
      if (eq === -1) continue;
      const key = assignment.slice(0, eq).replace(/^"|"$/g, '');
      const value = assignment.slice(eq + 1).replace(/^"|"$/g, '');
      const relative = stripUnitRoot(value);
      if (!relative) continue;
      stats.paths += 1;
      if (!isFile(stagePath(stageDir, relative))) {
        errors.push(
          `${at}: ${key}=${value} указывает на «${relative}», которого нет в архиве`,
        );
      }
      continue;
    }

    if (raw.startsWith('EnvironmentFile=')) {
      let value = raw.slice('EnvironmentFile='.length).trim();
      const optional = value.startsWith('-');
      if (optional) value = value.slice(1);
      value = value.replace(/^"|"$/g, '');
      const relative = stripUnitRoot(value);
      if (!relative) continue;
      stats.paths += 1;
      if (!isFile(stagePath(stageDir, relative)) && !optional) {
        errors.push(
          `${at}: EnvironmentFile указывает на «${relative}», которого нет в архиве`,
        );
      }
    }
  }
}

function collectOpsFiles(stageDir) {
  const root = join(stageDir, ARCHIVE_OPS_DIR);
  if (!isDirectory(root)) return [];
  const files = [];
  const walk = (relativeDir) => {
    const absoluteDir = stagePath(stageDir, relativeDir);
    for (const entry of readdirSync(absoluteDir, { withFileTypes: true })) {
      const child = `${relativeDir}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) files.push(child);
    }
  };
  walk(ARCHIVE_OPS_DIR);
  return files.sort();
}

/**
 * Проверить операторские документы и ops-файлы stage. Ошибки собираются
 * все сразу: каждая содержит файл (и строку, где применимо) и цель, чтобы
 * исправить несколько расхождений за один проход.
 *
 * @param {string} stageDir
 * @returns {{ ok: boolean, errors: string[], checked: { docs: string[], links: number, paths: number, opsFiles: string[] } }}
 */
export function checkArchiveLinks(stageDir) {
  const errors = [];
  const stats = {
    docs: [],
    links: 0,
    paths: 0,
    opsFiles: [],
  };
  const opsFiles = collectOpsFiles(stageDir);
  const opsMarkdown = opsFiles.filter((file) => file.endsWith('.md'));

  for (const docPath of [...ARCHIVE_LINK_DOCS, ...ARCHIVE_CONTRIBUTOR_DOCS]) {
    if (!isFile(stagePath(stageDir, docPath))) {
      errors.push(
        `${docPath}: обязательный документ архива отсутствует в stage`,
      );
    }
  }
  for (const file of ARCHIVE_OPS_FILES) {
    if (!isFile(stagePath(stageDir, file))) {
      errors.push(`${file}: операторский файл ops отсутствует в stage`);
    }
  }

  for (const docPath of [...ARCHIVE_LINK_DOCS, ...opsMarkdown]) {
    const absolute = stagePath(stageDir, docPath);
    if (!isFile(absolute)) continue;
    const markdown = readFileSync(absolute, 'utf8');
    stats.docs.push(docPath);
    const isOpsDoc = docPath.startsWith(`${ARCHIVE_OPS_DIR}/`);
    const strictRepoInline = isOpsDoc || ARCHIVE_STRICT_DOCS.includes(docPath);
    checkMarkdownLinks(stageDir, docPath, markdown, errors, stats);
    checkNodeCommands(stageDir, docPath, markdown, errors, stats);
    checkMentions(stageDir, docPath, markdown, errors, stats, {
      strictRepoInline,
    });
  }

  for (const filePath of opsFiles) {
    if (filePath.endsWith('.md')) continue;
    const absolute = stagePath(stageDir, filePath);
    const text = readFileSync(absolute, 'utf8');
    if (filePath.endsWith('.service')) {
      checkUnitFile(stageDir, filePath, text, errors, stats);
      checkMentions(stageDir, filePath, text, errors, stats, {
        strictRepoInline: true,
      });
    } else {
      checkMentions(stageDir, filePath, text, errors, stats, {
        strictRepoInline: false,
      });
    }
  }

  stats.opsFiles = opsFiles;
  return { ok: errors.length === 0, errors, checked: stats };
}
