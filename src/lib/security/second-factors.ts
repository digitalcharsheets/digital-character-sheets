import crypto from 'crypto';

import { getMailRuntimeConfig } from '../mail/config';
import type { StoredUser } from '../user-schema';
import { getTotpKey } from './totp';

/**
 * ─── LANDMARK: SECOND FACTORS ───────────────────────────────────────────────
 * Какие способы второго фактора реально доступны аккаунту прямо сейчас.
 *
 * Список считается на сервере и только после верного пароля: до него ответ
 * `two_factor_required` выдавал бы существование аккаунта. Наружу способы
 * уходят лишь вместе с challenge.
 *
 * Метод попадает в список, только если им можно завершить вход:
 *   • TOTP — включён и ключ инстанса доступен, иначе код нечем проверить;
 *   • почта — включена у пользователя, адрес подтверждён и не отбит, почтовый
 *     канал инстанса готов, незавершённой смены адреса нет.
 *
 * Порядок важен: TOTP первым. Он не зависит от внешнего сервиса, поэтому
 * форма входа предлагает его основной кнопкой.
 */

export type SecondFactorMethod = 'totp' | 'email';

/**
 * Привязка кода к состоянию аккаунта: адрес и хэш пароля. Меняется пароль или
 * почта — старые коды перестают сходиться без отдельного шага «отозвать».
 */
export function emailOtpBinding(user: StoredUser): string {
  return crypto
    .createHash('sha256')
    .update(`${user.contactEmail ?? ''}|${user.passwordHash ?? ''}`, 'utf8')
    .digest('hex');
}

/** Второй фактор по почте доступен: канал, адрес и отсутствие смены адреса. */
export function isEmailOtpUsable(
  user: StoredUser,
  mail: { enabled: boolean; available: boolean } = getMailRuntimeConfig(),
): boolean {
  if (!user.emailOtpEnabled) return false;
  if (!user.contactEmail || !user.contactEmailVerifiedAt) return false;
  if (user.contactEmailStatus === 'bounced') return false;
  // Смена адреса ещё не подтверждена: текущий контакт уходит, а новый не
  // проверен. Код на такой адрес отправлять нельзя.
  if (user.pendingContactEmail) return false;
  return mail.enabled && mail.available;
}

/**
 * Ключ TOTP доступен и разбирается. `getTotpKey()` бросает на битом ключе, а
 * вход не должен падать 500: недоступный ключ — это «способ не предложить», а
 * не ошибка сервера.
 */
function totpKeyAvailable(): boolean {
  try {
    return getTotpKey() !== null;
  } catch {
    return false;
  }
}

/** Доступные способы в порядке показа: TOTP, затем почта. */
export function availableSecondFactors(
  user: StoredUser,
  mail: { enabled: boolean; available: boolean } = getMailRuntimeConfig(),
): SecondFactorMethod[] {
  const methods: SecondFactorMethod[] = [];
  if (user.totp?.enabledAt && totpKeyAvailable()) methods.push('totp');
  if (isEmailOtpUsable(user, mail)) methods.push('email');
  return methods;
}
