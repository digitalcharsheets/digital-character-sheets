import { resolveCharacterSystemId } from '@/games/character-system';
import { getGameModule } from '@/games/registry';
import type { PartySummaryData } from '@/games/types';
import { getCharacterFromServer } from '@/lib/server-storage';
import { readStoredUser } from '@/lib/user-schema';

import { resolveMemberColor, resolveMemberDisplayName } from './access';
import type {
  PartyGrantRecord,
  PartyMemberRecord,
  PartyRecordV1,
} from './record';
import type {
  DisplayPartyCardView,
  PartyRosterView,
  RosterEntryView,
} from './types';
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
    const [memberName, memberColor, loaded] = await Promise.all([
      nameFor(member),
      resolveMemberColor(member),
      characterFor(member, grant),
    ]);
    characters.push({
      memberId: member.id,
      memberColor,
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

/**
 * Карточки партии для публичного экрана: только активные PC-гранты, только
 * витрина плагина, без uid и полных листов. Доступность листа проверяется
 * тем же `loadGrantCharacter`, что и в ростере, поэтому удалённый/архивный
 * лист или заблокированный владелец не дают данных, а не выдают заглушку.
 */
export async function buildDisplayPartyCards(
  party: PartyRecordV1,
): Promise<DisplayPartyCardView[]> {
  const membersById = new Map(
    party.members.map((member) => [member.id, member]),
  );
  const cards: DisplayPartyCardView[] = [];
  for (const grant of party.grants) {
    if (grant.kind !== 'pc' || !grant.active) continue;
    const member = membersById.get(grant.memberId);
    if (!member) continue;
    const loaded = await loadGrantCharacter(member, grant, true);
    if (!loaded.available || !loaded.summary || !loaded.characterName) continue;
    const { summary } = loaded;
    cards.push({
      memberId: member.id,
      memberName: member.displayName,
      color: await resolveMemberColor(member),
      characterName: loaded.characterName,
      ...(summary.subtitleKey === undefined
        ? {}
        : { subtitleKey: summary.subtitleKey }),
      ...(summary.subtitleValues === undefined
        ? {}
        : { subtitleValues: summary.subtitleValues }),
      ...(summary.subtitleParts === undefined
        ? {}
        : { subtitleParts: summary.subtitleParts }),
      vitals: summary.vitals.map((vital) => ({ ...vital })),
      ...(summary.conditions === undefined
        ? {}
        : {
            conditions: summary.conditions.map((condition) => ({
              ...condition,
            })),
          }),
    });
  }
  return cards;
}

/**
 * Виталии NPC/врага для токена на экране. Скрытый от игроков NPC-грант
 * (`visibleToPlayers: false`) не даёт данных: токен останется подписью, но
 * HP/AC/состояния не утекут. HP дополнительно закрывает `showHp` токена —
 * это решает display-payload, а не эта функция.
 */
export async function buildDisplayNpcSummary(
  party: PartyRecordV1,
  characterId: string,
): Promise<{ characterName: string; summary?: PartySummaryData } | null> {
  const grant = party.grants.find(
    (candidate) =>
      candidate.kind === 'npc' &&
      candidate.characterId === characterId &&
      candidate.visibleToPlayers,
  );
  if (!grant) return null;
  const member = party.members.find(
    (candidate) => candidate.id === grant.memberId,
  );
  if (!member) return null;
  const loaded = await loadGrantCharacter(member, grant, true);
  if (!loaded.available || !loaded.characterName) return null;
  return {
    characterName: loaded.characterName,
    ...(loaded.summary ? { summary: loaded.summary } : {}),
  };
}
