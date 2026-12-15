import crypto from 'crypto';

import {
  getSessionSecret,
  parseCookieHeader,
  signatureMatches,
  type VerifiedSession,
} from '../session';
import { buildCookieHeader, sessionCookieName } from './cookie-flags';
import {
  clearSessionSudo,
  getSessionSudoUntil,
  setSessionSudo,
} from './sessions';

/**
 * ─── LANDMARK: SUDO (10-MINUTE RE-AUTH) ─────────────────────────────────────
 * Одно подтверждение личности открывает защищённые действия на 10 минут.
 *
 * Cookie `<uid>.<exp>.<jti>.<hmac>` подписана доменом `sudo:` тем же
 * секретом, что сессия. `jti` — jti текущей сессии, а не новый: sudo живёт
 * ровно столько, сколько жива сессия, и `revokeSession` убивает его вместе с
 * ней. Серверное состояние (`sessions.json#sudoUntil`) важнее cookie: без
 * живой записи и неистёкшего окна cookie не действует.
 *
 * Окно не продлевается действиями: только явный POST /api/auth/re-auth
 * выдаёт новый срок. `DELETE` снимает окно и стирает cookie.
 */

const SUDO_COOKIE = 'dcs_sudo';
/**
 * Production-имя с префиксом `__Host-`: браузер гарантирует, что cookie
 * поставил текущий origin (Secure, Path=/, без Domain).
 */
export const SUDO_COOKIE_HOST = '__Host-dcs_sudo';
const SUDO_TTL_SECONDS = 600;

const SUDO_DOMAIN = 'sudo';
const SUDO_PARTS = 4;

export interface IssuedSudo {
  cookieHeader: string;
  expiresAt: string;
}

export type SudoState =
  { active: true; expiresAt: string } | { active: false; expiresAt: null };

/** Имя cookie для текущего окружения. */
export function sudoCookieName(): string {
  return sessionCookieName(SUDO_COOKIE);
}

function sign(secret: string, uid: string, exp: number, jti: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${SUDO_DOMAIN}:${uid}.${exp}.${jti}`)
    .digest('base64url');
}

/**
 * Открыть окно и собрать cookie. `null` — сессии уже нет (отозвана между
 * проверкой и записью); вызывающий отвечает 401.
 */
export async function issueSudo(
  session: VerifiedSession,
  nowMs: number = Date.now(),
): Promise<IssuedSudo | null> {
  const exp = Math.floor(nowMs / 1000) + SUDO_TTL_SECONDS;
  const expiresAt = new Date(exp * 1000).toISOString();
  const stored = await setSessionSudo(session.jti, expiresAt, nowMs);
  if (!stored) return null;

  const secret = await getSessionSecret();
  const value = `${session.uid}.${exp}.${session.jti}.${sign(
    secret,
    session.uid,
    exp,
    session.jti,
  )}`;
  return {
    cookieHeader: buildCookieHeader(sudoCookieName(), value, SUDO_TTL_SECONDS),
    expiresAt,
  };
}

/**
 * Прочитать состояние sudo из запроса. Активно только при совпадении
 * uid/jti с сессией, валидной подписи, неистёкшей cookie и живого
 * `sudoUntil` в реестре сессий.
 */
export async function readSudo(
  request: Request,
  session: VerifiedSession,
  nowMs: number = Date.now(),
): Promise<SudoState> {
  const cookies = parseCookieHeader(request.headers.get('cookie'));
  const value = cookies[sudoCookieName()];
  if (!value) return { active: false, expiresAt: null };
  const verified = await verifySudoValue(value, session, nowMs);
  return verified
    ? { active: true, expiresAt: verified }
    : { active: false, expiresAt: null };
}

async function verifySudoValue(
  value: string,
  session: VerifiedSession,
  nowMs: number,
): Promise<string | null> {
  const parts = value.split('.');
  if (parts.length !== SUDO_PARTS) return null;
  const [uid, expRaw, jti, signature] = parts;
  const exp = Number(expRaw);
  if (!uid || !jti || !signature || !Number.isFinite(exp)) return null;
  if (uid !== session.uid || jti !== session.jti) return null;
  if (exp * 1000 <= nowMs) return null;

  const secret = await getSessionSecret();
  if (!signatureMatches(signature, sign(secret, uid, exp, jti))) return null;

  return getSessionSudoUntil(session.jti, session.uid, nowMs);
}

/**
 * Снять окно и собрать заголовки очистки обеих cookie. Запись `sudoUntil`
 * удаляется отдельным шагом: cookie может отсутствовать, а окно — быть.
 */
export async function clearSudo(
  session: VerifiedSession,
  nowMs: number = Date.now(),
): Promise<string[]> {
  await clearSessionSudo(session.jti, nowMs);
  return clearSudoCookieHeaders();
}

/** Заголовки очистки sudo-cookie (новое имя и переходное старое). */
export function clearSudoCookieHeaders(): string[] {
  return [
    buildCookieHeader(SUDO_COOKIE_HOST, '', 0),
    buildCookieHeader(SUDO_COOKIE, '', 0),
  ];
}
