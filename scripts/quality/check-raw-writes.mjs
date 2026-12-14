#!/usr/bin/env node
/**
 * ============================================================================
 *  scripts/quality/check-raw-writes.mjs — сырые записи мимо storage
 * ============================================================================
 *
 *  JSON и перезаписываемый текст пишутся только через `writeJsonAtomic` /
 *  `writeTextAtomic` (`src/lib/storage/`): temp рядом, fsync, rename, сброс
 *  кэша, один `.bak`. Прямой `fs.writeFile`/`rename` из домена теряет все эти
 *  гарантии незаметно — гейт ловит такие вызовы и требует либо переноса на
 *  примитив, либо записи в allowlist с причиной и сроком.
 *
 *  Что считается сырой записью:
 *    • вызовы `writeFile`, `appendFile`, `rename`, `copyFile`, `createWriteStream`,
 *      их `*Sync`-варианты — через namespace/default-импорт `fs`, `node:fs`,
 *      `fs/promises`, `node:fs/promises` или именованный импорт оттуда.
 *  Что НЕ считается (и почему):
 *    • те же вызовы из `src/lib/storage/` — там примитив и живёт;
 *    • `mkdir`, `unlink`, `rm` — это не запись содержимого;
 *    • вызовы в тестах (`tests/`, `*.test.ts`, `*.spec.ts`) — тесты создают
 *      фикстуры;
 *    • вызовы в `scripts/` — операторский инструмент, не рантайм сервера.
 *
 *  Исключения — `scripts/quality/raw-write-allowlist.json`: файл + потолок
 *  вызовов + `reason` + `removeBy`. Храповик: новый вызов без записи, рост
 *  сверх потолка и запись, которой уже нечего объяснять, — ошибка.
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
  'createWriteStream',
]);

function listSources(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listSources(full));
    else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec)\.tsx?$/.test(entry.name)
    ) {
      found.push(full);
    }
  }
  return found;
}

/** Сырые вызовы записи в одном файле: имена функций и количество. */
export function findRawWrites(sourceText, fileName) {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
  );
  const namespaces = new Set();
  const namedImports = new Set();

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier;
    if (!ts.isStringLiteral(specifier) || !FS_MODULES.has(specifier.text)) {
      continue;
    }
    const clause = statement.importClause;
    if (!clause) continue;
    if (clause.name) namespaces.add(clause.name.text);
    const bindings = clause.namedBindings;
    if (!bindings) continue;
    if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    if (ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        const imported = element.propertyName ?? element.name;
        if (RAW_CALLS.has(imported.text)) namedImports.add(element.name.text);
      }
    }
  }

  const calls = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      let name = null;
      if (ts.isIdentifier(callee)) {
        if (namedImports.has(callee.text)) name = callee.text;
      } else if (
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        namespaces.has(callee.expression.text) &&
        RAW_CALLS.has(callee.name.text)
      ) {
        name = callee.name.text;
      }
      if (name) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile),
        );
        calls.push({ name, line: line + 1 });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return calls;
}

function walkWrites() {
  const result = [];
  for (const file of listSources(path.join(ROOT, 'src'))) {
    if (file.startsWith(STORAGE_DIR + path.sep)) continue;
    const relative = path.relative(ROOT, file).split(path.sep).join('/');
    const calls = findRawWrites(fs.readFileSync(file, 'utf8'), file);
    if (calls.length > 0) result.push({ file: relative, calls });
  }
  return result.sort((a, b) => a.file.localeCompare(b.file));
}

function validateAllowlist(entries) {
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
          )}) — используйте writeJsonAtomic/writeTextAtomic или внесите в allowlist`,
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
