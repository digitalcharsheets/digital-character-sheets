import { NextResponse } from 'next/server';

import { getSessionUid } from '@/lib/session';
import { isSafeId } from '@/lib/storage';

/** API-ответы с приватными данными не кэшируются. */
export const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/** Единый конверт ошибки: `success:false`, текст и машинная причина. */
export function jsonError(
  status: number,
  message: string,
  reason?: string,
  headers?: Record<string, string>,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: message,
      ...(reason ? { reason } : {}),
      ...extra,
    },
    { status, headers: headers ? { ...NO_STORE, ...headers } : NO_STORE },
  );
}

/**
 * Единый ответ на превышение лимита: одинаковый текст и `Retry-After` во всех
 * auth-роутах, чтобы клиент не разбирал разные формулировки.
 */
export function rateLimited(
  retryAfterSeconds: number,
  message = 'Too many attempts. Try again later.',
): NextResponse {
  return jsonError(429, message, 'rate_limited', {
    'Retry-After': String(retryAfterSeconds),
  });
}

export function unauthorized(): NextResponse {
  return jsonError(401, 'Unauthorized.', 'unauthorized');
}

/**
 * 200-ответ «нужен второй фактор»: пароль верный, но сессии ещё нет. Это не
 * ошибка запроса, поэтому без `error`; `success:false` и `reason` отличают
 * challenge от успешного входа. Cookie challenge ставит вызывающий роут:
 * заголовок зависит от типа challenge, а не от конверта.
 */
export function twoFactorChallenge(methods: readonly string[]): NextResponse {
  return NextResponse.json(
    {
      success: false,
      reason: 'two_factor_required',
      twoFactorRequired: true,
      methods: [...methods],
    },
    { headers: NO_STORE },
  );
}

export function invalidCharacterId(): NextResponse {
  return jsonError(400, 'Invalid character id.', 'invalid_id');
}

export function characterNotFound(): NextResponse {
  return jsonError(404, 'Character not found.', 'not_found');
}

/** Проверить сессию и безопасный id листа; дальше — обработчик. */
export async function withOwner(
  request: Request,
  params: Promise<{ id: string }>,
  handler: (context: { uid: string; id: string }) => Promise<Response>,
): Promise<Response> {
  const { id } = await params;
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();
  if (!isSafeId(id)) return invalidCharacterId();
  return handler({ uid, id });
}
