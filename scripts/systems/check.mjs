#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/systems/check.mjs — границы систем и бюджеты файлов
 * ============================================================================
 *
 *  Система — это папка/группа файлов с ответственностью и правилами импорта
 *  (docs/systems.md). tsc и ESLint не видят направления зависимости между
 *  папками, поэтому без этого шага границы существуют «по договорённости»:
 *  сцена снова начнёт импортировать стол, а hot-spot вырастет молча.
 *
 *  Что проверяется:
 *    1. edge   — импорт из enforced-системы в систему, которой нет в
 *                `mayDependOn` (например, scene → parties запрещён);
 *    2. deep   — импорт в чужую систему не через её `publicEntries`
 *                (`@/lib/parties/scenes` вместо `@/lib/parties`);
 *    3. cycle  — сильно связная группа enforced-систем: циклы между
 *                системами запрещены;
 *    4. budget — строки файла приложения: новые файлы ≤ defaultMaxLines,
 *                существующие «толстяки» — только вниз (потолок в
 *                `budgets.json`).
 *
 *  Легаси-нарушения живут только в `allowlist.json` с `max`, `reason` и
 *  `removeBy`; пустая запись — ошибка, превышение `max` — ошибка. Храповик:
 *  список может только уменьшаться.
 *
 *  Использование:
 *    npm run systems:check          # проверка (шаг npm run verify)
 *    node scripts/systems/check.mjs --json
 *
 *  Связано: scripts/systems/systems.json, allowlist.json, budgets.json,
 *           docs/systems.md, docs/testing.md, docs/development.md.
 * ============================================================================
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { extractSpecifiers } from '../plugins/lib/scan.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

const SOURCE_RE = /\.(ts|tsx)$/;
const IGNORED_DIRS = new Set(['node_modules', '.next', '.git']);

/** Превращает путь-шаблон (`*` в пределах сегмента, `/`-префикс) в RegExp. */
export function patternToRegExp(pattern) {
  const isPrefix = pattern.endsWith('/');
  const escaped = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  // Префикс каталога: `src/lib/api/` покрывает всё внутри, но не сам путь.
  // Точный путь или glob должны совпасть целиком, иначе `scene-*.ts`
  // неожиданно матчил бы `scene-types.tsx`.
  return new RegExp(`^${escaped}${isPrefix ? '' : '$'}`);
}

function matchesAny(file, patterns) {
  return patterns.some((pattern) => patternToRegExp(pattern).test(file));
}

/** Система файла: первое совпадение в порядке `systems.json`. */
export function systemOfFile(file, systems) {
  const normalized = file.split('\\').join('/');
  for (const system of systems) {
    if (matchesAny(normalized, system.paths)) return system;
  }
  return null;
}

/** Публичный вход системы: `*` — вся система, префикс — каталог, иначе файл. */
export function isPublicEntry(system, file) {
  if (system.publicEntries.includes('*')) return true;
  const normalized = file.split('\\').join('/');
  return system.publicEntries.some((entry) =>
    patternToRegExp(entry).test(normalized),
  );
}

/**
 * Проверяет импорты между системами.
 *
 * @param {{ imports: {from: string, to: string}[], systems: object[] }} input
 * @returns {{ edges: {from: string, to: string, count: number}[],
 *             violations: {rule: string, from: string, to: string, count: number}[] }}
 */
export function evaluateImports({ imports, systems }) {
  const edges = new Map();
  const violations = new Map();
  const byId = new Map(systems.map((system) => [system.id, system]));

  for (const item of imports) {
    const from = systemOfFile(item.from, systems);
    const to = systemOfFile(item.to, systems);
    if (!from || !to || from.id === to.id) continue;
    const edgeKey = `${from.id}->${to.id}`;
    edges.set(edgeKey, (edges.get(edgeKey) ?? 0) + 1);

    let rule = null;
    if (!from.mayDependOn.includes(to.id)) {
      rule = 'edge';
    } else if (!isPublicEntry(to, item.to)) {
      rule = 'deep';
    }
    if (!rule) continue;
    const key = `${rule}:${edgeKey}`;
    violations.set(key, (violations.get(key) ?? 0) + 1);
  }

  return {
    edges: [...edges].map(([key, count]) => {
      const [from, to] = key.split('->');
      return { from, to, count };
    }),
    violations: [...violations].map(([key, count]) => {
      const [rule, edge] = key.split(':');
      const [from, to] = edge.split('->');
      return { rule, from, to, count };
    }),
    byId,
  };
}

/**
 * Сильно связные группы enforced-систем с взаимными импортами (циклы).
 * @param {{ edges: {from: string, to: string}[], enforced: string[] }} input
 * @returns {{ ids: string[], key: string }[]}
 */
export function findCycles({ edges, enforced }) {
  const adjacency = new Map(enforced.map((id) => [id, new Set()]));
  for (const edge of edges) {
    if (!adjacency.has(edge.from) || !adjacency.has(edge.to)) continue;
    adjacency.get(edge.from).add(edge.to);
  }

  // Тарьян: ищем компоненты сильной связности; self-loop тоже цикл.
  let index = 0;
  const indexes = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const components = [];

  const connect = (node) => {
    indexes.set(node, index);
    low.set(node, index);
    index += 1;
    stack.push(node);
    onStack.add(node);

    for (const next of adjacency.get(node) ?? []) {
      if (!indexes.has(next)) {
        connect(next);
        low.set(node, Math.min(low.get(node), low.get(next)));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node), indexes.get(next)));
      }
    }

    if (low.get(node) !== indexes.get(node)) return;
    const component = [];
    let current;
    do {
      current = stack.pop();
      onStack.delete(current);
      component.push(current);
    } while (current !== node);
    const selfLoop = component.length === 1 && adjacency.get(node)?.has(node);
    if (component.length > 1 || selfLoop) components.push(component.sort());
  };

  for (const id of enforced) if (!indexes.has(id)) connect(id);
  return components.map((ids) => ({ ids, key: ids.join(',') }));
}

/**
 * Бюджеты строк: новые файлы ≤ defaultMaxLines, исключения — не выше потолка.
 *
 * @param {{ files: {path: string, lines: number}[], budgets: object }} input
 * @returns {{ violations: {path: string, lines: number, max: number, reason: string}[],
 *             stale: {path: string, reason: string}[] }}
 */
export function evaluateBudgets({ files, budgets }) {
  const exceptions = new Map(
    budgets.exceptions.map((entry) => [entry.path, entry]),
  );
  const violations = [];
  const stale = [];
  const seen = new Set();

  for (const file of files) {
    const normalized = file.path.split('\\').join('/');
    const exception = exceptions.get(normalized);
    if (exception) {
      seen.add(normalized);
      if (file.lines > exception.max) {
        violations.push({
          path: normalized,
          lines: file.lines,
          max: exception.max,
          reason: exception.reason,
        });
      } else if (file.lines <= budgets.defaultMaxLines) {
        stale.push({
          path: normalized,
          reason: `файл уже ≤ ${budgets.defaultMaxLines} строк — уберите исключение`,
        });
      }
      continue;
    }
    if (file.lines > budgets.defaultMaxLines) {
      violations.push({
        path: normalized,
        lines: file.lines,
        max: budgets.defaultMaxLines,
        reason: 'новый файл больше общего бюджета',
      });
    }
  }

  for (const path of exceptions.keys()) {
    if (!seen.has(path)) {
      stale.push({ path, reason: 'файла с исключением нет — уберите запись' });
    }
  }
  return { violations, stale };
}

/** Проверяет записи allowlist: обязательные поля и отсутствие дублей. */
export function validateAllowlist(entries) {
  const errors = [];
  const keys = new Set();
  const rules = new Set(['edge', 'deep', 'cycle']);
  for (const entry of entries) {
    const key = `${entry.rule}:${entry.from}:${entry.to}`;
    if (!rules.has(entry.rule)) errors.push(`${key}: неизвестное правило`);
    if (!Number.isInteger(entry.max) || entry.max <= 0) {
      errors.push(`${key}: max должен быть положительным целым`);
    }
    if (!entry.reason?.trim()) errors.push(`${key}: нет reason`);
    if (!entry.removeBy?.trim()) errors.push(`${key}: нет removeBy`);
    if (entry.rule !== 'cycle' && !entry.to?.trim()) {
      errors.push(`${key}: для edge/deep нужен to`);
    }
    if (keys.has(key)) errors.push(`${key}: запись продублирована`);
    keys.add(key);
  }
  return errors;
}

/**
 * Сверяет фактические нарушения с allowlist: превышение — ошибка, неиспро-
 *льзованная запись — ошибка, запас под потолком — подсказка опустить max.
 *
 * @param {{ violations: object[], entries: object[] }} input
 */
export function applyAllowlist({ violations, entries }) {
  const allowed = new Map(
    entries.map((entry) => [`${entry.rule}:${entry.from}:${entry.to}`, entry]),
  );
  const unresolved = [];
  const exceeded = [];
  const notes = [];
  const used = new Set();

  for (const violation of violations) {
    const key = `${violation.rule}:${violation.from}:${violation.to}`;
    const entry = allowed.get(key);
    if (!entry) {
      unresolved.push(violation);
      continue;
    }
    used.add(key);
    if (violation.count > entry.max) {
      exceeded.push({ ...violation, max: entry.max });
    } else if (violation.count < entry.max) {
      notes.push(
        `${key}: ${violation.count} < max ${entry.max} — опустите max в allowlist`,
      );
    }
  }
  const unused = entries
    .filter((entry) => !used.has(`${entry.rule}:${entry.from}:${entry.to}`))
    .map((entry) => `${entry.rule}:${entry.from}:${entry.to}`);

  return { unresolved, exceeded, unused, notes };
}

// ─── Сбор данных из репозитория ─────────────────────────────────────────────

function listSourceFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...listSourceFiles(full));
      continue;
    }
    if (SOURCE_RE.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      found.push(relative(ROOT, full).split('\\').join('/'));
    }
  }
  return found;
}

function resolveImport(fromFile, specifier) {
  let base;
  if (specifier.startsWith('@/')) {
    base = join(ROOT, 'src', specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    base = resolve(ROOT, dirname(fromFile), specifier);
  } else {
    return null;
  }
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return relative(ROOT, candidate).split('\\').join('/');
    }
  }
  return null;
}

function isExcludedBudgetPath(file, budgets) {
  return budgets.exclude.some((pattern) =>
    pattern.includes('/')
      ? patternToRegExp(pattern).test(file)
      : new RegExp(
          `^${pattern.replace(/[*.]/g, (char) => (char === '*' ? '[^/]*' : '\\.'))}$`,
        ).test(file.slice(file.lastIndexOf('/') + 1)),
  );
}

function collectBudgetFiles(budgets) {
  const files = [];
  for (const file of listSourceFiles(join(ROOT, 'src'))) {
    if (!budgets.scope.some((prefix) => file.startsWith(prefix))) continue;
    if (isExcludedBudgetPath(file, budgets)) continue;
    if (!SOURCE_RE.test(file)) continue;
    const text = readFileSync(join(ROOT, file), 'utf8');
    files.push({ path: file, lines: text.split('\n').length - 1 });
  }
  return files;
}

export function analyze(options = {}) {
  const root = options.root ?? ROOT;
  const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
  const config = read('scripts/systems/systems.json');
  const allowlist = read('scripts/systems/allowlist.json').entries;
  const budgets = read('scripts/systems/budgets.json');

  const systems = config.systems;
  const enforced = systems
    .filter((system) => system.status === 'enforced')
    .map((system) => system.id);
  const files = listSourceFiles(join(root, 'src')).filter((file) =>
    systems.some((system) => matchesAny(file, system.paths)),
  );

  const imports = [];
  for (const file of files) {
    const source = readFileSync(join(root, file), 'utf8');
    for (const specifier of extractSpecifiers(source)) {
      const target = resolveImport(join(root, file), specifier);
      if (target) imports.push({ from: file, to: target });
    }
  }

  const checked = evaluateImports({ imports, systems });
  const enforcement = new Set(enforced);
  const violations = checked.violations.filter((violation) =>
    enforcement.has(violation.from),
  );
  const cycles = findCycles({ edges: checked.edges, enforced }).map(
    (cycle) => ({
      rule: 'cycle',
      from: cycle.key,
      to: '',
      count: 1,
    }),
  );
  const allowlistErrors = validateAllowlist(allowlist);
  const verdict = applyAllowlist({
    violations: [...violations, ...cycles],
    entries: allowlist,
  });
  const budgetCheck = evaluateBudgets({
    files: collectBudgetFiles(budgets),
    budgets,
  });
  return {
    systems: systems.map(({ id, title, status }) => ({ id, title, status })),
    enforced,
    edges: checked.edges,
    violations,
    cycles,
    allowlistErrors,
    ...verdict,
    allowlist,
    budgets: {
      ...budgetCheck,
      defaultMaxLines: budgets.defaultMaxLines,
      exceptions: budgets.exceptions.length,
    },
  };
}

function printHuman(result) {
  const allowed = new Map(
    result.allowlist.map((entry) => [
      `${entry.rule}:${entry.from}:${entry.to}`,
      entry,
    ]),
  );
  const enforced = new Set(result.enforced);
  console.log('Системы:');
  for (const system of result.systems) {
    console.log(
      `  ${system.status === 'enforced' ? '•' : '·'} ${system.id} — ${system.title} (${system.status})`,
    );
  }

  const violationOf = (rule, from, to) =>
    result.violations.find(
      (violation) =>
        violation.rule === rule &&
        violation.from === from &&
        violation.to === to,
    );
  const mark = (rule, from, to) => {
    const violation = violationOf(rule, from, to);
    if (!violation) return enforced.has(from) ? '✓' : '·';
    const entry = allowed.get(`${rule}:${from}:${to}`);
    if (!entry) return '✗';
    return violation.count > entry.max ? '✗' : '!';
  };

  console.log(`\nИмпорты между системами: ${result.edges.length} рёбер`);
  const sortedEdges = [...result.edges].sort((a, b) =>
    `${a.from}->${a.to}`.localeCompare(`${b.from}->${b.to}`),
  );
  for (const edge of sortedEdges) {
    console.log(
      `  ${mark('edge', edge.from, edge.to)} ${edge.from} → ${edge.to}: ${edge.count}`,
    );
  }
  for (const cycle of result.cycles) {
    const entry = allowed.get(`cycle:${cycle.from}:${cycle.to}`);
    const icon = entry ? '!' : '✗';
    console.log(`  ${icon} цикл: ${cycle.from}`);
  }

  const budgetFiles =
    result.budgets.violations.length + result.budgets.stale.length;
  console.log(
    `\nБюджеты: новые файлы ≤ ${result.budgets.defaultMaxLines} строк, ` +
      `исключений ${result.budgets.exceptions}, проблем ${budgetFiles}`,
  );

  const problems = [
    ...result.unresolved.map(
      (v) => `${v.rule}: ${v.from} → ${v.to}: ${v.count} (нет в allowlist)`,
    ),
    ...result.exceeded.map(
      (v) => `${v.rule}: ${v.from} → ${v.to}: ${v.count} > max ${v.max}`,
    ),
    ...result.unused.map(
      (key) => `${key}: запись allowlist не используется — удалите её`,
    ),
    ...result.allowlistErrors,
    ...result.budgets.violations.map(
      (v) => `бюджет: ${v.path}: ${v.lines} > ${v.max} (${v.reason})`,
    ),
    ...result.budgets.stale.map((v) => `бюджет: ${v.path}: ${v.reason}`),
  ];
  for (const note of result.notes) console.log(`  · ${note}`);
  if (problems.length > 0) {
    console.error('\n✗ Границы систем и бюджеты нарушены:');
    for (const problem of problems) console.error(`  - ${problem}`);
    return 1;
  }
  console.log('\n✓ Границы систем и бюджеты в порядке');
  return 0;
}

export function run({ json = false, root = ROOT } = {}) {
  const result = analyze({ root });
  const code = json ? (hasProblems(result) ? 1 : 0) : printHuman(result);
  if (json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return code;
}

function hasProblems(result) {
  return (
    result.unresolved.length > 0 ||
    result.exceeded.length > 0 ||
    result.unused.length > 0 ||
    result.allowlistErrors.length > 0 ||
    result.budgets.violations.length > 0 ||
    result.budgets.stale.length > 0
  );
}

const invokedDirectly =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  process.exit(run({ json: process.argv.includes('--json') }));
}
