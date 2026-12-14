import { NextResponse } from 'next/server';

import { tooManyRequests } from '@/lib/api/rate-limit';
import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import { readJsonObject } from '@/lib/security/payload';
import {
  getAuthRateLimiter,
  IMPORT_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { getSessionUid } from '@/lib/session';
import { importExportData } from '@/lib/transfer';
import {
  EXPORT_BACKUP_IMPORT_MAX_BYTES,
  EXPORT_TABLE_IMPORT_MAX_BYTES,
  exportJsonBytes,
  parseExportPayload,
} from '@/lib/transfer/shared';
import { normalizeUserRole } from '@/lib/user-role';
import { readStoredUser } from '@/lib/user-schema';

/**
 * ─── LANDMARK: POST /api/import ────────────────────────────────────────────
 * Импорт конверта `dcs-export` 5.x в аккаунт текущей сессии. Один вход вместо
 * прежнего клиентского «создаём листы по одному»: только сервер может
 * сначала создать листы, собрать карту старых id → новых и восстановить
 * owner-столы с грантами, документами и журналом. Файлы прежних версий и
 * старое имя приложения отклоняются разбором с просьбой переэкспортировать
 * данные (`export-parse.ts`).
 *
 * Лимиты проверяются до разбора: 8 MiB для `kind: table`, 20 MiB для
 * бэкапа; больше — `413 payload_too_large`, без усечения. Право на доступ
 * (экспорт) этими лимитами не ограничено — они только на импорте.
 *
 * Импорт не транзакционный: ответ перечисляет созданное и `warnings`, а
 * повторный импорт того же файла создаёт новые копии, не выполняя merge.
 */
export async function POST(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const stored = await readStoredUser(uid);
  if (!stored || stored.isBlocked) return unauthorized();

  const limiter = getAuthRateLimiter();
  const decision = limiter.check(
    rateLimitKey('import', request, uid),
    IMPORT_RATE_LIMIT,
  );
  if (!decision.allowed) return tooManyRequests(decision);

  const parsedBody = await readJsonObject(
    request,
    EXPORT_BACKUP_IMPORT_MAX_BYTES,
  );
  if (!parsedBody.ok) {
    // Тело не объект/битый JSON: для импорта это тот же «неизвестный формат»,
    // что и раньше, а не техническая ошибка чтения тела.
    if (parsedBody.reason === 'payload_too_large') {
      return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
    }
    return jsonError(400, parsedBody.error, 'bad_format');
  }

  const metadata = (parsedBody.body as { metadata?: { kind?: unknown } })
    ?.metadata;
  const limit =
    metadata?.kind === 'table'
      ? EXPORT_TABLE_IMPORT_MAX_BYTES
      : EXPORT_BACKUP_IMPORT_MAX_BYTES;
  if (exportJsonBytes(parsedBody.body) > limit) {
    return jsonError(413, 'Import file is too large.', 'payload_too_large');
  }

  const parsed = parseExportPayload(parsedBody.body);
  if (!parsed.ok) {
    return jsonError(400, parsed.error, parsed.reason);
  }

  const summary = await importExportData({
    uid,
    role: normalizeUserRole(stored.role),
    displayName: stored.displayName,
    parsed,
  });

  return NextResponse.json(
    { success: true, kind: parsed.kind, ...summary },
    { headers: NO_STORE },
  );
}
