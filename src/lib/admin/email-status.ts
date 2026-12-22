import type { AdminUserSummary } from '../admin-types';

/**
 * ─── LANDMARK: ADMIN EMAIL STATUS ──────────────────────────────────────────
 * Состояние почтового контакта для значка в колонке User. Чистая функция:
 * DTO уже содержит всё нужное, поэтому сервер и API не меняются, а UI и
 * unit-тесты считают состояние одинаково.
 */

export type AdminEmailState = 'none' | 'unverified' | 'verified' | 'bounced';

/** Поля контакта, которых достаточно для выбора состояния значка. */
export type AdminEmailContact = Pick<
  AdminUserSummary,
  | 'contactEmail'
  | 'contactEmailVerifiedAt'
  | 'contactEmailStatus'
  | 'pendingContactEmail'
>;

export interface AdminEmailStatus {
  state: AdminEmailState;
  /** Основной контакт (подтверждённый или нет), если он есть. */
  email: string | null;
  /** Новый адрес, ожидающий подтверждения; при нём состояние — unverified. */
  pendingEmail: string | null;
}

/**
 * Приоритет состояний: bounced важнее ожидающего адреса, ожидающий адрес
 * важнее подтверждения старого (новый адрес ещё не подтверждён), а
 * подтверждение — важнее простого наличия адреса. Адреса только берём из
 * DTO: если их нет, «none», а не выдуманный статус.
 */
export function resolveAdminEmailStatus(
  contact: AdminEmailContact,
): AdminEmailStatus {
  const email = contact.contactEmail?.trim() || null;
  const pendingEmail = contact.pendingContactEmail?.trim() || null;

  if (email && contact.contactEmailStatus === 'bounced') {
    return { state: 'bounced', email, pendingEmail };
  }
  if (pendingEmail) {
    return { state: 'unverified', email, pendingEmail };
  }
  if (email && contact.contactEmailVerifiedAt) {
    return { state: 'verified', email, pendingEmail: null };
  }
  if (email) {
    return { state: 'unverified', email, pendingEmail: null };
  }
  return { state: 'none', email: null, pendingEmail: null };
}
