import { avatarColor } from '@/lib/avatar';
import { readStoredUser } from '@/lib/user-schema';

import type {
  PartyGrantRecord,
  PartyMemberRecord,
  PartyRecordV1,
} from './record';
import { readPartyRecord } from './store';

/**
 * ─── LANDMARK: PARTY ACCESS ────────────────────────────────────────────────
 * Матрица доступа партии. Каждая проверка начинается с членства: нет
 * участника — `null`/`false`, и роут отвечает `404`, а не `403`, чтобы не
 * подтверждать существование чужого стола.
 *
 * Главный инвариант: мастер **не может** получить доступ к чужому листу без
 * гранта. Грант создаёт владелец листа (`grants.ts`), поэтому `canReadCharacter`
 * требует и грант, и подходящую роль/владельца.
 *
 * uid наружу не отдаётся: вызывающий работает с `member.id`, а uid остаётся
 * в этой записи.
 */

export interface PartyMembership {
  party: PartyRecordV1;
  member: PartyMemberRecord;
}

/** Участник по uid; `null` — нет членства (в том числе чужой/несуществующий). */
export function findMember(
  party: PartyRecordV1,
  uid: string,
): PartyMemberRecord | null {
  return party.members.find((member) => member.uid === uid) ?? null;
}

/** Партия и членство текущего пользователя; `null` — нет доступа. */
export async function getPartyForMember(
  partyId: string,
  uid: string,
): Promise<PartyMembership | null> {
  const party = await readPartyRecord(partyId);
  if (!party) return null;
  const member = findMember(party, uid);
  return member ? { party, member } : null;
}

/** Владелец-мастер; в P1 только owner, co-GM не вводится. */
export function requireGm(party: PartyRecordV1, uid: string): boolean {
  if (party.ownerUid !== uid) return false;
  return findMember(party, uid)?.role === 'gm';
}

/** Грант на конкретный лист участника; `null` — доступа нет. */
export function findGrant(
  party: PartyRecordV1,
  memberId: string,
  characterId: string,
): PartyGrantRecord | null {
  return (
    party.grants.find(
      (grant) =>
        grant.memberId === memberId && grant.characterId === characterId,
    ) ?? null
  );
}

/** Владелец-мастер: роль `gm` и uid совпадает с владельцем стола. */
export function isOwnerGm(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): boolean {
  return member.role === 'gm' && party.ownerUid === member.uid;
}

/**
 * Состав, который видит зритель: мастер — всех; игрок — всех только при
 * `playersSeeRoster`, иначе лишь себя. Счётчики карточки стола считают по
 * этому же списку, иначе шапка обещает больше участников, чем показывает
 * вкладка «Участники».
 */
export function visibleMembers(
  party: PartyRecordV1,
  viewer: PartyMemberRecord,
): PartyMemberRecord[] {
  if (isOwnerGm(party, viewer) || party.settings.playersSeeRoster) {
    return party.members;
  }
  return party.members.filter((member) => member.id === viewer.id);
}

/**
 * Гранты, которые видит зритель: мастер — все; игрок — свои, открытые ему NPC
 * и чужие PC при включённых `playersSeeRoster` и `playersSeeOtherCharacters`.
 * Это ровно те строки, из которых собирается ростер.
 */
export function visibleGrants(
  party: PartyRecordV1,
  viewer: PartyMemberRecord,
): PartyGrantRecord[] {
  if (isOwnerGm(party, viewer)) return party.grants;
  const showOtherCharacters =
    party.settings.playersSeeRoster && party.settings.playersSeeOtherCharacters;
  return party.grants.filter(
    (grant) =>
      grant.memberId === viewer.id ||
      (grant.kind === 'npc' ? grant.visibleToPlayers : showOtherCharacters),
  );
}

/** Членство достаточно, чтобы читать партию (архив тоже читается). */
export function canReadParty(party: PartyRecordV1, uid: string): boolean {
  return findMember(party, uid) !== null;
}

/**
 * Может ли `actorUid` прочитать лист `(memberId, characterId)`.
 * Возвращает грант, чтобы вызывающий сразу знал `mode` и `permissions`.
 *
 * - PC: владелец листа — всегда; мастер — только при наличии гранта.
 * - NPC: мастер — всегда; игрок — только при `visibleToPlayers`.
 *
 * Найденный грант не гарантирует полный лист: `readPartyCharacter` отдаёт
 * игроку только визитку чужого листа (PC другого игрока или видимый NPC),
 * полный лист открывает лишь владелец или мастер этого стола.
 */
export function canReadCharacter(
  party: PartyRecordV1,
  actorUid: string,
  memberId: string,
  characterId: string,
): PartyGrantRecord | null {
  const actor = findMember(party, actorUid);
  if (!actor) return null;

  const grant = findGrant(party, memberId, characterId);
  if (!grant) return null;

  const isOwnerGm = actor.role === 'gm' && party.ownerUid === actorUid;
  if (grant.kind === 'npc') {
    return isOwnerGm || grant.visibleToPlayers ? grant : null;
  }

  if (actor.id === memberId) return grant;
  return isOwnerGm ? grant : null;
}

/**
 * Актуальное имя участника. В файле лежит снимок на момент входа: если
 * профиль удалён, стол всё равно показывает, кто играл, а живой профиль
 * переименование подхватывает без перезаписи `party.json`.
 */
export async function resolveMemberDisplayName(
  member: PartyMemberRecord,
): Promise<string> {
  const profile = await readStoredUser(member.uid);
  return profile?.displayName?.trim() || member.displayName;
}

/**
 * Цвет иконки участника — тот же, что у профиля: seed — логин (username),
 * а не displayName и не внутренний memberId. Так игрок узнаёт свой токен,
 * карточку партии, список участников и аватар в шапке по одному цвету.
 */
export async function resolveMemberColor(
  member: PartyMemberRecord,
): Promise<string> {
  const profile = await readStoredUser(member.uid);
  return avatarColor(profile?.username ?? member.id);
}
