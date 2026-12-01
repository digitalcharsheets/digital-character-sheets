import type { NextResponse } from 'next/server';

import { jsonError } from '../api/respond';
import { readAuthJson } from '../security/payload';
import {
  readTwoFactorChallenge,
  type VerifiedChallenge,
} from '../security/two-factor-challenge';

/**
 * ─── LANDMARK: SECOND FACTOR ROUTE GUARD ───────────────────────────────────
 * Общий вход обеих ступеней входа с кодом: challenge из cookie и причина, по
 * которой он не подошёл.
 *
 * Ответ на отсутствие challenge одинаковый для «нет cookie», «подпись не
 * сходится», «срок вышел» и «уже использован»: детали сказали бы атакующему,
 * на каком шаге он ошибся, а человеку они не помогают — ему всё равно нужно
 * войти заново.
 */
export function challengeRequired(): NextResponse {
  return jsonError(
    401,
    'Sign-in confirmation has expired. Sign in again.',
    'challenge_required',
  );
}

export type ChallengeLookup =
  | { ok: true; challenge: VerifiedChallenge }
  | { ok: false; response: NextResponse };

export function challengeOr(
  challenge: VerifiedChallenge | null,
): ChallengeLookup {
  return challenge
    ? { ok: true, challenge }
    : { ok: false, response: challengeRequired() };
}

export interface SecondFactorRequest {
  challenge: VerifiedChallenge;
  body: Record<string, unknown>;
}

/**
 * Разобрать запрос второй ступени: challenge из cookie и JSON-тело.
 * Один порядок проверок на обе ступени — сначала подтверждение пароля, потом
 * тело, иначе на запрос без challenge можно было бы дочитать тело и узнать
 * по ответу что-то лишнее.
 */
export async function readSecondFactorRequest(
  request: Request,
): Promise<
  | { ok: true; value: SecondFactorRequest }
  | { ok: false; response: NextResponse }
> {
  const lookup = challengeOr(await readTwoFactorChallenge(request));
  if (!lookup.ok) return lookup;

  const parsed = await readAuthJson(request);
  if (!parsed.ok) {
    return {
      ok: false,
      response: jsonError(parsed.status, parsed.error, parsed.reason),
    };
  }
  return {
    ok: true,
    value: {
      challenge: lookup.challenge,
      body: (parsed.body ?? {}) as Record<string, unknown>,
    },
  };
}
