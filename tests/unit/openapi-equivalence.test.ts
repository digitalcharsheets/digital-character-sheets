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
    // Хэш фиксирует текущий контракт OpenAPI (API 1.22.0: ранние ETag/304
    // для стола и документов, сцена v12, portable 5.11, party v5). Намеренное
    // изменение спеки обновляет и хэш; health-поля кэшей, валидаторы и
    // описание runtime-заголовка сцены вошли в этот контракт.
    expect(hash).toBe(
      'f91cdedabeffa91601ac655b089bae8a8f45ea756bf1589da0d19a93a55bbd4b',
    );
  });
});
