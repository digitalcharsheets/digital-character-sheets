// ============================================================================
//  scripts/lib/perf-budgets.mjs — единый манифест бюджетов PERF3
//
//  `perf/budgets.json` — единственный источник чисел для `@perf`,
//  `test:load` и `bench`. Модуль читает и валидирует манифест, отдаёт пороги
//  нагрузки и рендерит таблицы для `docs/testing.md`. Никаких дефолтов чисел
//  в коде: отсутствие/порча манифеста — понятная ошибка.
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUDGETS_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'perf',
  'budgets.json',
);

const LOAD_KEYS = new Set(['rps', 'p95Ms', 'p99Ms', 'loopP99Ms']);

function isPositiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isRatio(value) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value < 1
  );
}

/** Проверить структуру манифеста; вернуть список ошибок (пусто — ок). */
export function validateBudgets(budgets) {
  const errors = [];
  const push = (message) => errors.push(message);
  if (!budgets || typeof budgets !== 'object' || Array.isArray(budgets)) {
    return ['манифест должен быть JSON-объектом'];
  }
  if (budgets.version !== 1) push('version должен быть 1');
  if (!budgets.policy || typeof budgets.policy !== 'object') {
    push('нет блока policy');
  } else {
    if (!isRatio(budgets.policy.tolerance))
      push('policy.tolerance должен быть 0…1');
    if (!isRatio(budgets.policy.driftWarn))
      push('policy.driftWarn должен быть 0…1');
    if (!isRatio(budgets.policy.driftFail))
      push('policy.driftFail должен быть 0…1');
    if (!Number.isInteger(budgets.policy.runs) || budgets.policy.runs < 1) {
      push('policy.runs должен быть целым >= 1');
    }
  }
  if (typeof budgets.stand !== 'string' || !budgets.stand.trim()) {
    push('нет stand');
  }
  if (
    typeof budgets.updatedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(budgets.updatedAt)
  ) {
    push('updatedAt должен быть YYYY-MM-DD');
  }

  const web = budgets.web;
  if (!web || typeof web !== 'object') {
    push('нет блока web');
  } else {
    const vitals = web.vitals;
    if (!vitals || typeof vitals !== 'object') {
      push('нет web.vitals');
    } else {
      for (const key of ['lcpMs', 'cls', 'firstInputMs', 'bootRemovedMs']) {
        if (!isPositiveNumber(vitals[key]))
          push(`web.vitals.${key} должен быть > 0`);
      }
    }
    const routes = web.routes;
    if (
      !routes ||
      typeof routes !== 'object' ||
      Object.keys(routes).length === 0
    ) {
      push('нет web.routes');
    } else {
      for (const [route, entry] of Object.entries(routes)) {
        if (!entry || typeof entry !== 'object') {
          push(`web.routes["${route}"] должен быть объектом`);
          continue;
        }
        if (!isPositiveNumber(entry.jsBaselineBytes)) {
          push(`web.routes["${route}"].jsBaselineBytes должен быть > 0`);
        }
        if (!isPositiveNumber(entry.jsBudgetBytes)) {
          push(`web.routes["${route}"].jsBudgetBytes должен быть > 0`);
        } else if (isPositiveNumber(entry.jsBaselineBytes)) {
          const min =
            entry.jsBaselineBytes * (1 + (budgets.policy?.tolerance ?? 0.1));
          if (entry.jsBudgetBytes + 1 < min) {
            push(
              `web.routes["${route}"]: бюджет ${entry.jsBudgetBytes} меньше baseline + tolerance (${Math.round(min)})`,
            );
          }
        }
        for (const metric of ['html', 'rsc']) {
          const baselineKey = `${metric}BaselineBytes`;
          const budgetKey = `${metric}BudgetBytes`;
          const hasBaseline = entry[baselineKey] !== undefined;
          const hasBudget = entry[budgetKey] !== undefined;
          if (hasBaseline !== hasBudget) {
            push(
              `web.routes["${route}"]: ${baselineKey} и ${budgetKey} задаются парой`,
            );
            continue;
          }
          if (!hasBaseline) continue;
          if (!isPositiveNumber(entry[baselineKey])) {
            push(`web.routes["${route}"].${baselineKey} должен быть > 0`);
            continue;
          }
          if (!isPositiveNumber(entry[budgetKey])) {
            push(`web.routes["${route}"].${budgetKey} должен быть > 0`);
            continue;
          }
          const min =
            entry[baselineKey] * (1 + (budgets.policy?.tolerance ?? 0.1));
          if (entry[budgetKey] + 1 < min) {
            push(
              `web.routes["${route}"]: ${budgetKey} ${entry[budgetKey]} меньше baseline + tolerance (${Math.round(min)})`,
            );
          }
        }
      }
    }
    const character = web.character;
    if (!character || typeof character !== 'object') {
      push('нет web.character');
    } else {
      if (!isPositiveNumber(character.inpMs))
        push('web.character.inpMs должен быть > 0');
      if (!Number.isInteger(character.commitsMax) || character.commitsMax < 0) {
        push('web.character.commitsMax должен быть целым >= 0');
      }
    }
    const excel = web.excel;
    if (!excel || typeof excel !== 'object') {
      push('нет web.excel');
    } else if (!isPositiveNumber(excel.longTaskMs)) {
      push('web.excel.longTaskMs должен быть > 0');
    }
    const vendor = web.vendor;
    if (!vendor || typeof vendor !== 'object') {
      push('нет web.vendor');
    } else {
      if (!isPositiveNumber(vendor.miniMinBytes))
        push('web.vendor.miniMinBytes должен быть > 0');
      if (!isPositiveNumber(vendor.miniMaxBytes))
        push('web.vendor.miniMaxBytes должен быть > 0');
      if (
        isPositiveNumber(vendor.miniMinBytes) &&
        isPositiveNumber(vendor.miniMaxBytes) &&
        vendor.miniMinBytes >= vendor.miniMaxBytes
      ) {
        push('web.vendor: miniMinBytes должен быть меньше miniMaxBytes');
      }
      if (!Number.isInteger(vendor.fullStatus) || vendor.fullStatus < 400) {
        push('web.vendor.fullStatus должен быть HTTP-ошибкой (>= 400)');
      }
    }
  }

  const load = budgets.load;
  if (!load || typeof load !== 'object') {
    push('нет блока load');
  } else {
    if (!load.thresholds || typeof load.thresholds !== 'object') {
      push('нет load.thresholds');
    } else {
      for (const [scenario, limits] of Object.entries(load.thresholds)) {
        if (!limits || typeof limits !== 'object') {
          push(`load.thresholds["${scenario}"] должен быть объектом`);
          continue;
        }
        const keys = Object.keys(limits);
        if (keys.length === 0) push(`load.thresholds["${scenario}"] пуст`);
        for (const key of keys) {
          if (!LOAD_KEYS.has(key)) {
            push(`load.thresholds["${scenario}"]: неизвестный ключ ${key}`);
          }
          if (!isPositiveNumber(limits[key])) {
            push(`load.thresholds["${scenario}"].${key} должен быть > 0`);
          }
        }
      }
    }
  }

  const bench = budgets.bench;
  if (!bench || typeof bench !== 'object') {
    push('нет блока bench');
  } else {
    if (!isRatio(bench.warnRatio)) push('bench.warnRatio должен быть 0…1');
    if (!isRatio(bench.failRatio)) push('bench.failRatio должен быть 0…1');
    if (
      isRatio(bench.warnRatio) &&
      isRatio(bench.failRatio) &&
      bench.failRatio >= bench.warnRatio
    ) {
      push('bench.failRatio должен быть меньше bench.warnRatio');
    }
    if (!Array.isArray(bench.entries) || bench.entries.length === 0) {
      push('bench.entries должен быть непустым массивом');
    } else {
      const ids = new Set();
      for (const entry of bench.entries) {
        if (!entry || typeof entry !== 'object') {
          push('bench.entries: элемент должен быть объектом');
          continue;
        }
        if (typeof entry.id !== 'string' || !entry.id)
          push('bench.entries: нет id');
        else if (ids.has(entry.id)) push(`bench.entries: дубль id ${entry.id}`);
        else ids.add(entry.id);
        if (typeof entry.file !== 'string' || !entry.file) {
          push(`bench.entries["${entry.id}"]: нет file`);
        }
        if (
          typeof entry.bench !== 'string' &&
          typeof entry.benchPrefix !== 'string'
        ) {
          push(`bench.entries["${entry.id}"]: нужен bench или benchPrefix`);
        }
        if (!isPositiveNumber(entry.baselineHz)) {
          push(`bench.entries["${entry.id}"]: baselineHz должен быть > 0`);
        }
      }
    }
  }
  return errors;
}

/** Прочитать и провалидировать манифест; ошибки — исключением. */
export function readBudgets(file = BUDGETS_PATH) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`Не прочитан манифест бюджетов ${file}: ${error.message}`);
  }
  let budgets;
  try {
    budgets = JSON.parse(raw);
  } catch (error) {
    throw new Error(
      `Манифест бюджетов ${file} — невалидный JSON: ${error.message}`,
    );
  }
  const errors = validateBudgets(budgets);
  if (errors.length > 0) {
    throw new Error(
      `Манифест бюджетов ${file} не прошёл проверку:\n- ${errors.join('\n- ')}`,
    );
  }
  return budgets;
}

/** Пороги `test:load` из манифеста (только известные ключи сценариев). */
export function loadThresholds(budgets = readBudgets()) {
  const errors = validateBudgets(budgets);
  if (errors.length > 0) {
    throw new Error(
      `Манифест бюджетов не прошёл проверку:\n- ${errors.join('\n- ')}`,
    );
  }
  return budgets.load.thresholds;
}

function formatNumber(value) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function formatBytes(bytes) {
  const mib = bytes / (1024 * 1024);
  return `${formatNumber(bytes)} B (${mib.toFixed(2)} MiB)`;
}

/** Markdown-блок таблиц для docs/testing.md; границы — маркеры ниже. */
export function budgetsDocsBlock(budgets = readBudgets()) {
  const web = budgets.web;
  const lines = [];
  lines.push('<!-- PERF_BUDGETS:START -->');
  lines.push('');
  lines.push(
    `_Сгенерировано из \`perf/budgets.json\` (v${budgets.version}, стенд \`${budgets.stand}\`, обновлён ${budgets.updatedAt}). Не редактировать вручную: \`node scripts/perf/render-docs.mjs\`._`,
  );
  lines.push('');
  lines.push(
    `**Web / \`@perf\`** (baseline ${web.baselineAt}; ${web.source}; допуск +${Math.round((budgets.policy.tolerance ?? 0.1) * 100)} %).`,
  );
  lines.push('');
  lines.push('<!-- prettier-ignore -->');
  lines.push('| Маршрут / метрика | Baseline | Бюджет |');
  lines.push('| --- | --- | --- |');
  for (const [route, entry] of Object.entries(web.routes)) {
    lines.push(
      `| \`${route}\` JS-чанки | ${formatBytes(entry.jsBaselineBytes)} | < **${formatBytes(entry.jsBudgetBytes)}** |`,
    );
    if (entry.htmlBaselineBytes !== undefined) {
      lines.push(
        `| \`${route}\` HTML | ${formatBytes(entry.htmlBaselineBytes)} | < **${formatBytes(entry.htmlBudgetBytes)}** |`,
      );
    }
    if (entry.rscBaselineBytes !== undefined) {
      lines.push(
        `| \`${route}\` RSC (\`self.__next_f\`) | ${formatBytes(entry.rscBaselineBytes)} | < **${formatBytes(entry.rscBudgetBytes)}** |`,
      );
    }
  }
  lines.push(`| LCP | — | < **${web.vitals.lcpMs} мс** |`);
  lines.push(`| CLS | — | < **${web.vitals.cls}** |`);
  lines.push(`| first-input | — | < **${web.vitals.firstInputMs} мс** |`);
  lines.push(`| boot-screen снят | — | < **${web.vitals.bootRemovedMs} мс** |`);
  lines.push(
    `| \`/character/<id>\` INP ввода | — | < **${web.character.inpMs} мс** |`,
  );
  lines.push(
    `| \`/character/<id>\` коммитов на keystroke | — | ≤ **${web.character.commitsMax}** |`,
  );
  lines.push(
    `| Excel-экспорт 60 строк: long task главного потока | — | < **${web.excel.longTaskMs} мс** |`,
  );
  lines.push(
    `| SheetJS mini-бандл | — | **${formatNumber(web.vendor.miniMinBytes)}…${formatNumber(web.vendor.miniMaxBytes)} B**; full → **${web.vendor.fullStatus}** |`,
  );
  lines.push('');
  lines.push(
    `**Нагрузка \`test:load\`** (baseline ${budgets.load.baselineAt}; ${budgets.load.source}; профиль ${budgets.load.profile.vus} VU × ${budgets.load.profile.sheets} листов, ${budgets.load.profile.durationSec} с, warmup ${budgets.load.profile.warmupSec} с).`,
  );
  lines.push('');
  lines.push('<!-- prettier-ignore -->');
  lines.push('| Сценарий | RPS ≥ | p95 ≤ | p99 ≤ | loop p99 ≤ |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const [scenario, limits] of Object.entries(budgets.load.thresholds)) {
    lines.push(
      `| \`${scenario}\` | ${limits.rps ?? '—'} | ${limits.p95Ms ?? '—'} мс | ${limits.p99Ms ?? '—'} мс | ${limits.loopP99Ms ?? '—'} мс |`,
    );
  }
  lines.push('');
  lines.push(
    `**Bench** (Vitest bench; baseline ${budgets.bench.baselineAt}; ${budgets.bench.source}; warn ниже ${Math.round(budgets.bench.warnRatio * 100)} %, fail ниже ${Math.round(budgets.bench.failRatio * 100)} % от baseline).`,
  );
  lines.push('');
  lines.push('<!-- prettier-ignore -->');
  lines.push('| Бенчмарк | Baseline, Hz | Warn < | Fail < |');
  lines.push('| --- | --- | --- | --- |');
  for (const entry of budgets.bench.entries) {
    const name = entry.test
      ? `${entry.test} → ${entry.bench ?? entry.benchPrefix}`
      : (entry.bench ?? entry.benchPrefix);
    lines.push(
      `| ${name} | ${formatNumber(entry.baselineHz)} | ${formatNumber(entry.baselineHz * budgets.bench.warnRatio)} | ${formatNumber(entry.baselineHz * budgets.bench.failRatio)} |`,
    );
  }
  lines.push('');
  lines.push(
    `Политика дрейфа: ${budgets.policy.runs} прогона, медиана; >${Math.round(budgets.policy.driftWarn * 100)} % — warn, >${Math.round(budgets.policy.driftFail * 100)} % — fail; два fail подряд — регрессия. Бюджет меняется только отдельным PR с фактом, датой и причиной.`,
  );
  lines.push('<!-- PERF_BUDGETS:END -->');
  // Без завершающего \n: иначе render-docs добавляет пустую строку при каждом
  // запуске и --check никогда не сходится (суффикс docs начинается с \n).
  return lines.join('\n');
}

export const BUDGETS_START = '<!-- PERF_BUDGETS:START -->';
export const BUDGETS_END = '<!-- PERF_BUDGETS:END -->';
