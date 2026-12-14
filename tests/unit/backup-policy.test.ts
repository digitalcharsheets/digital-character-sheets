import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { BACKUP_POLICY } from '@/lib/storage';

/**
 * Манифест `.bak` и фактические вызовы атомарной записи не должны разойтись:
 * новый писатель без записи, удалённый писатель с записью и вызов с
 * `{ backup: true }` мимо манифеста — падение теста.
 */

const ROOT = path.resolve(__dirname, '../..');
const STORAGE_DIR = path.join(ROOT, 'src/lib/storage');

interface Writer {
  source: string;
  backup: boolean;
  calls: number;
}

function listSources(dir: string): string[] {
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', '.git'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...listSources(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) found.push(full);
  }
  return found;
}

function isBackupTrue(options: ts.Expression | undefined): boolean {
  if (!options || !ts.isObjectLiteralExpression(options)) return false;
  return options.properties.some(
    (property) =>
      ts.isPropertyAssignment(property) &&
      property.name.getText() === 'backup' &&
      property.initializer.getText() === 'true',
  );
}

function collectWriters(): Writer[] {
  const writers: Writer[] = [];
  for (const file of listSources(path.join(ROOT, 'src'))) {
    if (file.startsWith(STORAGE_DIR + path.sep)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (!/write(Json|Text)Atomic\(/.test(text)) continue;
    const sourceFile = ts.createSourceFile(
      file,
      text,
      ts.ScriptTarget.Latest,
      true,
    );
    let calls = 0;
    let backup = false;
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ['writeJsonAtomic', 'writeTextAtomic'].includes(node.expression.text)
      ) {
        calls += 1;
        if (isBackupTrue(node.arguments[2])) backup = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    writers.push({
      source: path.relative(ROOT, file).split(path.sep).join('/'),
      backup,
      calls,
    });
  }
  return writers.sort((a, b) => a.source.localeCompare(b.source));
}

describe('backup policy', () => {
  it('у каждой записи есть владелец, цель и причина', () => {
    for (const entry of BACKUP_POLICY) {
      expect(entry.owner, entry.source).toBeTruthy();
      expect(entry.target, entry.source).toBeTruthy();
      expect(entry.reason.length, entry.source).toBeGreaterThan(20);
    }
    const sources = BACKUP_POLICY.map((entry) => entry.source);
    expect(new Set(sources).size).toBe(sources.length);
  });

  it('покрывает всех писателей и совпадает по флагу backup', () => {
    const writers = collectWriters();
    const bySource = new Map(
      BACKUP_POLICY.map((entry) => [entry.source, entry]),
    );
    const missing = writers
      .filter((writer) => !bySource.has(writer.source))
      .map((writer) => writer.source);
    expect(missing).toEqual([]);

    const writerSources = new Set(writers.map((writer) => writer.source));
    const stale = BACKUP_POLICY.map((entry) => entry.source).filter(
      (source) => !writerSources.has(source),
    );
    expect(stale).toEqual([]);

    const mismatched = writers
      .filter((writer) => bySource.get(writer.source)?.backup !== writer.backup)
      .map((writer) => writer.source);
    expect(mismatched).toEqual([]);
  });

  it('содержит 26 писателей: shares с .bak, mail/transport без .bak', () => {
    expect(BACKUP_POLICY).toHaveLength(26);
    expect(BACKUP_POLICY.filter((entry) => entry.backup)).toHaveLength(9);

    const shares = BACKUP_POLICY.find(
      (entry) => entry.source === 'src/lib/shares.ts',
    );
    expect(shares).toMatchObject({
      target: 'shares.json',
      backup: true,
      owner: 'characters',
    });

    // dev-транспорт переведён на writeTextAtomic: запись в манифесте обязана
    // быть, а .bak у preview-письма с токеном в теле не нужен.
    const transport = BACKUP_POLICY.find(
      (entry) => entry.source === 'src/lib/mail/transport.ts',
    );
    expect(transport).toMatchObject({
      target: 'mail/preview/<id>.eml',
      backup: false,
      owner: 'mail',
    });

    const writers = collectWriters();
    expect(writers).toHaveLength(26);
    expect(writers.filter((writer) => writer.backup)).toHaveLength(9);
  });
});
