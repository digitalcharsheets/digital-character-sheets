import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { openApiDocument } from '@/lib/openapi';

/**
 * ─── LANDMARK: OPENAPI EQUIVALENCE ────────────────────────────────────────
 * Документ OpenAPI собирается из доменных файлов; контракт не меняется:
 * набор путей, операций, схем и их содержимое должны остаться байт-в-байт
 * теми же после канонической сортировки ключей. Хэш фиксирует текущий
 * контракт: любое смысловое изменение спеки (включая случайную потерю домена
 * при сборке) роняет тест.
 */

/** Канонический JSON: ключи объектов отсортированы, порядок массивов важен. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

function documentHash(document: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(document)))
    .digest('hex');
}

describe('openapi: документ не изменился после split по доменам', () => {
  it('канонический хэш совпадает с монолитным эталоном', () => {
    const hash = documentHash(openApiDocument);
    // Хэш фиксирует текущий контракт OpenAPI (API 1.17.0: сцена v11, portable
    // 5.10, party v5). Намеренное изменение спеки обновляет и хэш;
    // additive-поля диагностики Health и уже описанные в схеме поля
    // API_VERSION не поднимают.
    expect(hash).toBe(
      '45d8757f6b541fde62916a05e28e66f826b2e48770b0084bdd72062053a6b965',
    );
  });
});
