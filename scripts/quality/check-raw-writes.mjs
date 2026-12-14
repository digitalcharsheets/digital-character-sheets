#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/quality/check-raw-writes.mjs — сырые записи мимо storage
 * ============================================================================
 *
 *  Весь рантайм пишет только через `src/lib/storage/`: `writeJsonAtomic` /
 *  `writeTextAtomic` (temp рядом, fsync, rename, сброс кэша, один `.bak`),
 *  `appendText` (append-only журналы), `writeSecretFile`/`writeSecretFileSync`
 *  (`wx`+0600 или overwrite через temp+fsync+rename), `movePath`/`copyPath`
 *  (EXDEV-безопасные перемещение и копирование). Прямой `fs.writeFile` /
 *  `rename` / `cp` из домена теряет эти гарантии незаметно — гейт ловит такие
 *  вызовы и требует переноса на примитив storage.
 *
 *  Что считается сырой записью:
 *    • вызовы `writeFile`, `appendFile`, `rename`, `copyFile`, `cp`, `write`,
 *      `writev`, `createWriteStream` и их `*Sync`-варианты — через
 *      namespace/default-импорт `fs`, `node:fs`, `fs/promises`,
 *      `node:fs/promises`, именованный импорт оттуда или `fs.promises.*`
 *      (включая `import { promises as fsp } from 'node:fs'`);
 *    • `open`/`openSync` из этих же модулей со строковым флагом записи
 *      (`w`, `a`, `x`, `+`); `open(path, 'r')` — чтение и не считается;
 *    • `write`/`writeFile`/`appendFile`/`writev` на handle, полученном из
 *      такого write-`open` (`const handle = await fs.open(file, 'a')`);
 *    • динамический `import('fs…')` и `require('fs…')`: обход статического
 *      импорта запрещён целиком (читать fs тоже можно только статически).
 *
 *  Что НЕ считается (и почему):
 *    • вызовы из `src/lib/storage/` — там примитивы и живут;
 *    • `mkdir`, `unlink`, `rm`, `rmdir`, `chmod` — это не запись содержимого;
 *    • вызовы в тестах (`tests/`, `*.test.ts`, `*.spec.ts`) — тесты создают
 *      фикстуры;
 *    • вызовы в `scripts/` и `src/games/<id>/scripts/` — операторский и
 *      сборочный тулинг (генераторы данных плагинов), не рантайм сервера;
 *    • `src/lib/storage/**` — единственное место, где допустим `open('w')`.
 *
 *  Область сканирования: рантайм `.ts/.tsx/.mjs/.js` в `src` вне storage,
 *  тестов и генераторов. `.mjs`/`.js` включены, чтобы билд-скрипт или
 *  воркер, перенесённый в `src`, не стал дырой.
 *
 *  Allowlist `scripts/quality/raw-write-allowlist.json` пуст: у каждой сырой
 *  записи есть хелпер storage, новых исключений нет. Формат записи (если
 *  когда-нибудь понадобится): файл + потолок вызовов + `reason` + `removeBy`;
 *  храповик по-прежнему ловит новый файл, рост сверх потолка и неиспользуемую
 *  запись.
 *
 *  Использование:
 *    npm run raw-writes:check
 *    node scripts/quality/check-raw-writes.mjs --json
 *
 *  Связано: scripts/quality/raw-write-allowlist.json, scripts/predeploy.sh,
 *           docs/storage.md, tests/unit/raw-writes-check.test.ts.
 * ============================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const ALLOWLIST_FILE = path.join(HERE, 'raw-write-allowlist.json');
const STORAGE_DIR = path.join(ROOT, 'src/lib/storage');

const FS_MODULES = new Set([
  'fs',
  'node:fs',
  'fs/promises',
  'node:fs/promises',
]);

const RAW_CALLS = new Set([
  'writeFile',
  'writeFileSync',
  'appendFile',
  'appendFileSync',
  'rename',
  'renameSync',
  'copyFile',
  'copyFileSync',
  'cp',
  'cpSync',
  'write',
  'writeSync',
  'writev',
  'writevSync',
  'createWriteStream',
]);

const OPEN_CALLS = new Set(['open', 'openSync']);

/** Методы записи на handle, полученном из write-`open`. */
const HANDLE_WRITE_METHODS = new Set([
  'write',
  'writeFile',
  'appendFile',
  'writev',
]);

/**
 * Строковый флаг записи: `w`, `a`, `x` создают/пишут, `+` открывает на
 * чтение и запись (`r+` тоже пишет). `'r'` и `'rs'` — только чтение.
 */
const WRITE_FLAG_RE = /[wax+]/;

const SOURCE_FILE_RE = /\.(ts|tsx|mjs|js)$/;
const TEST_FILE_RE = /\.(test|spec)\.(ts|tsx|mjs|js)$/;
/** Генераторы данных плагинов — сборочный тулинг, как `scripts/**`. */
const NON_RUNTIME_SOURCE_RE = /^src\/games\/[^/]+\/scripts\//;

export function listSources(dir = path.join(ROOT, 'src')) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...listSources(full));
      continue;
    }
    if (!SOURCE_FILE_RE.test(entry.name)) continue;
    if (TEST_FILE_RE.test(entry.name)) continue;
    const relative = path.relative(ROOT, full).split(path.sep).join('/');
    if (NON_RUNTIME_SOURCE_RE.test(relative)) continue;
    found.push(full);
  }
  return found;
}

function unwrapExpression(node) {
  let current = node;
  while (current) {
    if (ts.isParenthesizedExpression(current)) {
      current = current.expression;
      continue;
    }
    if (ts.isAwaitExpression(current)) {
      current = current.expression;
      continue;
    }
    break;
  }
  return current;
}

function isWriteFlag(node) {
  return ts.isStringLiteral(node) && WRITE_FLAG_RE.test(node.text);
}

function hasWriteFlag(parameters) {
  return parameters.length > 1 && isWriteFlag(parameters[1]);
}

/**
 * Сырые вызовы записи в одном файле: имена функций и строки. Экспортируется
 * для тестов детектора; `fileName` важен для определения ScriptKind (`.mjs`).
 */
export function findRawWrites(sourceText, fileName) {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );
  /** Локальное имя → вид импортированного модуля: `fs` или `promises`. */
  const namespaces = new Map();
  /** `import { promises as fsp } from 'node:fs'` → локальное имя fsp. */
  const promisesAliases = new Set();
  /** Локальное имя именованного импорта → каноническое имя вызова. */
  const namedImports = new Map();

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier;
    if (!ts.isStringLiteral(specifier) || !FS_MODULES.has(specifier.text)) {
      continue;
    }
    const moduleKind =
      specifier.text === 'fs' || specifier.text === 'node:fs'
        ? 'fs'
        : 'promises';
    const clause = statement.importClause;
    if (!clause) continue;
    if (clause.name) namespaces.set(clause.name.text, moduleKind);
    const bindings = clause.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) {
      namespaces.set(bindings.name.text, moduleKind);
    } else if (ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        const imported = (element.propertyName ?? element.name).text;
        const local = element.name.text;
        if (imported === 'promises') {
          promisesAliases.add(local);
        } else if (RAW_CALLS.has(imported) || OPEN_CALLS.has(imported)) {
          namedImports.set(local, imported);
        }
      }
    }
  }

  const methodResult = (method) => {
    if (RAW_CALLS.has(method)) return { type: 'raw', name: method };
    if (OPEN_CALLS.has(method)) return { type: 'open', name: method };
    return null;
  };

  /**
   * Разобрать вызываемое выражение: именованный импорт, `ns.method`,
   * `fs.promises.method` или `promisesAlias.method`. Возвращает каноническое
   * имя (алиас `writeFile as wf` сообщается как `writeFile`).
   */
  const resolveCallee = (callee) => {
    if (ts.isIdentifier(callee)) {
      const canonical = namedImports.get(callee.text);
      if (!canonical) return null;
      return OPEN_CALLS.has(canonical)
        ? { type: 'open', name: canonical }
        : { type: 'raw', name: canonical };
    }
    if (!ts.isPropertyAccessExpression(callee)) return null;
    const method = callee.name.text;
    const target = callee.expression;
    // `fs.promises.method`: свойство `promises` у namespace из fs/node:fs.
    if (
      ts.isPropertyAccessExpression(target) &&
      target.name.text === 'promises' &&
      ts.isIdentifier(target.expression) &&
      namespaces.get(target.expression.text) === 'fs'
    ) {
      return methodResult(method);
    }
    if (ts.isIdentifier(target)) {
      const kind = namespaces.get(target.text);
      if (
        kind === 'fs' ||
        kind === 'promises' ||
        promisesAliases.has(target.text)
      ) {
        return methodResult(method);
      }
    }
    return null;
  };

  // Handle от write-open: `const h = await fs.open(f, 'a')`. Собираем отдельным
  // проходом до вызовов, чтобы `h.write(...)` не зависел от порядка обхода.
  const writeHandles = new Set();
  const noteHandleBinding = (nameNode, initializer) => {
    if (!ts.isIdentifier(nameNode) || !initializer) return;
    const value = unwrapExpression(initializer);
    if (!ts.isCallExpression(value)) return;
    const resolved = resolveCallee(value.expression);
    if (!resolved || resolved.type !== 'open') return;
    if (!hasWriteFlag(value.arguments)) return;
    writeHandles.add(nameNode.text);
  };
  const collectHandles = (node) => {
    if (ts.isVariableDeclaration(node)) {
      noteHandleBinding(node.name, node.initializer);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left)
    ) {
      noteHandleBinding(node.left, node.right);
    }
    ts.forEachChild(node, collectHandles);
  };
  collectHandles(sourceFile);

  const calls = [];
  const pushCall = (name, node) => {
    const { line } = sourceFile.getLineAndCharacterOfPosition(
      node.getStart(sourceFile),
    );
    calls.push({ name, line: line + 1 });
  };
  const isDynamicFsImport = (node) => {
    if (node.expression.kind !== ts.SyntaxKind.ImportKeyword) return false;
    const argument = node.arguments[0];
    return ts.isStringLiteral(argument) && FS_MODULES.has(argument.text);
  };
  const isFsRequire = (node) => {
    const callee = node.expression;
    const isRequire =
      (ts.isIdentifier(callee) && callee.text === 'require') ||
      (ts.isPropertyAccessExpression(callee) && callee.name.text === 'require');
    if (!isRequire) return false;
    const argument = node.arguments[0];
    return ts.isStringLiteral(argument) && FS_MODULES.has(argument.text);
  };

  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      if (isDynamicFsImport(node)) {
        pushCall('import', node);
      } else if (isFsRequire(node)) {
        pushCall('require', node);
      } else {
        const resolved = resolveCallee(node.expression);
        if (resolved) {
          if (resolved.type === 'raw') {
            pushCall(resolved.name, node);
          } else if (resolved.type === 'open' && hasWriteFlag(node.arguments)) {
            pushCall(resolved.name, node);
          }
        } else if (
          ts.isPropertyAccessExpression(node.expression) &&
          ts.isIdentifier(node.expression.expression) &&
          writeHandles.has(node.expression.expression.text) &&
          HANDLE_WRITE_METHODS.has(node.expression.name.text)
        ) {
          pushCall(`handle.${node.expression.name.text}`, node);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return calls;
}

function walkWrites() {
  const result = [];
  for (const file of listSources()) {
    if (file.startsWith(STORAGE_DIR + path.sep)) continue;
    const relative = path.relative(ROOT, file).split(path.sep).join('/');
    const calls = findRawWrites(fs.readFileSync(file, 'utf8'), file);
    if (calls.length > 0) result.push({ file: relative, calls });
  }
  return result.sort((a, b) => a.file.localeCompare(b.file));
}

export function validateAllowlist(entries) {
  const errors = [];
  const seen = new Set();
  for (const entry of entries) {
    if (!entry.file?.trim()) errors.push('запись без file');
    if (!Number.isInteger(entry.calls) || entry.calls <= 0) {
      errors.push(`${entry.file}: calls должен быть положительным целым`);
    }
    if (!entry.reason?.trim()) errors.push(`${entry.file}: нет reason`);
    if (!entry.removeBy?.trim()) errors.push(`${entry.file}: нет removeBy`);
    if (seen.has(entry.file))
      errors.push(`${entry.file}: запись продублирована`);
    seen.add(entry.file);
  }
  return errors;
}

export function evaluateRawWrites({ writes, entries }) {
  const allowed = new Map(entries.map((entry) => [entry.file, entry]));
  const problems = [];
  const used = new Set();
  for (const write of writes) {
    const entry = allowed.get(write.file);
    if (!entry) {
      problems.push(
        `${write.file}: ${write.calls.length} сырых вызов(ов) записи вне storage (${write.calls
          .map((call) => `${call.name}:${call.line}`)
          .join(
            ', ',
          )}) — используйте writeJsonAtomic/writeTextAtomic/appendText/writeSecretFile/movePath/copyPath`,
      );
      continue;
    }
    used.add(write.file);
    if (write.calls.length > entry.calls) {
      problems.push(
        `${write.file}: сырых вызовов ${write.calls.length} > allowlist ${entry.calls}`,
      );
    }
  }
  for (const entry of entries) {
    if (!used.has(entry.file)) {
      problems.push(
        `${entry.file}: запись allowlist не используется — удалите её`,
      );
    }
  }
  return { problems, writes };
}

function main() {
  const json = process.argv.includes('--json');
  const allowlist = fs.existsSync(ALLOWLIST_FILE)
    ? JSON.parse(fs.readFileSync(ALLOWLIST_FILE, 'utf8'))
    : { entries: [] };
  const entries = allowlist.entries ?? [];
  const writes = walkWrites();
  const errors = [
    ...validateAllowlist(entries),
    ...evaluateRawWrites({ writes, entries }).problems,
  ];

  if (json) {
    process.stdout.write(
      `${JSON.stringify({ writes, entries, problems: errors }, null, 2)}\n`,
    );
  } else {
    const total = writes.reduce((sum, write) => sum + write.calls.length, 0);
    console.log(`файлов с сырой записью: ${writes.length}, вызовов: ${total}`);
    for (const write of writes) {
      console.log(
        `  ${write.file}: ${write.calls
          .map((call) => `${call.name}@${call.line}`)
          .join(', ')}`,
      );
    }
    if (errors.length > 0) {
      console.error('\n✗ Сырые записи JSON/текста вне storage:');
      for (const error of errors) console.error(`  - ${error}`);
    } else if (entries.length === 0) {
      console.log('\n✓ Сырых записей JSON/текста вне storage нет');
    } else {
      console.log('\n✓ Сырые записи только в allowlist');
    }
  }
  process.exit(errors.length > 0 ? 1 : 0);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
