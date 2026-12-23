import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SOURCE_DIRS = ['src', 'tests', 'scripts'];
const SOURCE_EXTS = new Set(['.ts', '.tsx', '.mjs', '.cjs', '.js', '.css']);
const SKIP_DIRS = new Set([
  'node_modules',
  '.next',
  '.git',
  '__screenshots__',
  'test-results',
  'playwright-report',
]);

/**
 * Математические обозначения коэффициентов уравнения в комментариях к
 * пересечению кривых — это не ссылки на решения.
 */
const ALLOWED_FILES = new Set(['src/lib/scene/ops/curve/intersect.ts']);

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) return [];
      return walk(path.join(dir, entry.name));
    }
    return SOURCE_EXTS.has(path.extname(entry.name))
      ? [path.join(dir, entry.name)]
      : [];
  });
}

function lineAt(source: string, position: number): number {
  let line = 1;
  for (let index = 0; index < position; index += 1) {
    if (source[index] === '\n') line += 1;
  }
  return line;
}

function commentPositions(
  source: string,
  file: string,
): Array<{ position: number; text: string }> {
  if (file.endsWith('.css')) {
    return [...source.matchAll(/\/\*[\s\S]*?\*\//g)].map((match) => ({
      position: match.index ?? 0,
      text: match[0],
    }));
  }
  const variant = file.endsWith('.tsx')
    ? ts.LanguageVariant.JSX
    : ts.LanguageVariant.Standard;
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    variant,
    source,
  );
  const comments: Array<{ position: number; text: string }> = [];
  for (;;) {
    const token = scanner.scan();
    if (token === ts.SyntaxKind.EndOfFileToken) break;
    if (
      token === ts.SyntaxKind.SingleLineCommentTrivia ||
      token === ts.SyntaxKind.MultiLineCommentTrivia
    ) {
      comments.push({
        position: scanner.getTokenPos(),
        text: scanner.getTokenText(),
      });
    }
  }
  return comments;
}

const violations = SOURCE_DIRS.flatMap((dir) =>
  walk(path.join(ROOT, dir)).flatMap((file) => {
    const relative = path.relative(ROOT, file).split(path.sep).join('/');
    if (ALLOWED_FILES.has(relative)) return [];
    const source = fs.readFileSync(file, 'utf8');
    return commentPositions(source, file)
      .filter((comment) => /\bD\d+\b/.test(comment.text))
      .map(
        (comment) =>
          `${relative}:${lineAt(source, comment.position)}: ${comment.text
            .split('\n')[0]
            .slice(0, 100)}`,
      );
  }),
);

describe('комментарии: без D-номеров решений', () => {
  it('в комментариях src, tests и scripts нет ссылок вида D<номер>', () => {
    expect(
      violations,
      'номер решения объясняется словами, а не D-ссылкой (AGENTS §2)',
    ).toEqual([]);
  });
});
