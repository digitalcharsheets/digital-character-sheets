#!/usr/bin/env node
// ============================================================================
//  scripts/perf/render-docs.mjs — таблицы бюджетов из perf/budgets.json
//
//  Заменяет блок между <!-- PERF_BUDGETS:START --> и <!-- PERF_BUDGETS:END -->
//  в docs/testing.md. `--check` только сверяет (exit 1 при расхождении);
//  unit-тест `tests/unit/perf-budgets.test.ts` дублирует проверку в verify.
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BUDGETS_END,
  BUDGETS_START,
  budgetsDocsBlock,
  readBudgets,
} from '../lib/perf-budgets.mjs';

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
);
const DOCS = path.join(ROOT, 'docs', 'testing.md');

function main() {
  const check = process.argv.includes('--check');
  const budgets = readBudgets();
  const block = budgetsDocsBlock(budgets);
  const text = fs.readFileSync(DOCS, 'utf8');
  const start = text.indexOf(BUDGETS_START);
  const end = text.indexOf(BUDGETS_END);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(
      `в docs/testing.md нет маркеров ${BUDGETS_START} / ${BUDGETS_END}`,
    );
  }
  const next = `${text.slice(0, start)}${block}${text.slice(end + BUDGETS_END.length)}`;
  if (next === text) {
    console.log('render-docs: таблицы бюджетов уже совпадают');
    return;
  }
  if (check) {
    console.error(
      'render-docs: docs/testing.md расходится с perf/budgets.json; запустите node scripts/perf/render-docs.mjs',
    );
    process.exitCode = 1;
    return;
  }
  fs.writeFileSync(DOCS, next);
  console.log('render-docs: таблицы бюджетов в docs/testing.md обновлены');
}

main();
