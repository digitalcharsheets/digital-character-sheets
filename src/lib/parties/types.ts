import type { SharePermissions } from '@/lib/share-permissions';

/**
 * Публичные типы партии: то, что можно отдать клиенту.
 *
 * Здесь нет uid: участник описывается `member.id`, а соответствие
 * `member.id → uid` остаётся на сервере (`record.ts`). Так ответ API не может
 * случайно вынести идентификаторы аккаунтов, и это проверяется тестом по
 * `JSON.stringify(response)`.
 *
 * `SharePermissions` переиспользуется без нового формата: грант на лист и
 * гостевая ссылка закрывают одни и те же необязательные разделы.
 */

/** Роль участника стола; владелец — это `gm` с `uid === ownerUid`. */
export type PartyRole = 'gm' | 'player';

/**
 * Насколько полный лист видит мастер: `sheet` — целиком (после фильтра
 * `permissions`), `summary` — только визитку.
 */
export type PartyGrantMode = 'sheet' | 'summary';

/**
 * `pc` — лист игрока, `npc` — лист самого мастера. Разные права: NPC виден
 * игрокам только при `visibleToPlayers`.
 */
export type PartyGrantKind = 'pc' | 'npc';

/** Что получает игрок по новому гранту, если мастер задал значение по умолчанию. */
export interface PartyDefaultGrant {
  mode: PartyGrantMode;
  permissions: SharePermissions;
}

/** Настройки партии; `playersSeeRoster` скрывает состав от игроков целиком. */
export interface PartySettings {
  playersSeeRoster: boolean;
  defaultGrant: PartyDefaultGrant;
}
