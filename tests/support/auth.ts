/**
 * Подписанная сессия для тестовых запросов к route handler'ам.
 *
 * uid берётся из сессии (как в приложении), а не из query/body: тест не должен
 * иметь возможности «представиться» чужим uid.
 */

import { issueSudo } from '@/lib/security/sudo';
import { createSession, readSession } from '@/lib/session';

/** Значение cookie-сессии для uid — то, что поставил бы `/api/auth`. */
export async function sessionCookie(uid: string): Promise<string> {
  return `dcs_session=${(await createSession(uid)).value}`;
}

/** Заголовки запроса с сессией: `headers: await sessionHeaders(uid)`. */
export async function sessionHeaders(
  uid: string,
): Promise<Record<string, string>> {
  return { cookie: await sessionCookie(uid) };
}

/** Заголовки сессии и обязательный `If-Match` для PUT листа. */
export async function writeHeaders(
  uid: string,
): Promise<Record<string, string>> {
  return { ...(await sessionHeaders(uid)), 'If-Match': '*' };
}

/**
 * Заголовки сессии с действующим 10-минутным sudo-окном. Нужны админским
 * мутациям: `requireAdminSudo` не принимает пароль из тела.
 */
export async function sudoHeaders(
  uid: string,
): Promise<Record<string, string>> {
  const cookie = await sessionCookie(uid);
  const session = await readSession(
    new Request('http://localhost', { headers: { cookie } }),
  );
  if (!session) throw new Error(`No session for ${uid}`);
  const issued = await issueSudo(session);
  if (!issued) throw new Error(`No sudo for ${uid}`);
  return { cookie: `${cookie}; ${issued.cookieHeader.split(';')[0]}` };
}
