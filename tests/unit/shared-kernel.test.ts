import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const GAMES_DIR = path.join(ROOT, 'src', 'games');
const SHARED_DIR = path.join(GAMES_DIR, 'shared');
const SOURCE_EXTS = new Set(['.ts', '.tsx']);

function walk(dir: string, skipTests = false): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      if (skipTests && entry.name === 'tests') return [];
      return walk(path.join(dir, entry.name), skipTests);
    }
    return SOURCE_EXTS.has(path.extname(entry.name))
      ? [path.join(dir, entry.name)]
      : [];
  });
}

function importSpecifiers(file: string): string[] {
  const source = fs.readFileSync(file, 'utf8');
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    kind,
  );
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      found.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      found.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function resolveSharedModule(file: string, specifier: string): string | null {
  let resolved: string;
  if (specifier.startsWith('@/')) {
    resolved = path.join(ROOT, 'src', specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    resolved = path.resolve(path.dirname(file), specifier);
  } else {
    return null;
  }
  const relative = path
    .relative(ROOT, resolved)
    .split(path.sep)
    .join('/')
    .replace(/\.(ts|tsx)$/u, '');
  return relative.startsWith('src/games/shared/') ? relative : null;
}

const sharedModules = walk(SHARED_DIR).map((file) =>
  path
    .relative(ROOT, file)
    .split(path.sep)
    .join('/')
    .replace(/\.(ts|tsx)$/u, ''),
);

const plugins = fs
  .readdirSync(GAMES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => {
    const manifestFile = path.join(GAMES_DIR, entry.name, 'plugin.json');
    if (!fs.existsSync(manifestFile)) return [];
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as {
      gameId?: string;
    };
    if (!manifest.gameId) return [];
    return [{ id: entry.name, family: manifest.gameId }];
  });

const sharedImporters = new Map<string, Set<string>>(
  sharedModules.map((module) => [module, new Set<string>()]),
);

for (const plugin of plugins) {
  for (const file of walk(path.join(GAMES_DIR, plugin.id), true)) {
    for (const specifier of importSpecifiers(file)) {
      const shared = resolveSharedModule(file, specifier);
      if (!shared) continue;
      sharedImporters.get(shared)?.add(plugin.family);
    }
  }
}

const families = new Set(plugins.map((plugin) => plugin.family));

describe('shared kernel: только игро-агностичные модули', () => {
  it.skipIf(families.size < 2)(
    'каждый модуль src/games/shared используется минимум двумя семействами игр',
    () => {
      const tooNarrow = sharedModules
        .map((module) => ({
          module,
          families: [...(sharedImporters.get(module) ?? [])].sort(),
        }))
        .filter(({ families: importers }) => importers.length < 2)
        .map(
          ({ module, families: importers }) =>
            `${module}: импортируют только [${importers.join(', ') || 'никто'}]`,
        );
      expect(
        tooNarrow,
        'DH-специфичные помощники должны жить копиями в редакциях, а не в shared',
      ).toEqual([]);
    },
  );
});
