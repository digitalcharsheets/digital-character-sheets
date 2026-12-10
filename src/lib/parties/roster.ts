import { resolveCharacterSystemId } from '@/games/character-system';
import { getGameModule } from '@/games/registry';
import type { PartySummaryData } from '@/games/types';
import { getCharacterFromServer } from '@/lib/server-storage';
import { readStoredUser } from '@/lib/user-schema';

import { resolveMemberDisplayName } from './access';
import type {
  PartyGrantRecord,
  PartyMemberRecord,
  PartyRecordV1,
} from './record';
import type { PartyRosterView, RosterEntryView } from './types';
import { resolveMemberViews } from './views';

/**
 * ─── LANDMARK: PARTY ROSTER ───────────────────────────────────────────────
 * Визитки стола: имя персонажа, редакция, режим и доступность листа — без
 * полного листа и без uid. Мастер видит все гранты; игрок — свои и видимые
 * NPC, но не чужие PC-визитки (матрица §4.1).
 *
 * Игрок узнаёт, что лист стал недоступен (`available: false`), а не получает
 * молчаливую дырку: удалённый/архивный лист или заблокированный владелец
 * оставляют карточку с именем и статусом.
 */

interface LoadedGrantCharacter {
  characterName: string | null;
  available: boolean;
  summary?: PartySummaryData;
}

async function loadGrantCharacter(
  member: PartyMemberRecord,
  grant: PartyGrantRecord,
  includeSummary: boolean,
): Promise<LoadedGrantCharacter> {
  const profile = await readStoredUser(member.uid);
  if (!profile || profile.isBlocked) {
    return { characterName: null, available: false };
  }
  const character = await getCharacterFromServer(member.uid, grant.characterId);
  if (!character) {
    return { characterName: null, available: false };
  }
  // Витрину считает плагин: ядро не знает, где у редакции HP и раны.
  // `mode: 'summary'` её не раскрывает — грант отдаёт только визитку.
  const systemId =
    character.systemId ?? resolveCharacterSystemId(character) ?? null;
  const gameModule = systemId ? getGameModule(systemId) : undefined;
  const summary = includeSummary
    ? gameModule?.partySummary?.(character as never)
    : undefined;
  return {
    characterName: character.name,
    available: true,
    ...(summary ? { summary } : {}),
  };
}

export async function buildPartyRoster(
  party: PartyRecordV1,
  viewer: PartyMemberRecord,
  actorUid: string,
): Promise<PartyRosterView> {
  const isGm = viewer.role === 'gm' && party.ownerUid === actorUid;
  const visibleMembers =
    isGm || party.settings.playersSeeRoster
      ? party.members
      : party.members.filter((member) => member.id === viewer.id);

  // Чужие PC — только если мастер включил видимость состава и самих
  // персонажей: иначе карточка выдала бы имя игрока, которого он скрыл.
  const showOtherCharacters =
    isGm ||
    (party.settings.playersSeeRoster &&
      party.settings.playersSeeOtherCharacters);
  const visibleGrants = party.grants.filter(
    (grant) =>
      isGm ||
      grant.memberId === viewer.id ||
      (grant.kind === 'npc' ? grant.visibleToPlayers : showOtherCharacters),
  );

  const membersById = new Map(
    party.members.map((member) => [member.id, member]),
  );
  const nameCache = new Map<string, Promise<string>>();
  const characterCache = new Map<string, Promise<LoadedGrantCharacter>>();

  const nameFor = (member: PartyMemberRecord): Promise<string> => {
    let pending = nameCache.get(member.id);
    if (!pending) {
      pending = resolveMemberDisplayName(member);
      nameCache.set(member.id, pending);
    }
    return pending;
  };

  const characterFor = (
    member: PartyMemberRecord,
    grant: PartyGrantRecord,
  ): Promise<LoadedGrantCharacter> => {
    // Чужой PC показывается витриной: витальные данные нужны, полный лист —
    // нет, поэтому визитка собирается даже при `mode: 'sheet'`.
    const restricted =
      !isGm && grant.memberId !== viewer.id && grant.kind === 'pc';
    const key = `${member.id}:${grant.characterId}:${restricted ? 'card' : 'grant'}`;
    let pending = characterCache.get(key);
    if (!pending) {
      pending = loadGrantCharacter(
        member,
        grant,
        grant.mode === 'sheet' || restricted,
      );
      characterCache.set(key, pending);
    }
    return pending;
  };

  const characters: RosterEntryView[] = [];
  for (const grant of visibleGrants) {
    const member = membersById.get(grant.memberId);
    if (!member) continue;
    const [memberName, loaded] = await Promise.all([
      nameFor(member),
      characterFor(member, grant),
    ]);
    characters.push({
      memberId: member.id,
      memberName,
      characterId: grant.characterId,
      characterName: loaded.characterName,
      systemId: party.systemId,
      // Чужой PC — только витрина: `summary` не даёт кнопки «Открыть лист»,
      // а API всё равно ответит `403` на полный лист. Видимый NPC сохраняет
      // режим, который выдал мастер: сводку или полный лист.
      mode:
        !isGm && grant.kind === 'pc' && grant.memberId !== viewer.id
          ? 'summary'
          : grant.mode,
      kind: grant.kind,
      active: grant.active,
      available: loaded.available,
      ...(loaded.summary ? { summary: loaded.summary } : {}),
      updatedAt: grant.updatedAt,
    });
  }

  return {
    members: await resolveMemberViews(visibleMembers),
    characters,
  };
}
