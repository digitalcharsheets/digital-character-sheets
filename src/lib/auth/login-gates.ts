import { NextResponse } from 'next/server';

import { jsonError } from '../api/respond';
import { getInstanceConfig } from '../config';
import { languageCookieHeader } from '../language';
import { isConsentCurrent, requiredDocuments } from '../legal/consent-gate';
import { appendConsent, latestConsent } from '../legal/consents';
import { PRIVACY_VERSION } from '../legal/privacy';
import type { LocalUser } from '../local-storage';
import { logFailure } from '../log';
import { sessionCookieHeader } from '../session';
import { readSiteSettingsCached } from '../site-settings';

/**
 * ─── LANDMARK: LOGIN GATES ──────────────────────────────────────────────────
 * Проверки, которые стоят между верным паролем и сессией: ограничение входа
 * для персонала, принятая редакция политики и соглашения, выдача cookie.
 *
 * Вынесены из роутов, потому что вход двухступенчатый: пароль принимает
 * `POST /api/auth`, а сессию выдаёт `POST /api/auth/2fa/verify`. Иначе гейты
 * разъехались бы: один роут закрывал бы вход, а второй про него не знал.
 *
 * Согласие фиксируется на первой ступени (там есть галочка и версии), а
 * вторая ступень только проверяет, что действующая редакция всё ещё принята:
 * за 5 минут challenge политика может обновиться.
 */

/** Вход временно закрыт для всех, кроме админов и тестеров. */
export async function loginRestriction(
  user: Pick<LocalUser, 'role'>,
): Promise<NextResponse | null> {
  const siteSettings = await readSiteSettingsCached();
  if (
    siteSettings.access.loginRestrictedToStaff &&
    user.role !== 'admin' &&
    user.role !== 'tester'
  ) {
    return jsonError(
      403,
      'Sign-in is temporarily limited to administrators and testers.',
      'login_restricted',
    );
  }
  return null;
}

export interface ConsentGateInput {
  uid: string;
  /** Принятие политики из тела запроса; при второй ступени отсутствует. */
  consent?: boolean;
  privacyVersion?: string;
  termsVersion?: string;
  /**
   * `true` — запись согласия уже сделана на первой ступени: принимать и
   * записывать нечего, достаточно проверить действующую редакцию.
   */
  alreadyAccepted?: boolean;
}

/**
 * Политика могла измениться, пока аккаунт жил: без принятой действующей
 * редакции сессию не выдаём. Аккаунты, созданные до появления лога согласий,
 * не имеют ни одной записи, поэтому проходят тот же путь.
 */
export async function consentGate(
  input: ConsentGateInput,
): Promise<NextResponse | null> {
  const privacyEnabled = getInstanceConfig().legal.privacy.enabled;
  if (!privacyEnabled) return null;

  const required = requiredDocuments();
  const accepted = await latestConsent(input.uid);
  if (isConsentCurrent(accepted, required)) return null;

  if (input.alreadyAccepted) {
    return jsonError(
      403,
      'Accept the privacy policy and the terms to sign in.',
      'privacy_consent_required',
    );
  }
  if (input.consent !== true) {
    return jsonError(
      403,
      'Accept the privacy policy and the terms to sign in.',
      'privacy_consent_required',
    );
  }
  if (input.privacyVersion !== PRIVACY_VERSION) {
    return jsonError(
      400,
      'The privacy policy has changed. Reload the page and try again.',
      'privacy_version_mismatch',
    );
  }
  if (required.termsVersion && input.termsVersion !== required.termsVersion) {
    return jsonError(
      400,
      'The terms of use have changed. Reload the page and try again.',
      'terms_version_mismatch',
    );
  }
  try {
    await appendConsent({
      uid: input.uid,
      version: PRIVACY_VERSION,
      ...(required.termsVersion ? { termsVersion: required.termsVersion } : {}),
      source: 'login',
    });
  } catch (error) {
    logFailure('consents.write.failed', error, { source: 'login' });
  }
  return null;
}

/**
 * Успешный вход: сессия и, если язык выбран, cookie языка.
 *
 * Язык переносим в cookie, потому что он выбран на другом устройстве, а первый
 * HTML этого запроса читает cookie или `Accept-Language`. Профиль без языка
 * (старый аккаунт) ничего не навязывает.
 */
export async function completeLoginResponse(
  user: Pick<LocalUser, 'uid' | 'language'>,
  body: Record<string, unknown> = {},
): Promise<NextResponse> {
  const response = NextResponse.json({ success: true, ...body });
  response.headers.append('Set-Cookie', await sessionCookieHeader(user.uid));
  if (user.language) {
    response.headers.append('Set-Cookie', languageCookieHeader(user.language));
  }
  return response;
}
