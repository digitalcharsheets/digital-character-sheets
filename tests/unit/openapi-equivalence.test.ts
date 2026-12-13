import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { openApiDocument } from '@/lib/openapi';

/**
 * ─── LANDMARK: OPENAPI EQUIVALENCE ────────────────────────────────────────
 * Документ OpenAPI разрезан по доменам на несколько файлов, но контракт не
 * меняется: набор путей, операций, схем и их содержимое должны остаться
 * байт-в-байт теми же после канонической сортировки ключей. Хэш снят с
 * монолитного документа до разрезания; любое смысловое изменение спеки
 * (включая случайную потерю домена при сборке) роняет тест.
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
    // Снят с src/lib/openapi.ts до разрезания на домены (этап 7).
    expect(hash).toBe(
      '7df09e9c2fa8c3c7a45ef5be3b07176c2145d5f79089e08ba462d8a7d59ee241',
    );
  });
});
