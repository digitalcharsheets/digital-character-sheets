#!/usr/bin/env node
/**
 * ─── LANDMARK: CHANGELOG GENERATOR ──────────────────────────────────────────
 * Черновик секции `CHANGELOG.md` из Conventional Commits между тегами и
 * проверка самого файла. Без новых зависимостей: только `git` и Node.
 *
 * `node scripts/changelog.mjs --from v0.57.0-rc.2 --version 0.57.0-rc.3`
 * печатает готовую секцию Keep a Changelog; дальше её правят руками
 * (переводят формулировки, убирают внутреннее, дописывают контекст) и
 * вставляют в `CHANGELOG.md` перед релизным коммитом. Скрипт ничего не
 * переписывает в истории: без `--out` он только пишет в stdout.
 *
 * `node scripts/changelog.mjs --check` проверяет формат файла, наличие секции
 * текущей версии из `package.json`, уникальность версий и относительные
 * ссылки. Тот же шаг стоит в `npm run verify` (predeploy), поэтому релизный
 * коммит без секции CHANGELOG не проходит гейт.
 *
 * Типы: feat → Added; fix → Fixed; perf/refactor/docs/build/chore/revert →
 * Changed; feat|fix с областью `security` и тип `security` → Security.
 * test/ci/style по умолчанию не попадают в черновик (`--all` включает их);
 * `chore(release)` пропускается всегда. `!` или `BREAKING CHANGE:` помечают
 * пункт как `**BREAKING:**`; секция при этом остаётся прежней.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..');

export const SECTION_ORDER = [
  'Added',
  'Changed',
  'Deprecated',
  'Removed',
  'Fixed',
  'Security',
];

const SECTION_BY_TYPE = new Map([
  ['feat', 'Added'],
  ['fix', 'Fixed'],
  ['security', 'Security'],
  ['perf', 'Changed'],
  ['refactor', 'Changed'],
  ['docs', 'Changed'],
  ['build', 'Changed'],
  ['chore', 'Changed'],
  ['test', 'Changed'],
  ['ci', 'Changed'],
  ['style', 'Changed'],
  ['revert', 'Changed'],
]);

/**
 * Шумные типы: в релизные заметки они попадают только по явному `--all`.
 * `test(deps)` или `ci(perf)` полезны в истории коммитов, но не читателю
 * CHANGELOG.
 */
const QUIET_TYPES = new Set(['test', 'ci', 'style']);

const SECURITY_SCOPES = new Set(['security', 'sec']);

const CONVENTIONAL =
  /^(?<type>[a-z]+)(?:\((?<scope>[^)]+)\))?(?<bang>!)?: (?<description>.+)$/;
const RELEASE_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const VERSION_HEADING =
  /^## \[(?<version>[^\]]+)\](?: - (?<date>\d{4}-\d{2}-\d{2}))?\s*$/;

function isRealDate(value) {
  if (!DATE_ONLY.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

/**
 * Разобрать один коммит Conventional Commits.
 * @param {{ hash?: string, subject: string, body?: string }} commit
 * @returns {{ hash: string, type: string, scope: string | null, description: string, breaking: boolean } | null}
 */
export function parseCommit(commit) {
  const match = CONVENTIONAL.exec(commit.subject.trim());
  if (!match?.groups) return null;
  const body = commit.body ?? '';
  const breaking =
    Boolean(match.groups.bang) || /^BREAKING[ -]CHANGE:/m.test(body);
  return {
    hash: commit.hash ?? '',
    type: match.groups.type,
    scope: match.groups.scope ?? null,
    description: match.groups.description.trim(),
    breaking,
  };
}

/**
 * Отнести коммит к секции Keep a Changelog и собрать пункт черновика.
 * `null` — коммит не для CHANGELOG (release-коммит, шумный тип, не по
 * соглашению).
 * @param {ReturnType<typeof parseCommit>} parsed
 * @param {{ includeAll?: boolean }} [options]
 * @returns {{ section: string, bullet: string } | null}
 */
export function classifyCommit(parsed, options = {}) {
  if (!parsed) return null;
  if (parsed.type === 'chore' && parsed.scope === 'release') return null;
  if (!options.includeAll && QUIET_TYPES.has(parsed.type)) return null;
  const section = SECTION_BY_TYPE.get(parsed.type);
  if (!section) return null;
  if (
    parsed.type !== 'security' &&
    parsed.scope !== null &&
    SECURITY_SCOPES.has(parsed.scope) &&
    (parsed.type === 'feat' || parsed.type === 'fix')
  ) {
    return { section: 'Security', bullet: formatBullet(parsed) };
  }
  return { section, bullet: formatBullet(parsed) };
}

function formatBullet(parsed) {
  const parts = [];
  if (parsed.breaking) parts.push('**BREAKING:**');
  if (parsed.scope) parts.push(`**${parsed.scope}:**`);
  parts.push(parsed.description);
  return `- ${parts.join(' ')}`;
}

/**
 * Сгруппировать коммиты по секциям, сохраняя порядок (старые → новые).
 * @param {ReturnType<typeof parseCommit>[]} parsedCommits
 * @param {{ includeAll?: boolean }} [options]
 * @returns {Record<string, string[]>}
 */
export function groupCommits(parsedCommits, options = {}) {
  const groups = {};
  for (const parsed of parsedCommits) {
    const classified = classifyCommit(parsed, options);
    if (!classified) continue;
    if (!groups[classified.section]) groups[classified.section] = [];
    groups[classified.section].push(classified.bullet);
  }
  return groups;
}

/**
 * Отрисовать секцию CHANGELOG.
 * @param {{ version?: string, date?: string | null, groups: Record<string, string[]> }} input
 * @returns {string}
 */
export function renderSection({ version = 'Unreleased', date = null, groups }) {
  if (version === 'Unreleased') {
    if (date) throw new Error('Unreleased не имеет даты');
  } else {
    if (!RELEASE_VERSION.test(version)) {
      throw new Error(`версия «${version}» не похожа на semver или Unreleased`);
    }
    if (!date) throw new Error(`для версии ${version} нужна дата --date`);
    if (!isRealDate(date)) {
      throw new Error(`дата «${date}» должна быть реальной YYYY-MM-DD`);
    }
  }

  const heading =
    version === 'Unreleased' ? '## [Unreleased]' : `## [${version}] - ${date}`;
  const chunks = [heading];
  for (const section of SECTION_ORDER) {
    const bullets = groups[section];
    if (!bullets || bullets.length === 0) continue;
    chunks.push('', `### ${section}`, '', ...bullets);
  }
  return `${chunks.join('\n')}\n`;
}

function git(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/**
 * Прочитать коммиты диапазона `from..to` (без merge-коммитов) в порядке
 * старые → новые.
 * @param {{ root?: string, from?: string | null, to?: string }} [options]
 */
export function readCommits({
  root = DEFAULT_ROOT,
  from = null,
  to = 'HEAD',
} = {}) {
  const range = from ? `${from}..${to}` : to;
  // Разделители единичные: тело коммита может содержать переводы строк,
  // но не ASCII 0x1f/0x1e.
  const raw = git(root, [
    'log',
    '--no-merges',
    '--reverse',
    '--format=%H%x1f%s%x1f%b%x1e',
    range,
  ]);
  const commits = [];
  for (const record of raw.split('\x1e')) {
    const trimmed = record.trimStart();
    if (!trimmed) continue;
    const [hash = '', subject = '', ...rest] = trimmed.split('\x1f');
    commits.push({ hash: hash.trim(), subject, body: rest.join('\x1f') });
  }
  return commits;
}

/** Последний тег, достижимый из `to`, либо `null` (тогда берём всю историю). */
export function latestTag({ root = DEFAULT_ROOT, to = 'HEAD' } = {}) {
  try {
    const tag = git(root, [
      'describe',
      '--tags',
      '--abbrev=0',
      '--match',
      'v*',
      to,
    ]).trim();
    return tag || null;
  } catch {
    return null;
  }
}

/**
 * Заголовки версий из CHANGELOG. `Unreleased` идёт без даты; релизные — с
 * датой. Возвращает все `## [...]`-строки, включая невалидные, чтобы
 * валидатор мог о них сказать.
 * @param {string} text
 */
export function extractVersionHeadings(text) {
  const headings = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.startsWith('## [')) continue;
    const match = VERSION_HEADING.exec(line);
    headings.push({
      line: index + 1,
      raw: line,
      version: match?.groups?.version ?? null,
      date: match?.groups?.date ?? null,
      valid: Boolean(match?.groups?.version),
    });
  }
  return headings;
}

/** Относительные markdown-ссылки вне кода: `[text](target)`. */
function relativeLinks(text) {
  const withoutFences = text.replace(/^(`{3,}|~{3,})[\s\S]*?^\1/gm, '');
  const withoutInline = withoutFences.replace(/`[^`\n]*`/g, '');
  const links = [];
  for (const match of withoutInline.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = match[1];
    if (!target || target.startsWith('#') || target.startsWith('/')) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const line = withoutInline.slice(0, match.index ?? 0).split('\n').length;
    links.push({ line, target });
  }
  return links;
}

/**
 * Проверить CHANGELOG: формат заголовков, секцию текущей версии, дубли и
 * относительные ссылки.
 * @param {string} text
 * @param {{ root?: string, version?: string, fileLabel?: string }} [options]
 * @returns {string[]} список ошибок; пусто — файл в порядке
 */
export function validateChangelog(text, options = {}) {
  const root = options.root ?? DEFAULT_ROOT;
  const fileLabel = options.fileLabel ?? 'CHANGELOG.md';
  const version =
    options.version ??
    JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
      .version;
  const errors = [];
  const headings = extractVersionHeadings(text);

  if (headings.length === 0) {
    return [`${fileLabel}: нет ни одной секции «## [версия]»`];
  }

  const seen = new Map();
  let unreleasedIndex = -1;
  for (const heading of headings) {
    if (!heading.valid) {
      errors.push(
        `${fileLabel}:${heading.line}: заголовок «${heading.raw}» не по формату «## [X.Y.Z[-rc.N]] - YYYY-MM-DD»`,
      );
      continue;
    }
    if (heading.version === 'Unreleased') {
      if (heading.date) {
        errors.push(
          `${fileLabel}:${heading.line}: у Unreleased не должно быть даты`,
        );
      }
      if (unreleasedIndex !== -1) {
        errors.push(`${fileLabel}:${heading.line}: Unreleased указан дважды`);
      }
      unreleasedIndex = heading.line;
      continue;
    }
    if (!RELEASE_VERSION.test(heading.version)) {
      errors.push(
        `${fileLabel}:${heading.line}: версия «${heading.version}» не semver`,
      );
    }
    if (!heading.date || !isRealDate(heading.date)) {
      errors.push(
        `${fileLabel}:${heading.line}: у версии ${heading.version} нет корректной даты YYYY-MM-DD`,
      );
    }
    if (seen.has(heading.version)) {
      errors.push(
        `${fileLabel}:${heading.line}: версия ${heading.version} уже есть в строке ${seen.get(heading.version)}`,
      );
    } else {
      seen.set(heading.version, heading.line);
    }
  }

  if (unreleasedIndex === -1) {
    errors.push(`${fileLabel}: нет секции «## [Unreleased]»`);
  } else if (headings[0] && headings[0].line !== unreleasedIndex) {
    errors.push(
      `${fileLabel}:${unreleasedIndex}: Unreleased должен идти первым заголовком версии`,
    );
  }

  if (!seen.has(version)) {
    errors.push(
      `${fileLabel}: нет секции для текущей версии ${version} из package.json`,
    );
  }

  for (const link of relativeLinks(text)) {
    const [pathPart] = link.target.split('#');
    if (!pathPart) continue;
    // Ссылки в CHANGELOG корневые относительно корня репозитория.
    const resolved = path.resolve(root, pathPart);
    if (!fs.existsSync(resolved)) {
      errors.push(
        `${fileLabel}:${link.line}: ссылка «${link.target}» ведёт в никуда`,
      );
    }
  }

  return errors;
}

function parseArgs(argv) {
  const options = {
    from: null,
    fromGiven: false,
    to: 'HEAD',
    version: 'Unreleased',
    date: null,
    out: null,
    file: null,
    check: false,
    all: false,
    help: false,
  };
  const takeValue = (index, flag) => {
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`${flag} требует значение`);
    }
    return value;
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--check') options.check = true;
    else if (arg === '--all') options.all = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--from') {
      options.from = takeValue(index, arg);
      options.fromGiven = true;
      index += 1;
    } else if (arg === '--to') {
      options.to = takeValue(index, arg);
      index += 1;
    } else if (arg === '--version') {
      options.version = takeValue(index, arg);
      index += 1;
    } else if (arg === '--date') {
      options.date = takeValue(index, arg);
      index += 1;
    } else if (arg === '--out') {
      options.out = takeValue(index, arg);
      index += 1;
    } else if (arg === '--file') {
      options.file = takeValue(index, arg);
      index += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`неизвестный флаг ${arg}`);
    } else {
      throw new Error(`лишний аргумент «${arg}»`);
    }
  }
  return options;
}

const HELP = `scripts/changelog.mjs — черновик секции CHANGELOG и проверка файла.

  node scripts/changelog.mjs [--from REF] [--to REF] [--version X.Y.Z-rc.N]
                             [--date YYYY-MM-DD] [--out FILE] [--all]

  Без --from берётся последний тег, достижимый из --to (обычно HEAD).
  Без --version печатается секция [Unreleased]; для версии нужна --date
  (по умолчанию сегодня, UTC). --all включает test/ci/style; chore(release)
  пропускается всегда. Черновик печатается в stdout или пишется в --out.

  node scripts/changelog.mjs --check [--file CHANGELOG.md]

  Проверяет формат заголовков, секцию текущей версии из package.json, дубли
  и относительные ссылки. Exit 1 — есть ошибки.
`;

function runCheck(root, options) {
  const filePath = path.resolve(root, options.file ?? 'CHANGELOG.md');
  const text = fs.readFileSync(filePath, 'utf8');
  const fileLabel = path.relative(root, filePath) || path.basename(filePath);
  const errors = validateChangelog(text, { root, fileLabel });
  if (errors.length > 0) {
    for (const error of errors) console.error(`✗ ${error}`);
    return 1;
  }
  console.log(`changelog: ${fileLabel} в порядке`);
  return 0;
}

function runGenerate(root, options) {
  const version = options.version;
  const date =
    options.date ??
    (version === 'Unreleased' ? null : new Date().toISOString().slice(0, 10));
  const from = options.fromGiven
    ? options.from
    : latestTag({ root, to: options.to });
  const commits = readCommits({ root, from, to: options.to });
  const parsed = commits.map(parseCommit).filter(Boolean);
  const groups = groupCommits(parsed, { includeAll: options.all });
  const rendered = renderSection({ version, date, groups });
  if (commits.length === 0) {
    console.error(
      `changelog: в диапазоне ${from ? `${from}..` : ''}${options.to} нет коммитов — проверьте --from`,
    );
  }
  if (options.out) {
    const target = path.resolve(root, options.out);
    fs.writeFileSync(target, rendered, 'utf8');
    console.log(`changelog: черновик записан в ${path.relative(root, target)}`);
  } else {
    process.stdout.write(rendered);
  }
  return 0;
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(HELP);
    } else {
      const root = DEFAULT_ROOT;
      process.exitCode = options.check
        ? runCheck(root, options)
        : runGenerate(root, options);
    }
  } catch (error) {
    console.error(
      `changelog: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
