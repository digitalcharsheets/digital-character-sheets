import { resolveCharacterSystemId } from '@/games/character-system';
import { getGameModule } from '@/games/registry';
import type { PartySummaryData } from '@/games/types';
import { getCharacterFromServer } from '@/lib/characters';
import { readStoredUser } from '@/lib/user-schema';

import {
  resolveMemberColor,
  resolveMemberDisplayName,
  visibleGrants,
  visibleMembers,
} from './access';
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
  // Матрица видимости — в `access.ts`: карточка стола считает счётчики по тем
  // же спискам, поэтому расходиться им нельзя.
  const members = visibleMembers(party, viewer);
  const grants = visibleGrants(party, viewer);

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
    // Чужой лист показывается витриной: витальные данные нужны, полный лист —
    // нет. Правило общее для PC другого игрока и видимого NPC мастера: полный
    // лист чужого персонажа не открывается даже при `mode: 'sheet'`.
    const restricted = !isGm && grant.memberId !== viewer.id;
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
  for (const grant of grants) {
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
      // Любой чужой лист для игрока — только витрина: кнопки «Открыть лист»
      // нет, а API ответит `403 summary_only` даже на `mode: 'sheet'`.
      mode: !isGm && grant.memberId !== viewer.id ? 'summary' : grant.mode,
      kind: grant.kind,
      active: grant.active,
      available: loaded.available,
      ...(loaded.summary ? { summary: loaded.summary } : {}),
      updatedAt: grant.updatedAt,
    });
  }

  return {
    members: await resolveMemberViews(members),
    characters,
  };
}

/**
 * Карточки партии для публичного экрана: все PC-гранты, только витрина
 * плагина, без uid и полных листов. Показываем и неактивные листы игрока:
 * на ТВ должен быть весь его состав, а не один «активный» персонаж.
 * Доступность листа проверяется тем же `loadGrantCharacter`, что и в ростере,
 * поэтому удалённый/архивный лист или заблокированный владелец не дают
 * данных, а не выдают заглушку.
 */
export async function buildDisplayPartyCards(
  party: PartyRecordV1,
): Promise<DisplayPartyCardView[]> {
  const membersById = new Map(
    party.members.map((member) => [member.id, member]),
  );
  const cards: DisplayPartyCardView[] = [];
  for (const grant of party.grants) {
    if (grant.kind !== 'pc') continue;
    const member = membersById.get(grant.memberId);
    if (!member) continue;
    const loaded = await loadGrantCharacter(member, grant, true);
    if (!loaded.available || !loaded.summary || !loaded.characterName) continue;
    const { summary } = loaded;
    cards.push({
      memberId: member.id,
      characterId: grant.characterId,
      // Живое имя из профиля: снимок в party.json не переписывается при
      // смене displayName, а ТВ должен увидеть новое имя на следующем poll.
      memberName: await resolveMemberDisplayName(member),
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
      vitals: summary.vitals.map((vital) => ({
        id: vital.id,
        labelKey: vital.labelKey,
        value: vital.value,
        ...(vital.id === summary.healthVitalId ? { isHealth: true } : {}),
      })),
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
 * Виталии листа для токена на экране: NPC/враг — по видимому гранту мастера,
 * PC — по гранту своего участника (те же данные, что уже есть в карточке
 * партии). Скрытый NPC-грант данных не даёт, поэтому токен останется
 * подписью. HP дополнительно закрывает `showHp` токена — это решает
 * display-payload, а не эта функция.
 */
export async function buildDisplayTokenSummary(
  party: PartyRecordV1,
  characterId: string,
  pcMemberId?: string,
): Promise<{ characterName: string; summary?: PartySummaryData } | null> {
  const grant = party.grants.find((candidate) => {
    if (candidate.characterId !== characterId) return false;
    if (candidate.kind === 'npc') {
      return pcMemberId === undefined && candidate.visibleToPlayers;
    }
    return pcMemberId !== undefined && candidate.memberId === pcMemberId;
  });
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
