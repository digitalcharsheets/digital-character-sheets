import type { StoredUser } from '../user-schema';
import { normalizeEmail } from './address';
import type { EmailIndex } from './email-index';

/**
 * ─── LANDMARK: LOGIN → CONTACT ──────────────────────────────────────────────
 * Правила, по которым смена логина двигает почтовый контакт. Вынесены из
 * `updateUserProfile` и админской правки, чтобы оба пути не разъехались:
 *
 *   • включённая почта, новый логин — email: новый адрес в
 *     `pendingContactEmail`, текущий контакт остаётся до подтверждения;
 *   • включённая почта, email → обычный логин: контакт сохраняется;
 *     неподтверждённая копия старого email-логина снимается;
 *   • выключенная почта, новый email-логин: адрес сразу в `contactEmail`,
 *     без подтверждения, verified-флаг сбрасывается, старый адрес
 *     освобождается в индексе;
 *   • обычный → обычный: почта не меняется.
 *
 * Занятый подтверждённый адрес — `conflict`; вызывающий отвечает нейтрально.
 */

export type LoginChangeOutcome =
  | { kind: 'unchanged' }
  | { kind: 'preserved' }
  | { kind: 'pending'; email: string }
  | { kind: 'copied'; email: string }
  | { kind: 'verified-existing' }
  | { kind: 'conflict'; owner: string };

export interface ApplyLoginChangeInput {
  user: StoredUser;
  oldLogin: string;
  newLogin: string;
  mailEnabled: boolean;
  emailIndex: EmailIndex;
  nowIso: string;
}

export function applyLoginChangeToContact(
  input: ApplyLoginChangeInput,
): LoginChangeOutcome {
  const { user, emailIndex, nowIso } = input;
  const oldEmail = normalizeEmail(input.oldLogin);
  const newEmail = normalizeEmail(input.newLogin);
  if (input.oldLogin === input.newLogin) return { kind: 'unchanged' };

  const clearPending = () => {
    delete user.pendingContactEmail;
    delete user.pendingContactEmailRequestedAt;
  };

  if (input.mailEnabled) {
    if (newEmail) {
      if (newEmail === oldEmail) return { kind: 'unchanged' };
      const owner = emailIndex.emails[newEmail];
      if (owner && owner !== user.uid) {
        return { kind: 'conflict', owner };
      }
      if (
        normalizeEmail(user.contactEmail) === newEmail &&
        user.contactEmailVerifiedAt
      ) {
        clearPending();
        return { kind: 'verified-existing' };
      }
      user.pendingContactEmail = newEmail;
      user.pendingContactEmailRequestedAt = nowIso;
      return { kind: 'pending', email: newEmail };
    }

    clearPending();
    if (oldEmail) {
      const contact = normalizeEmail(user.contactEmail);
      if (contact === oldEmail && !user.contactEmailVerifiedAt) {
        // Неподтверждённая копия старого email-логина больше не контакт.
        delete user.contactEmail;
        delete user.contactEmailSource;
        delete user.contactEmailStatus;
      }
    }
    return { kind: 'preserved' };
  }

  clearPending();
  if (!newEmail) return { kind: 'preserved' };
  if (newEmail === oldEmail) return { kind: 'unchanged' };

  const owner = emailIndex.emails[newEmail];
  if (owner && owner !== user.uid) return { kind: 'conflict', owner };

  const previous = normalizeEmail(user.contactEmail);
  if (
    previous &&
    previous !== newEmail &&
    emailIndex.emails[previous] === user.uid
  ) {
    delete emailIndex.emails[previous];
  }

  user.contactEmail = newEmail;
  user.contactEmailSource = 'login-change';
  delete user.contactEmailVerifiedAt;
  delete user.contactEmailStatus;
  return { kind: 'copied', email: newEmail };
}
