#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/quality/check-assets.mjs — мёртвые ассеты и CSS-селекторы
 * ============================================================================
 *
 *  Зачем. `check-dead-code.mjs` смотрит только TypeScript, `knip` — только
 *  зависимости и модули. Файл в `public/` и класс в CSS не проверяет никто:
 *  после переезда раскладки листа в плагины в `globals.css` остались правила
 *  `.view-btn-mobile`/`.icon-btn-mobile`, а в `public/` могли бы копиться
 *  забытые картинки. Гейт закрывает ровно эту дыру.
 *
 *  Что считается живым:
 *    • ассет — на путь (`/icons/icon-192.png`, `brand/dh1.svg` или
 *      `public/brand/dh1.svg`) ссылается хоть один текстовый файл репозитория,
 *      либо уникальное имя файла встречается в источнике/документации;
 *    • CSS-класс — имя (после снятия экранирования) встречается в разметке,
 *      MDX/HTML или тестах. Ссылка из того же CSS-файла не в счёт, иначе
 *      селектор всегда «использован» самим собой.
 *
 *  Исключения — `scripts/quality/asset-allowlist.json`: запись без `reason`
 *  или запись, которая уже не нужна, роняет проверку, как в deadcode.
 *
 *  Генерируемые ассеты (`public/icons`, `public/splash`, `public/brand`,
 *  `public/og.png`, `public/favicon-default.png`) ищутся по сгенерированным
 *  ссылкам, поэтому перед запуском нужен `npm run icons:build`; в verify он
 *  идёт раньше.
 *
 *  Использование:
 *    npm run assets:check             # отчёт + exit 1 при находках
 *    npm run assets:check -- --json   # машинный отчёт
 *
 *  Связано: scripts/predeploy.sh, docs/testing.md,
 *  scripts/quality/asset-allowlist.json.
 * ============================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import postcss from 'postcss';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '../..');

const SKIP_DIRS = new Set([
  '.git',
  '.next',
  '.source',
  '.temp',
  '.venv',
  'backups',
  'blob-report',
  'coverage',
  'data',
  'dist',
  'node_modules',
  'playwright-report',
  'reports',
  'test-results',
]);

const TEXT_EXTENSIONS = new Set([
  '.cjs',
  '.css',
  '.cts',
  '.html',
  '.js',
  '.json',
  '.jsonc',
  '.jsx',
  '.md',
  '.mdx',
  '.mjs',
  '.mts',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.yaml',
  '.yml',
]);

const TEXT_BASENAMES = new Set([
  '.gitignore',
  '.npmrc',
  'Dockerfile',
  'LICENSE',
  'NOTICE',
  'Procfile',
]);

const GENERATED_HINT =
  'нет сгенерированных ссылок на иконки — сначала npm run icons:build';

function toPosix(value) {
  return value.split(path.sep).join('/');
}

function walk(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name), files);
    } else if (entry.isFile()) {
      files.push(path.join(dir, entry.name));
    }
  }
  return files;
}

function isTextFile(file) {
  return (
    TEXT_EXTENSIONS.has(path.extname(file)) ||
    TEXT_BASENAMES.has(path.basename(file))
  );
}

/** Текст репозитория: из него берутся ссылки на ассеты и имена классов. */
function readSources(root) {
  // Сам allowlist содержит пути «мёртвых» ассетов: если читать его как
  // источник, запись делает ассет живым и гейт всегда зелёный.
  const allowlist = path.join(root, 'scripts/quality/asset-allowlist.json');
  const files = walk(root).filter(
    (file) =>
      isTextFile(file) &&
      !file.startsWith(path.join(root, 'public')) &&
      file !== allowlist,
  );
  const chunks = files.map((file) => ({
    file: toPosix(path.relative(root, file)),
    text: fs.readFileSync(file, 'utf8'),
  }));
  return {
    files: chunks,
    joined: chunks.map((chunk) => chunk.text).join('\n'),
  };
}

function uniqueBasenames(files) {
  const counts = new Map();
  for (const file of files) {
    const basename = path.basename(file);
    counts.set(basename, (counts.get(basename) ?? 0) + 1);
  }
  return new Set(
    [...counts].filter(([, count]) => count === 1).map(([name]) => name),
  );
}

function isReferenced(asset, sources, unique) {
  const rel = toPosix(
    path.relative(path.join(asset.root, 'public'), asset.file),
  );
  const forms = [rel, `/${rel}`, `public/${rel}`];
  if (unique.has(path.basename(asset.file))) {
    forms.push(path.basename(asset.file));
  }
  return forms.some((form) => sources.joined.includes(form));
}

const CLASS_RE = /\.((?:\\.|[a-zA-Z0-9_-])+)/g;

function unescapeClass(value) {
  return value.replace(/\\(.)/g, '$1');
}

function cssClasses(root, sources) {
  const cssFiles = walk(path.join(root, 'src')).filter((file) =>
    file.endsWith('.css'),
  );
  const usage = sources.files
    .filter((source) => !source.file.endsWith('.css'))
    .map((source) => source.text)
    .join('\n');
  const classes = new Map();

  for (const file of cssFiles) {
    const rel = toPosix(path.relative(root, file));
    const tree = postcss.parse(fs.readFileSync(file, 'utf8'), { from: file });
    tree.walkRules((rule) => {
      for (const selector of rule.selectors ?? []) {
        for (const match of selector.matchAll(CLASS_RE)) {
          const name = unescapeClass(match[1]);
          if (!classes.has(name)) {
            classes.set(name, {
              file: rel,
              line: rule.source?.start?.line ?? 0,
              name,
            });
          }
        }
      }
    });
  }

  return [...classes.values()].map((entry) => {
    const pattern = new RegExp(
      `(^|[^a-zA-Z0-9_-])${entry.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-zA-Z0-9_-]|$)`,
    );
    return { ...entry, used: pattern.test(usage) };
  });
}

/**
 * @param {string} [root]
 * @returns {{assets: {file: string, used: boolean}[],
 *            css: {file: string, line: number, name: string, used: boolean}[]}}
 */
export function analyze(root = DEFAULT_ROOT) {
  const sources = readSources(root);
  const publicDir = path.join(root, 'public');
  const assetFiles = walk(publicDir);
  const unique = uniqueBasenames(assetFiles);

  const assets = assetFiles.map((file) => ({
    file: toPosix(path.relative(root, file)),
    used: isReferenced({ root, file }, sources, unique),
  }));

  return { assets, css: cssClasses(root, sources) };
}

function matchesAsset(entry, asset) {
  if (entry.path.endsWith('/')) return asset.file.startsWith(entry.path);
  return asset.file === entry.path;
}

/**
 * Сверка отчёта с allowlist. Возвращает список нарушений.
 *
 * @param {ReturnType<typeof analyze>} report
 * @param {{assets?: {path: string, reason?: string}[],
 *          css?: {file: string, name: string, reason?: string}[]}} [allowlist]
 */
export function validate(report, allowlist = {}) {
  const problems = [];
  const assetEntries = Array.isArray(allowlist.assets) ? allowlist.assets : [];
  const cssEntries = Array.isArray(allowlist.css) ? allowlist.css : [];

  for (const [kind, entries] of [
    ['assets', assetEntries],
    ['css', cssEntries],
  ]) {
    for (const entry of entries) {
      if (!entry?.reason) {
        problems.push(
          `allowlist: запись без reason (${kind}): ${JSON.stringify(entry)}`,
        );
      }
    }
  }

  const deadAssets = report.assets.filter((asset) => !asset.used);
  for (const asset of deadAssets) {
    if (assetEntries.some((entry) => matchesAsset(entry, asset))) continue;
    problems.push(
      `мёртвый ассет: ${asset.file} — сослаться на него или внести в asset-allowlist с reason`,
    );
  }

  const deadCss = report.css.filter((rule) => !rule.used);
  for (const rule of deadCss) {
    const allowed = cssEntries.some(
      (entry) => entry.file === rule.file && entry.name === rule.name,
    );
    if (allowed) continue;
    problems.push(
      `мёртвый CSS-селектор: ${rule.file}:${rule.line} .${rule.name} — удалить или внести в asset-allowlist с reason`,
    );
  }

  for (const entry of assetEntries) {
    const needed = deadAssets.some((asset) => matchesAsset(entry, asset));
    if (!needed) {
      problems.push(
        `allowlist: запись больше не нужна — ${entry.path} (ассет живой или удалён)`,
      );
    }
  }
  for (const entry of cssEntries) {
    const needed = deadCss.some(
      (rule) => entry.file === rule.file && entry.name === rule.name,
    );
    if (!needed) {
      problems.push(
        `allowlist: запись больше не нужна — ${entry.file} .${entry.name} (селектор живой или удалён)`,
      );
    }
  }

  return problems;
}

function readAllowlist(root) {
  const file = path.join(root, 'scripts/quality/asset-allowlist.json');
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${toPosix(path.relative(root, file))}: невалидный JSON`);
  }
}

export function main(argv = process.argv.slice(2), root = DEFAULT_ROOT) {
  const json = argv.includes('--json');
  const generated = [
    path.join(root, 'src/games/favicons.generated.ts'),
    path.join(root, 'src/app/splash.generated.json'),
  ];

  if (!generated.every((file) => fs.existsSync(file))) {
    console.error(`✗ ${GENERATED_HINT}`);
    return 1;
  }

  const report = analyze(root);
  const allowlist = readAllowlist(root);
  const problems = validate(report, allowlist);
  const deadAssets = report.assets.filter((asset) => !asset.used).length;
  const deadCss = report.css.filter((rule) => !rule.used).length;

  if (json) {
    console.log(
      JSON.stringify({ report, problems, deadAssets, deadCss }, null, 2),
    );
    return problems.length === 0 ? 0 : 1;
  }

  if (problems.length > 0) {
    console.error(
      `✗ мёртвые ассеты и CSS (${deadAssets} ассетов, ${deadCss} селекторов):`,
    );
    for (const problem of problems) console.error(`  ${problem}`);
    console.error('  Проверка: npm run assets:check');
    return 1;
  }

  console.log(
    `✓ ассеты и CSS: ${report.assets.length} файлов, ${report.css.length} классов, мёртвых нет`,
  );
  return 0;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  process.exit(main());
}
