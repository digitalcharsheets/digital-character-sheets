import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import {
  characterNotFound,
  invalidCharacterId,
  jsonError,
  NO_STORE,
  twoFactorChallenge,
  unauthorized,
} from '@/lib/api/respond';

/**
 * ─── LANDMARK: API ERROR ENVELOPE ──────────────────────────────────────────
 * Единый конверт ошибки (`success:false`, `error`, `reason`) обещан
 * `docs/api.md` для листов и экспорта. Раньше часть роутов отвечала голым
 * `{error}`, а 2FA-challenge собирал `success:false` inline и объявлял свой
 * `NO_STORE`; новый роут копировал бы расхождение дальше.
 *
 * Тест статический: ищет в `src/app/api` ответы `NextResponse.json(...)` с
 * `error` или `success:false` (кроме хелперов `respond.ts`) и локальные
 * объявления `NO_STORE`. Формат самих хелперов проверяется отдельно.
 */

const ROOT = process.cwd();
const API_DIR = path.join(ROOT, 'src/app/api');
const RESPOND = path.join(ROOT, 'src/lib/api/respond.ts');

function sourceFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((file) => path.join(dir, file))
    .filter((file) => file.endsWith('.ts'))
    .sort();
}

function propertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return null;
}

function isNextResponseJson(node: ts.CallExpression): boolean {
  if (!ts.isPropertyAccessExpression(node.expression)) return false;
  const target = node.expression.expression;
  return (
    ts.isIdentifier(target) &&
    target.text === 'NextResponse' &&
    node.expression.name.text === 'json'
  );
}

/** Нарушения конверта: голый `error` или inline `success:false` в ответе. */
function envelopeViolations(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const report = (node: ts.Node, what: string) => {
    const line =
      source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    found.push(`${path.relative(ROOT, file)}:${line}: ${what}`);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isNextResponseJson(node)) {
      const body = node.arguments[0];
      if (body && ts.isObjectLiteralExpression(body)) {
        for (const property of body.properties) {
          if (!ts.isPropertyAssignment(property)) continue;
          const name = propertyName(property.name);
          if (name === 'error')
            report(property, 'raw {error} instead of jsonError');
          if (
            name === 'success' &&
            property.initializer.kind === ts.SyntaxKind.FalseKeyword
          ) {
            report(
              property,
              'inline success:false instead of a respond helper',
            );
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Локальные объявления `NO_STORE` вне `respond.ts`. */
function localNoStoreDeclarations(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'NO_STORE'
    ) {
      const line =
        source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      found.push(`${path.relative(ROOT, file)}:${line}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('API: единый конверт ошибок', () => {
  it('в src/app/api нет голых {error} и inline success:false', () => {
    const violations = sourceFiles(API_DIR).flatMap(envelopeViolations);
    expect(violations).toEqual([]);
  });

  it('NO_STORE объявлен ровно один раз — в respond.ts', () => {
    const declarations = sourceFiles(path.join(ROOT, 'src/app/api'))
      .concat(sourceFiles(path.join(ROOT, 'src/lib/api')))
      .filter((file) => file !== RESPOND)
      .flatMap(localNoStoreDeclarations);
    expect(declarations).toEqual([]);
    const respond = fs.readFileSync(RESPOND, 'utf8');
    expect(respond.match(/export const NO_STORE =/g)).toHaveLength(1);
  });

  it('jsonError: success:false, error, reason, extra и no-store', async () => {
    const response = jsonError(409, 'Конфликт', 'rev_mismatch', undefined, {
      rev: 7,
    });
    expect(response.status).toBe(409);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      success: false,
      error: 'Конфликт',
      reason: 'rev_mismatch',
      rev: 7,
    });
  });

  it('хелперы дают единый конверт без лишнего текста ошибки', async () => {
    expect(await unauthorized().json()).toEqual({
      success: false,
      error: 'Unauthorized.',
      reason: 'unauthorized',
    });

    const invalidId = invalidCharacterId();
    expect(invalidId.status).toBe(400);
    expect(await invalidId.json()).toEqual({
      success: false,
      error: 'Invalid character id.',
      reason: 'invalid_id',
    });

    const missing = characterNotFound();
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({
      success: false,
      error: 'Character not found.',
      reason: 'not_found',
    });
  });

  it('2FA challenge: 200, success:false, reason и методы, без error', async () => {
    const response = twoFactorChallenge(['totp', 'email']);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      success: false,
      reason: 'two_factor_required',
      twoFactorRequired: true,
      methods: ['totp', 'email'],
    });
    expect(NO_STORE).toEqual({ 'Cache-Control': 'no-store' });
  });
});
