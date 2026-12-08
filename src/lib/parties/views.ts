import { resolveMemberDisplayName } from './access';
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

export function toPartyView(
  party: PartyRecordV1,
  member: PartyMemberRecord,
): PartyView {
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
    memberCount: party.members.length,
    grantCount: party.grants.length,
    activeGrantCount: party.grants.filter((grant) => grant.active).length,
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
 * Детальная карточка: состав и гранты по матрице. Мастер видит всех
 * участников и все гранты; игрок — состав только при `playersSeeRoster` и
 * лишь свои гранты. uid по-прежнему не выходит.
 */
export async function buildPartyDetail(
  party: PartyRecordV1,
  viewer: PartyMemberRecord,
  actorUid: string,
): Promise<PartyDetailView> {
  const isGm = viewer.role === 'gm' && party.ownerUid === actorUid;
  const members =
    isGm || party.settings.playersSeeRoster
      ? party.members
      : party.members.filter((member) => member.id === viewer.id);
  const grants = isGm
    ? party.grants
    : party.grants.filter((grant) => grant.memberId === viewer.id);

  return {
    party: toPartyView(party, viewer),
    members: await resolveMemberViews(members),
    grants: grants.map(toGrantView),
  };
}

/** Все столы пользователя (активные или архивные), свежие сверху. */
export async function listPartyViewsForUser(
  uid: string,
  options: ListPartyViewsOptions = {},
): Promise<PartyView[]> {
  const archived = options.archived === true;
  const views: PartyView[] = [];
  for (const party of await listPartyRecords()) {
    const member = party.members.find((item) => item.uid === uid);
    if (!member) continue;
    if (Boolean(party.archivedAt) !== archived) continue;
    views.push(toPartyView(party, member));
  }
  return views;
}
