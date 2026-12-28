import {
  getFileSignature,
  getPartyJournalFile,
  getUserFile,
} from '@/lib/storage';

import {
  isOwnerGm,
  resolveMemberColor,
  resolveMemberDisplayName,
  visibleGrants,
  visibleMembers,
} from './access';
import { getPartyLastSessionAt } from './docs';
import type {
  PartyGrantRecord,
  PartyMemberRecord,
  PartyRecordV1,
} from './record';
import { listPartyRecords } from './store';
import type { PartyGrantView, PartyMemberView, PartyView } from './types';

/**
 * ─── LANDMARK: PARTY VIEWS ────────────────────────────────────────────────
 * Публичные представления партии: uid, ownerUid и список чужих столов сюда не
 * попадают. Роль — роль спрашивающего; счётчики нужны для карточки стола и
 * предупреждения multi-table.
 *
 * `displayName` участника подставляется актуальный (из профиля), а снимок в
 * `party.json` остаётся запасным вариантом: переименование не требует
 * перезаписи партии.
 */

/**
 * Карточка стола. Дата последней сессии читается из журнала, поэтому функция
 * асинхронна: `updatedAt` партии двигают переименование и настройки, и по нему
 * нельзя судить, когда играли.
 */
export async function toPartyView(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): Promise<PartyView> {
  // Счётчики считаем по видимым зрителю строкам: у игрока за скрытыми
  // настройками стоят чужие листы и состав, и «4 characters» в шапке при
  // одной карточке в ростере — ложь, которую видно на одном экране.
  const members = visibleMembers(party, member);
  const grants = visibleGrants(party, member);
  return {
    id: party.id,
    name: party.name,
    description: party.description,
    systemId: party.systemId,
    role: member.role,
    createdAt: party.createdAt,
    updatedAt: party.updatedAt,
    rev: party.rev,
    grantsRev: party.grantsRev,
    archivedAt: party.archivedAt ?? null,
    memberCount: members.length,
    grantCount: grants.length,
    activeGrantCount: grants.filter((grant) => grant.active).length,
    lastSessionAt: await getPartyLastSessionAt(party.id),
    settings: party.settings,
  };
}

export function toGrantView(grant: PartyGrantRecord): PartyGrantView {
  return {
    id: grant.id,
    memberId: grant.memberId,
    characterId: grant.characterId,
    mode: grant.mode,
    permissions: grant.permissions,
    kind: grant.kind,
    active: grant.active,
    visibleToPlayers: grant.visibleToPlayers,
    updatedAt: grant.updatedAt,
  };
}

/** Состав с актуальными именами; порядок — как в записи (владелец первый). */
export async function resolveMemberViews(
  members: readonly PartyMemberRecord[],
): Promise<PartyMemberView[]> {
  return Promise.all(
    members.map(async (member) => ({
      id: member.id,
      displayName: await resolveMemberDisplayName(member),
      color: await resolveMemberColor(member),
      role: member.role,
      joinedAt: member.joinedAt,
    })),
  );
}

export interface ListPartyViewsOptions {
  /** `true` — только архивные, `false` — только активные. */
  archived?: boolean;
}

export interface PartyDetailView {
  party: PartyView;
  members: PartyMemberView[];
  grants: PartyGrantView[];
}

/**
 * Дешёвая подпись входов карточки для раннего 304: запись стола, зритель,
 * профили видимых участников (имя/цвет) и подпись журнала (последняя сессия).
 * Содержимое листов и профилей не читается — только stat; права проверены
 * вызывающим (`withPartyContext`) на каждый запрос.
 */
export async function partyDetailInputSignature(
  party: PartyRecordV1,
  viewer: PartyMemberRecord,
  actorUid: string,
): Promise<string> {
  const members = visibleMembers(party, viewer);
  const journalFile = getPartyJournalFile(party.id);
  const [journalSignature, profiles] = await Promise.all([
    journalFile ? getFileSignature(journalFile) : Promise.resolve(null),
    Promise.all(
      members.map(async (member) => {
        const signature = await getFileSignature(getUserFile(member.uid));
        return `${member.id}:${signature ?? '-'}`;
      }),
    ),
  ]);
  return JSON.stringify({
    party,
    viewer: { id: viewer.id, uid: viewer.uid, role: viewer.role },
    actorUid,
    journal: journalSignature ?? '-',
    profiles: profiles.sort(),
  });
}

/**
 * Детальная карточка: состав и гранты по матрице. Мастер видит всех
 * участников и все гранты; игрок — состав только при `playersSeeRoster` и
 * лишь свои гранты. uid по-прежнему не выходит.
 */
export async function buildPartyDetail(
  party: PartyRecordV1,
  viewer: PartyMemberRecord,
  actorUid: string,
): Promise<PartyDetailView> {
  const isGm = isOwnerGm(party, viewer) && party.ownerUid === actorUid;
  const members = visibleMembers(party, viewer);
  const grants = isGm
    ? party.grants
    : party.grants.filter((grant) => grant.memberId === viewer.id);

  return {
    party: await toPartyView(party, viewer),
    members: (await resolveMemberViews(members)).map((member) => ({
      ...member,
      self: member.id === viewer.id,
    })),
    grants: grants.map(toGrantView),
  };
}

export interface PartyListSnapshot {
  pairs: { party: PartyRecordV1; member: PartyMemberRecord }[];
  /** Подпись входов списка: записи видимых столов и их журналы. */
  signature: string;
}

/**
 * Дешёвый снимок списка «мои столы»: записи столов читаются через кэш чтения
 * (это нужно, чтобы знать членство), а журналы только `stat`-ятся. Сборка
 * карточек (профили/последняя сессия) идёт отдельно, после проверки ETag.
 */
export async function getPartyListSnapshot(
  uid: string,
  options: ListPartyViewsOptions = {},
): Promise<PartyListSnapshot> {
  const archived = options.archived === true;
  const pairs: { party: PartyRecordV1; member: PartyMemberRecord }[] = [];
  for (const party of await listPartyRecords()) {
    const member = party.members.find((item) => item.uid === uid);
    if (!member) continue;
    if (Boolean(party.archivedAt) !== archived) continue;
    pairs.push({ party, member });
  }
  const parts = await Promise.all(
    pairs.map(async ({ party }) => {
      const journalFile = getPartyJournalFile(party.id);
      const journalSignature = journalFile
        ? await getFileSignature(journalFile)
        : null;
      return `${party.id}\u0000${JSON.stringify(party)}\u0000${journalSignature ?? '-'}`;
    }),
  );
  return {
    pairs,
    signature: `${archived ? '1' : '0'}\u0000${uid}\u0000${parts.join('|')}`,
  };
}

/** Собрать карточки из уже проверенного снимка списка. */
export async function buildPartyViewsFromSnapshot(
  snapshot: PartyListSnapshot,
): Promise<PartyView[]> {
  // Дату последней сессии читаем параллельно: у активного игрока столов до 20,
  // последовательные `stat` по журналам складывались в заметную паузу.
  return Promise.all(
    snapshot.pairs.map(({ party, member }) => toPartyView(party, member)),
  );
}
