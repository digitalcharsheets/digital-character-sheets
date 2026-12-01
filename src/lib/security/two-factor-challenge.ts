import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import { getTwoFactorChallengesFile } from '../data-dir';
import { withDataLock } from '../data-lock';
import { writeJsonAtomic } from '../fs-atomic';
import {
  buildCookieHeader,
  getSessionSecret,
  parseCookieHeader,
  signatureMatches,
} from '../session';

/**
 * ─── LANDMARK: TWO-FACTOR CHALLENGE ─────────────────────────────────────────
 * Первая ступень входа (верный пароль) не создаёт сессию, а выдаёт короткий
 * challenge: cookie `<uid>.<exp>.<jti>.<hmac>`, где подпись считается по
 * строке `2fa:<uid>.<exp>.<jti>`. Домен в сообщении важен: без него подпись
 * одной подсистемы подошла бы к другой.
 *
 * Срок — 5 минут: столько занимает «взять телефон и ввести код». Просроченный
 * или подделанный challenge даёт тот же ответ, что и отсутствующий, — деталей
 * наружу нет.
 *
 * Одноразовость держит файл `security/two-factor-challenges.json`: подпись
 * можно переслать, но живую запись `jti` погашает первый же успешный вход, а
 * новый challenge пользователя гасит предыдущий. Записи без живого срока
 * вычищаются при записи, поэтому файл не растёт.
 *
 * Cookie на второй ступени — `SameSite=Lax` и `HttpOnly`: код вводит человек
 * на том же сайте, cross-site POST не нужен.
 */

export const TWO_FACTOR_COOKIE = 'dcs_2fa';
/**
 * Production-имя с префиксом `__Host-`: браузер гарантирует, что cookie
 * поставил текущий origin (Secure, Path=/, без Domain). Как и у сессии,
 * старое имя читается на время перехода.
 */
export const TWO_FACTOR_COOKIE_HOST = '__Host-dcs_2fa';

const TWO_FACTOR_TTL_MS = 5 * 60_000;
const FILE_VERSION = 1;
const JTI_BYTES = 18;
const CHALLENGE_DOMAIN = '2fa';
/** Больше живых challenge не держим: они и так живут 5 минут. */
const MAX_CHALLENGES = 10_000;

interface ChallengeFile {
  version: number;
  challenges: Record<string, { uid: string; expiresAt: string }>;
}

export interface CreatedChallenge {
  cookieHeader: string;
  jti: string;
  expiresAt: string;
}

export interface VerifiedChallenge {
  uid: string;
  jti: string;
}

function cookieSecureFlag(): boolean {
  if (process.env.DCS_COOKIE_INSECURE === '1') return false;
  if (process.env.DCS_COOKIE_SECURE === '1') return true;
  return process.env.NODE_ENV === 'production';
}

/** Имя cookie для текущего окружения: в production — с префиксом `__Host-`. */
export function twoFactorCookieName(): string {
  return cookieSecureFlag() ? TWO_FACTOR_COOKIE_HOST : TWO_FACTOR_COOKIE;
}

function sign(secret: string, uid: string, exp: number, jti: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${CHALLENGE_DOMAIN}:${uid}.${exp}.${jti}`)
    .digest('base64url');
}

function emptyFile(): ChallengeFile {
  return { version: FILE_VERSION, challenges: {} };
}

async function readFile(): Promise<ChallengeFile> {
  let raw: string;
  try {
    raw = await fs.readFile(getTwoFactorChallengesFile(), 'utf8');
  } catch {
    return emptyFile();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return emptyFile();
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyFile();
  }
  const rawChallenge = (parsed as { challenges?: unknown }).challenges;
  if (
    !rawChallenge ||
    typeof rawChallenge !== 'object' ||
    Array.isArray(rawChallenge)
  ) {
    return emptyFile();
  }
  const challenges: ChallengeFile['challenges'] = {};
  for (const [jti, value] of Object.entries(
    rawChallenge as Record<string, unknown>,
  )) {
    if (!jti) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    if (typeof record.uid !== 'string' || !record.uid) continue;
    if (
      typeof record.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(record.expiresAt))
    ) {
      continue;
    }
    challenges[jti] = { uid: record.uid, expiresAt: record.expiresAt };
  }
  return { version: FILE_VERSION, challenges };
}

async function writeFile(file: ChallengeFile): Promise<void> {
  const dir = path.dirname(getTwoFactorChallengesFile());
  await fs.mkdir(dir, { recursive: true });
  await writeJsonAtomic(getTwoFactorChallengesFile(), file);
}

/**
 * Выбросить просроченные записи; при переполнении — те, что истекают раньше
 * всех. Сортировка по сроку детерминирована для записей одной миллисекунды.
 */
function prune(
  challenges: ChallengeFile['challenges'],
  nowMs: number,
): ChallengeFile['challenges'] {
  const alive = Object.entries(challenges).filter(
    ([, record]) => Date.parse(record.expiresAt) > nowMs,
  );
  if (alive.length > MAX_CHALLENGES) {
    alive.sort(
      (a, b) => Date.parse(a[1].expiresAt) - Date.parse(b[1].expiresAt),
    );
    alive.splice(0, alive.length - MAX_CHALLENGES);
  }
  return Object.fromEntries(alive);
}

/**
 * Выдать challenge и погасить предыдущий challenge этого пользователя:
 * незавершённый вход на другом устройстве не должен переживать новый.
 */
export async function createTwoFactorChallenge(
  uid: string,
  nowMs: number = Date.now(),
): Promise<CreatedChallenge> {
  const exp = Math.floor((nowMs + TWO_FACTOR_TTL_MS) / 1000);
  const jti = crypto.randomBytes(JTI_BYTES).toString('base64url');
  const secret = await getSessionSecret();

  await withDataLock(async () => {
    const file = await readFile();
    const challenges = prune(file.challenges, nowMs);
    for (const [key, record] of Object.entries(challenges)) {
      if (record.uid === uid) delete challenges[key];
    }
    challenges[jti] = {
      uid,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
    await writeFile({ version: FILE_VERSION, challenges });
  });

  return {
    cookieHeader: cookieHeader(
      uid,
      exp,
      jti,
      sign(secret, uid, exp, jti),
      nowMs,
    ),
    jti,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

function cookieHeader(
  uid: string,
  exp: number,
  jti: string,
  signature: string,
  nowMs: number,
): string {
  const maxAge = Math.max(0, Math.ceil((exp * 1000 - nowMs) / 1000));
  return buildCookieHeader(
    twoFactorCookieName(),
    `${uid}.${exp}.${jti}.${signature}`,
    maxAge,
  );
}

/**
 * Проверить challenge из запроса: подпись, срок и живая запись.
 * `null` — нет cookie, подпись не сходится, срок вышел или запись погашена;
 * вызывающий отвечает одинаково на все случаи.
 */
export async function readTwoFactorChallenge(
  request: Request,
  nowMs: number = Date.now(),
): Promise<VerifiedChallenge | null> {
  const cookies = parseCookieHeader(request.headers.get('cookie'));
  for (const name of [TWO_FACTOR_COOKIE_HOST, TWO_FACTOR_COOKIE]) {
    const value = cookies[name];
    if (!value) continue;
    const verified = await verifyChallengeValue(value, nowMs);
    if (verified) return verified;
  }
  return null;
}

async function verifyChallengeValue(
  value: string,
  nowMs: number,
): Promise<VerifiedChallenge | null> {
  const parts = value.split('.');
  if (parts.length !== 4) return null;
  const [uid, expRaw, jti, signature] = parts;
  const exp = Number(expRaw);
  if (!uid || !jti || !signature || !Number.isFinite(exp)) return null;
  if (exp * 1000 <= nowMs) return null;

  const secret = await getSessionSecret();
  if (!signatureMatches(signature, sign(secret, uid, exp, jti))) return null;

  const record = (await readFile()).challenges[jti];
  if (!record) return null;
  if (record.uid !== uid) return null;
  if (Date.parse(record.expiresAt) <= nowMs) return null;

  return { uid, jti };
}

/**
 * Погасить challenge: успешный вход или отказ пользователя.
 * `false` — записи уже нет (повторный запрос, чужой jti, гонка).
 */
export async function consumeTwoFactorChallenge(jti: string): Promise<boolean> {
  if (!jti) return false;
  return withDataLock(async () => {
    const file = await readFile();
    if (!file.challenges[jti]) return false;
    delete file.challenges[jti];
    await writeFile({
      version: FILE_VERSION,
      challenges: prune(file.challenges, Date.now()),
    });
    return true;
  });
}

/** Заголовок, стирающий challenge (успешный вход, отказ, просрочка). */
export function clearTwoFactorCookieHeader(): string {
  return buildCookieHeader(twoFactorCookieName(), '', 0);
}

/** Заголовки очистки обеих challenge-cookie: имя с префиксом и переходное. */
export function clearTwoFactorCookieHeaders(): string[] {
  return [clearTwoFactorCookieHeader(), clearLegacyTwoFactorCookieHeader()];
}

function clearLegacyTwoFactorCookieHeader(): string {
  const name =
    twoFactorCookieName() === TWO_FACTOR_COOKIE_HOST
      ? TWO_FACTOR_COOKIE
      : TWO_FACTOR_COOKIE_HOST;
  return buildCookieHeader(name, '', 0);
}
