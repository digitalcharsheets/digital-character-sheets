/**
 * ─── LANDMARK: PARTIES SHARED ────────────────────────────────────────────
 * Клиент-безопасный вход системы столов: типы представлений, палитра пресетов
 * доступа, разбор `?tab=`, формат кода приглашения и view-адаптеры сцены.
 * Серверный же вход (`@/lib/parties`) тянет fs/crypto и в браузерный бандл
 * попадать не должен; клиентские компоненты импортируют только этот файл.
 */
export * from './types';
export * from './limits';
export * from './invite-code';
export * from './layout';
export * from './layout-resize-fit';
export * from './location-canvas';
export * from './grant-presets';
export * from './grant-selection';
export * from './table-tab';
export * from './topics';
export * from './scene-view';
export type { PartyDetailView } from './views';
export type { PartyRecordV1 } from './record';
export type { NamedInviteStatus, NamedInviteView } from './named-invites';

/** Адрес табличного SSE-потока; форма URL живёт рядом с данными стола. */
export function partyEventsPath(partyId: string): string {
  return `/api/parties/${encodeURIComponent(partyId)}/events`;
}
