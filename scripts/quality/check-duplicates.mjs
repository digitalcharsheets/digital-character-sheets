#!/usr/bin/env node
/**
 * Храповик дублирования: jscpd по исходникам, тестам и скриптам.
 *
 * Игры, словари, generated-файлы, fixtures и vendor исключены осознанно
 * (DEDUPE-12): это данные/независимые копии редакций, а не долг ядра.
 * Порог — не хуже baseline; рост клонов или строк валит проверку.
 *
 *   npm run dedupe:check
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/*
 * Baseline после D69–D73 и sheets-сессии (0.55.1-rc.2, 2026-12-17): на
 * предыдущем зелёном прогоне (16.12) было 43 клона / 685 строк, но волна
 * D69–D73 добавила десятки тестовых файлов с общим boilerplate (настройка
 * редактора сцены, фикстуры диорамы, нок/окно), а sheets-сессия — тесты
 * строк листа. Полный verify после этих коммитов не запускался, поэтому
 * рост остался незамеченным; фактический замер на HEAD ba73e17d —
 * 155 клонов / 2847 строк (из них 118 клонов / 2236 строк в тестах).
 * Храповик зафиксирован на фактическом уровне; долг по выносу тестового
 * boilerplate — в `_BACKLOG.md` («Техдолг систем»), снижать только вниз.
 * После волны scene v7 (D74a) тестовые фикстуры вынесены в `tests/support/*`,
 * и замер снизился до 118 клонов / 2259 строк (из них 40 — старые файлы вне
 * scene); потолок опущен до фактического.
 */
/*
 * D94 (0.57.1-rc.6): новые тесты/хелперы стен и перекрытий вынесли общие
 * куски в `tests/support/scene-svg-layer.ts`, `tests/visual/scene-object-order.ts`
 * и `openDarkTv`, а `primitiveBounds`/`primitiveMoveBounds` в `ops/edit.ts`
 * делегируют в `world-geometry`, поэтому замер снизился до 116 клонов /
 * 2150 строк; потолок опущен до фактического.
 */
const MAX_DUPLICATED_LINES = 2150;
const MAX_CLONES = 116;

const ALLOWLIST = [
  { path: 'src/games/', reason: 'независимые редакции (D10)' },
  { path: 'tests/unit/fixtures/', reason: 'игровые фикстуры' },
  { path: 'public/vendor/', reason: 'вендорная копия SheetJS' },
  { path: 'src/lib/i18n/translations.', reason: 'ключевой каркас en/ru' },
  { path: '.generated.', reason: 'генерация из манифестов' },
  {
    path: 'src/app/join/',
    reason:
      'страница подтверждения повторяет каркас UI-импортов карточки настроек; ' +
      'клон — импорты примитивов, а не логика',
  },
  {
    path: 'src/components/scene/properties/',
    reason:
      'панели инспектора сцены делят набор UI-примитивов; клон — импорты, а не логика',
  },
  {
    path: 'src/lib/openapi/',
    reason:
      'OpenAPI-спека: одинаковые блоки стандартных ответов/схем — данные контракта, ' +
      'а не дублирование логики; домены специально независимы',
  },
];

const IGNORE = [
  '**/src/games/**',
  '**/__screenshots__/**',
  '**/*.generated.*',
  '**/translations.*.ts',
  '**/fixtures/**',
  '**/node_modules/**',
  '**/.next/**',
  '**/public/vendor/**',
  // лицензии OFL у двух шрифтов совпадают по тексту; это не дублирование кода
  '**/OFL-*.txt',
];

function isAllowed(file) {
  return ALLOWLIST.some((entry) => file.includes(entry.path));
}

const output = mkdtempSync(join(tmpdir(), 'dcs-jscpd-'));
try {
  const result = spawnSync(
    join(ROOT, 'node_modules/.bin/jscpd'),
    [
      'src',
      'tests',
      'scripts',
      '--ignore',
      IGNORE.join(','),
      '--min-lines',
      '8',
      '--min-tokens',
      '70',
      '--reporters',
      'json',
      '--output',
      output,
      '--silent',
    ],
    { cwd: ROOT, encoding: 'utf8' },
  );

  if (result.error) {
    console.error(`dedupe: jscpd не запустился: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(result.stderr || result.stdout || 'dedupe: jscpd failed');
    process.exit(result.status ?? 1);
  }

  const report = JSON.parse(
    readFileSync(join(output, 'jscpd-report.json'), 'utf8'),
  );
  const duplicates = (report.duplicates ?? []).filter(
    (clone) =>
      !isAllowed(clone.firstFile.name) && !isAllowed(clone.secondFile.name),
  );
  const lines = duplicates.reduce((sum, clone) => sum + clone.lines, 0);
  const clones = duplicates.length;

  console.log(
    `dedupe: ${clones} клонов / ${lines} строк ` +
      `(порог ${MAX_CLONES} / ${MAX_DUPLICATED_LINES})`,
  );
  for (const entry of ALLOWLIST) {
    console.log(`  allowlist: ${entry.path} — ${entry.reason}`);
  }

  if (clones > MAX_CLONES || lines > MAX_DUPLICATED_LINES) {
    const top = [...duplicates].sort((a, b) => b.lines - a.lines).slice(0, 10);
    for (const clone of top) {
      console.error(
        `  ${clone.firstFile.name}:${clone.firstFile.start} ↔ ` +
          `${clone.secondFile.name}:${clone.secondFile.start} ` +
          `(${clone.lines} строк)`,
      );
    }
    console.error(
      'dedupe: рост дублирования — разберите клон или обновите baseline',
    );
    process.exit(1);
  }
} finally {
  rmSync(output, { recursive: true, force: true });
}
