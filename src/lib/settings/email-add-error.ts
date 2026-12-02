import type { TranslationKey } from '@/lib/i18n/keys';

/**
 * ─── LANDMARK: EMAIL ADD ERROR MAPPING ──────────────────────────────────────
 * `POST /api/auth/email/add` отвечает машинным `reason`: пароль, код, занятый
 * адрес, лимит и отказ почтового канала — разные причины и разные действия.
 * Раньше все они показывали «проверьте пароль и код», поэтому 429 и 409
 * выглядели как неверный пароль. Таблица живёт в одном месте, чтобы тексты и
 * фокус не разъезжались между карточкой и тестами.
 */

/** Поле формы, на которое нужно перевести фокус после ошибки. */
export type EmailAddErrorField = 'email' | 'password' | 'code';

export type EmailAddErrorInfo = {
  key: TranslationKey;
  field: EmailAddErrorField | null;
};

/** Без `Retry-After` сервер держит тот же интервал, что и на подтверждение. */
const EMAIL_ADD_FALLBACK_COOLDOWN_SECONDS = 60;

/** Больше суток сервер не просит ждать ни по одному из лимитов. */
const EMAIL_ADD_MAX_COOLDOWN_SECONDS = 24 * 60 * 60;

const GENERIC: EmailAddErrorInfo = {
  key: 'settings.emailAddFailed',
  field: null,
};

const REASON_TO_ERROR: Record<string, EmailAddErrorInfo> = {
  invalid_password: {
    key: 'settings.emailAddInvalidPassword',
    field: 'password',
  },
  totp_invalid: { key: 'settings.emailAddTotpInvalid', field: 'code' },
  totp_unavailable: { key: 'settings.emailAddTotpUnavailable', field: null },
  rate_limited: { key: 'settings.emailAddRateLimited', field: null },
  email_unavailable: { key: 'settings.emailAddAddressTaken', field: 'email' },
  email_exists: { key: 'settings.emailAddExists', field: null },
  mail_enqueue_failed: { key: 'settings.emailAddMailFailed', field: null },
  invalid_email: { key: 'settings.emailAddInvalidAddress', field: 'email' },
  mail_disabled: { key: 'settings.emailDisabled', field: null },
  mail_unavailable: { key: 'settings.emailUnavailable', field: null },
};

/** Текст и поле фокуса для причины ответа; неизвестное — общий текст. */
export function emailAddError(reason: unknown): EmailAddErrorInfo {
  if (typeof reason !== 'string') return GENERIC;
  return Object.hasOwn(REASON_TO_ERROR, reason)
    ? REASON_TO_ERROR[reason]
    : GENERIC;
}

/**
 * `Retry-After` приходит целым числом секунд. Мусор и отсутствие заголовка
 * дают штатные 60 секунд, а не нулевой отсчёт: иначе кнопка снова активна
 * сразу после 429.
 */
export function retryAfterSeconds(value: string | null | undefined): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return EMAIL_ADD_FALLBACK_COOLDOWN_SECONDS;
  }
  return Math.min(parsed, EMAIL_ADD_MAX_COOLDOWN_SECONDS);
}

/** Значение для кнопки-счётчика: та же граница, что у `Retry-After`. */
export function clampCooldownSeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return EMAIL_ADD_FALLBACK_COOLDOWN_SECONDS;
  }
  return Math.min(Math.floor(value), EMAIL_ADD_MAX_COOLDOWN_SECONDS);
}
