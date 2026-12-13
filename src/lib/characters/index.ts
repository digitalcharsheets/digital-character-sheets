/**
 * ─── LANDMARK: CHARACTERS ENTRY ─────────────────────────────────────────────
 * Публичный вход системы персонажей: серверное хранилище (чтение, запись,
 * архив, корзина), журнал изменений, гостевые ссылки, чистые помощники листа
 * и HTTP-хелпер «лист принадлежит сессии».
 *
 * Клиентский код берёт типы, подписи истории и права ссылок из `shared`:
 * этот вход тянет `fs` и в браузерный бандл попадать не должен.
 */
export * from './shared';
export * from './store';
export { withOwnedCharacter } from './api';
export * from '@/lib/character-conflict';
export * from '@/lib/character-delete-error';
export * from '@/lib/character-derive';
export * from '@/lib/character-freshness';
export * from '@/lib/character-history';
export * from '@/lib/character-id';
export * from '@/lib/character-order';
export * from '@/lib/character-payload';
export * from '@/lib/character-portable';
export * from '@/lib/character-quarantine';
export * from '@/lib/character-revision';
export * from '@/lib/character-save-events';
export * from '@/lib/character-schema';
export * from '@/lib/character-version';
export * from '@/lib/history-diff';
export * from '@/lib/history-session';
export * from '@/lib/shares';
