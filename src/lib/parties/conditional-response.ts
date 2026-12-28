import crypto from 'node:crypto';

import { NextResponse } from 'next/server';

import {
  entityTag,
  matchesIfNoneMatch,
  respondWithEntityTag,
} from '@/lib/api/etag';
import { createDerivedCache } from '@/lib/storage';

/**
 * ─── LANDMARK: CONDITIONAL JSON ───────────────────────────────────────────
 * Ранний `304` для ресурсов стола. Валидатор считается по подписи входов
 * (запись стола, файлы листов/профилей/журнала, зритель и его роль), а не по
 * одному `rev`; в кэше лежит только `подпись входов -> ETag` тела. Если входы
 * не менялись и клиент прислал тот же ETag, тяжёлая сборка не запускается.
 * Изменился вход — для новой подписи записи нет, тело пересобирается и ETag
 * считается по нему; поэтому ETag остаётся сильным и соответствует телу.
 *
 * Кэш — только ускоритель: он не хранит авторитет, не заменяет проверку
 * сессии/членства/ролей и не переживает запись дольше, чем меняется подпись.
 */
const tagCache = createDerivedCache<string>({
  max: 512,
  maxBytes: 512 * 1024,
  ttlMs: 5 * 60_000,
});

/** Наблюдаемость кэша условных ETag: только размеры и байты. */
export function conditionalResponseCacheStats(): {
  entries: number;
  max: number;
  bytes: number;
  maxBytes: number;
} {
  return tagCache.stats();
}

function compactSignature(signature: string): string {
  return crypto.createHash('sha256').update(signature).digest('base64url');
}

export interface ConditionalJsonOptions {
  /** Ресурс и зритель: разные ответы не делят запись. */
  scope: string;
  /** Сырые входы ответа; хэшируются, чтобы не держать длинные ключи в памяти. */
  signature: string;
  cacheControl?: string;
  build: () => Promise<unknown>;
}

export async function conditionalJsonResponse(
  request: Request,
  options: ConditionalJsonOptions,
): Promise<NextResponse> {
  const cacheControl = options.cacheControl ?? 'private, no-cache';
  const key = `${options.scope}\u0000${compactSignature(options.signature)}`;
  const cached = tagCache.get(key);
  if (
    cached &&
    matchesIfNoneMatch(request.headers.get('if-none-match'), cached)
  ) {
    return new NextResponse(null, {
      status: 304,
      headers: { 'Cache-Control': cacheControl, ETag: cached },
    });
  }

  const body = JSON.stringify(await options.build());
  const etag = entityTag(body);
  tagCache.set(key, etag);
  return respondWithEntityTag(request, body, etag, cacheControl);
}
