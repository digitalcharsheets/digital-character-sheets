import crypto from 'node:crypto';

import { NextResponse } from 'next/server';

/**
 * ─── LANDMARK: ENTITY TAG ──────────────────────────────────────────────────
 * Сильный ETag для JSON-ответа: sha256 тела в base64url, 27 символов.
 *
 * Хэш считается по байтам, которые реально уходят клиенту, — поэтому
 * валидатор меняется вместе с содержимым, а не вместе с номером версии.
 * Для листа это принципиально: ручная правка файла или восстановление из
 * бэкапа не двигают `rev`, но тело меняется, и `304` на старом ETag скрыл бы
 * изменение.
 */

export function entityTag(body: string): string {
  return `"${crypto
    .createHash('sha256')
    .update(body)
    .digest('base64url')
    .slice(0, 27)}"`;
}

/**
 * `If-None-Match` может нести несколько валидаторов через запятую; слабые
 * (`W/"…"`) для сильного ETag не считаются совпадением.
 */
export function matchesIfNoneMatch(
  header: string | null,
  etag: string,
): boolean {
  if (!header) return false;
  return header
    .split(',')
    .map((value) => value.trim())
    .includes(etag);
}

/**
 * Ответ GET с валидатором: `304` без тела, если клиент уже держит эту версию,
 * иначе `200` с тем же телом, по которому посчитан ETag.
 */
export function respondWithEntityTag(
  request: Request,
  body: string,
  etag: string,
  cacheControl: string,
): NextResponse {
  const headers = { 'Cache-Control': cacheControl, ETag: etag };
  if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag)) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(body, {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}
