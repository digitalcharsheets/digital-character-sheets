#!/usr/bin/env node
/**
 * ─── LANDMARK: VISUAL SNAPSHOT ORPHANS ─────────────────────────────────────
 * Playwright не удаляет эталоны, когда тест или его скриншот убрали: PNG
 * остаётся в __screenshots__ навсегда. Скрипт сверяет имена *.png, которые
 * встречаются в spec-файлах, с файлами в обоих корнях эталонов: host
 * (`tests/visual/__screenshots__`) и плагины
 * (`src/games/<id>/tests/visual/__screenshots__`).
 *
 * Использование:
 *   node scripts/visual-prune.mjs           # показать осиротевшие файлы
 *   node scripts/visual-prune.mjs --write   # удалить их
 *   node scripts/visual-prune.mjs --check   # exit 1, если есть сироты
 *
 * Имена снимков в этом проекте — строковые литералы в spec-файлах (включая
 * массивы секций), поэтому текстового сканирования достаточно. Динамические
 * имена не поддерживаются намеренно: такой тест нужно писать явно.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const VISUAL_DIR = path.join(APP_DIR, 'tests', 'visual');
const GAMES_DIR = path.join(APP_DIR, 'src', 'games');
const HOST_SNAPSHOTS_DIR = path.join(VISUAL_DIR, '__screenshots__');

/** Корни эталонов: общий host и по одному у каждого плагина. */
const PLUGIN_SNAPSHOTS_DIRS = fs
  .readdirSync(GAMES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) =>
    path.join(GAMES_DIR, entry.name, 'tests', 'visual', '__screenshots__'),
  )
  .filter((dir) => fs.existsSync(dir));
const SNAPSHOTS_DIRS = [HOST_SNAPSHOTS_DIR, ...PLUGIN_SNAPSHOTS_DIRS];

const args = new Set(process.argv.slice(2));
const write = args.has('--write') || args.has('-w');
const check = args.has('--check');

function walk(dir, predicate, result = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, predicate, result);
    else if (predicate(full)) result.push(full);
  }
  return result;
}

function relative(file) {
  return path.relative(APP_DIR, file);
}

if (!SNAPSHOTS_DIRS.some((dir) => fs.existsSync(dir))) {
  console.log('[visual-prune] нет каталога эталонов — нечего чистить');
  process.exit(0);
}

const specs = [
  ...walk(
    VISUAL_DIR,
    (file) => file.endsWith('.spec.ts') || file.endsWith('.ts'),
  ),
  // Спеки и эталоны плагинов лежат в src/games/<id>/tests/visual; без обхода
  // плагинов их PNG считались бы сиротами, а новые — невидимыми.
  ...fs
    .readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const dir = path.join(GAMES_DIR, entry.name, 'tests', 'visual');
      return fs.existsSync(dir)
        ? walk(dir, (file) => file.endsWith('.visual.spec.ts'))
        : [];
    }),
];

const referenced = new Set();
const pngLiteral = /['"`]([A-Za-z0-9._-]+\.png)['"`]/g;
for (const file of specs) {
  const text = fs.readFileSync(file, 'utf8');
  for (const match of text.matchAll(pngLiteral)) referenced.add(match[1]);
}

const snapshots = SNAPSHOTS_DIRS.flatMap((dir) =>
  walk(dir, (file) => file.endsWith('.png')),
);
const orphans = snapshots.filter(
  (file) => !referenced.has(path.basename(file)),
);

if (orphans.length === 0) {
  console.log(`[visual-prune] сирот нет (${snapshots.length} эталонов)`);
  process.exit(0);
}

console.log(`[visual-prune] осиротевших эталонов: ${orphans.length}`);
for (const file of orphans.sort()) console.log(`  ${relative(file)}`);

if (write) {
  for (const file of orphans) {
    // Страховка: удаляем только внутри известных корней эталонов.
    const resolved = path.resolve(file);
    if (
      !SNAPSHOTS_DIRS.some((dir) =>
        resolved.startsWith(path.resolve(dir) + path.sep),
      )
    ) {
      console.error(`[visual-prune] пропуск вне каталога эталонов: ${file}`);
      process.exitCode = 1;
      continue;
    }
    fs.rmSync(file, { force: true });
  }
  console.log(`[visual-prune] удалено: ${orphans.length}`);
} else if (check) {
  process.exitCode = 1;
} else {
  console.log('[visual-prune] запусти с --write, чтобы удалить');
}
