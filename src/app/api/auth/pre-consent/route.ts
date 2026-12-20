import { NextResponse } from 'next/server';

import { jsonError } from '@/lib/api/respond';
import {
  getArchivedCharacterFromServer,
  getCharactersFromServer,
  listArchivedCharacters,
  toPortableCharacter,
} from '@/lib/characters';
import { stripLegacyExportFields } from '@/lib/export-legacy';
import { authenticateUser, deleteUserAccount } from '@/lib/identity';
import { isConsentCurrent } from '@/lib/legal/consent-gate';
import { latestConsent } from '@/lib/legal/consents';
import { logFailure } from '@/lib/log';
import { readAuthJson } from '@/lib/security/payload';
import {
  getAuthRateLimiter,
  LOGIN_RATE_LIMIT,
  rateLimitKey,
} from '@/lib/security/rate-limit';
import { clearSessionCookieHeaders } from '@/lib/session';
import { listOwnerPortableTables } from '@/lib/transfer';
import { buildBackupEnvelope } from '@/lib/transfer/shared';

/**
 * ─── LANDMARK: PRE-CONSENT DATA RIGHTS ─────────────────────────────────────
 * Права субъекта не зависят от принятия новой редакции политики. Кто не хочет
 * нажимать галочку, должен всё равно получить свои данные и удалить аккаунт —
 * иначе блокировка входа превращается в отказ в правах.
 *
 * Поэтому здесь отдельный вход по паролю (и TOTP, если включён) БЕЗ выдачи
 * сессии: `action: 'export'` отдаёт файл резервной копии, `action: 'delete'`
 * удаляет аккаунт. Эндпоинт работает только для аккаунта, который ещё не
 * принял действующую редакцию: у остальных есть обычный вход и обычный экспорт.
 *
 * Статусы: 400 — нет полей/неизвестное действие; 401 — неверный пароль или
 * нет аккаунта (неразличимо); 403 — аккаунт заблокирован; 409 — согласие уже
 * принято (используйте обычный вход); 429 — лимит попыток.
 */
function portableExportCharacter(
  character: Record<string, unknown>,
): Record<string, unknown> {
  return stripLegacyExportFields(toPortableCharacter(character));
}

export async function POST(request: Request) {
  try {
    const parsedBody = await readAuthJson(request);
    if (!parsedBody.ok) {
      return jsonError(parsedBody.status, parsedBody.error, parsedBody.reason);
    }

    const { action, username, password, totpCode } = parsedBody.body as {
      action?: string;
      username?: string;
      password?: string;
      totpCode?: string;
    };

    if (action !== 'export' && action !== 'delete') {
      return jsonError(400, 'Unknown action.', 'invalid_input');
    }
    if (!username || !password) {
      return jsonError(400, 'Username/Email and password are required.');
    }

    const limiter = getAuthRateLimiter().check(
      rateLimitKey(`pre-consent-${action}`, request, String(username)),
      LOGIN_RATE_LIMIT,
    );
    if (!limiter.allowed) {
      return jsonError(
        429,
        'Too many attempts. Try again later.',
        'rate_limited',
        {
          'Retry-After': String(limiter.retryAfterSeconds),
        },
      );
    }

    const auth = await authenticateUser(username, password, undefined, {
      allowRegistration: false,
      totpCode,
    });

    if (!auth.success || !auth.user) {
      if (auth.reason === 'blocked') {
        return jsonError(403, 'Account is blocked.', 'blocked');
      }
      return jsonError(
        401,
        'Invalid login or password.',
        'invalid_credentials',
      );
    }

    // Сессии нет, поэтому состояние согласия проверяем здесь: у аккаунта с
    // принятой редакцией этот путь не нужен и не должен расширять поверхность.
    const accepted = await latestConsent(auth.user.uid);
    if (isConsentCurrent(accepted)) {
      return jsonError(
        409,
        'The policy is already accepted.',
        'consent_not_required',
      );
    }

    if (action === 'delete') {
      // authenticateUser уже проверил пароль и второй фактор (и погасил
      // использованный backup-код), поэтому второй раз код не проверяем.
      const result = await deleteUserAccount(
        auth.user.uid,
        password,
        totpCode,
        {
          secondFactorAlreadyVerified: true,
        },
      );
      if (!result.success) {
        const status =
          result.reason === 'invalid_password'
            ? 403
            : result.reason === 'not_found'
              ? 404
              : 500;
        return jsonError(
          status,
          result.error || 'Failed to delete the account.',
          result.reason,
        );
      }
      const response = NextResponse.json({ success: true, deleted: true });
      // Старая cookie могла остаться в браузере: стираем оба имени тем же
      // строителем, что и выдаёт сессию. Ручной `Set-Cookie` без `Secure`
      // браузер отвергает для `__Host-`-имени в production.
      for (const header of clearSessionCookieHeaders()) {
        response.headers.append('Set-Cookie', header);
      }
      return response;
    }

    // Конверт собирается серверно-безопасным модулем: `export-utils` помечен
    // `'use client'`, и вызов оттуда падал на «клиентская функция на сервере».
    // Право на доступ отдаёт всё личное: листы и owner-столы тем же конвертом
    // 5.0, что и обычный «Backup All», без принятия политики.
    const uid = auth.user.uid;
    const [characters, archivedSummaries, tables] = await Promise.all([
      getCharactersFromServer(uid),
      listArchivedCharacters(uid),
      listOwnerPortableTables(uid),
    ]);
    const portable = characters.map((character) =>
      portableExportCharacter(character as unknown as Record<string, unknown>),
    );
    // Архивные листы — часть права на доступ (D16): отдаём и их, активными
    // при импорте (текст предупреждения это называет).
    const archived = (
      await Promise.all(
        archivedSummaries.map((summary) =>
          getArchivedCharacterFromServer(uid, summary.id),
        ),
      )
    )
      .filter((character): character is NonNullable<typeof character> =>
        Boolean(character),
      )
      .map((character) =>
        portableExportCharacter(
          character as unknown as Record<string, unknown>,
        ),
      );
    const payload = buildBackupEnvelope({
      characters: portable as unknown as Array<
        Partial<Record<string, unknown>>
      >,
      archivedCharacters: archived as unknown as Array<
        Partial<Record<string, unknown>>
      >,
      tables,
      account: auth.user.username,
    });
    // Размер здесь не ограничиваем: право на доступ к своим данным не
    // зависит ни от согласия, ни от лимита импорта. 8/20 MiB — ограничение
    // импорта (этап 4), а не выгрузки.
    const body = JSON.stringify(payload);
    const filename = `dcs_backup_${auth.user.username ?? auth.user.uid}.json`;

    return new NextResponse(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    logFailure('api.auth.pre_consent.failed', error);
    return jsonError(500, 'Unexpected error.', 'server_error');
  }
}
