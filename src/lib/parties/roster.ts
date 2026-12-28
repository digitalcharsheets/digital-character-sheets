import { resolveCharacterSystemId } from '@/games/character-system';
import { getGameModule } from '@/games/registry';
import type { PartySummaryData } from '@/games/types';
import {
  getCharacterFileSignature,
  getCharacterFromServer,
} from '@/lib/characters';
import {
  createDerivedCache,
  getFileSignature,
  getUserFile,
} from '@/lib/storage';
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

/**
 * Сводка плагина живёт отдельно от карточки гранта: один и тот же лист,
 * открытый в нескольких столах, считается один раз. Ключ — подпись файла
 * листа и редакция; внешняя правка меняет подпись, поэтому старая сводка не
 * переиспользуется. Видимость и права сюда не входят — их применяет
 * вызывающий на каждый запрос.
 */
const partySummaryCache = createDerivedCache<PartySummaryData>({
  max: 1024,
  maxBytes: 2 * 1024 * 1024,
  ttlMs: 5 * 60_000,
});

/**
 * Готовая карточка гранта по входам: подпись профиля владельца (доступность,
 * имя/цвет) и подпись файла листа (имя и витрина). Отрицательный
 * результат (`available: false`) не запоминаем: отсутствие/поломку файла
 * нельзя принимать за закэшированные данные. Роль/режим/зритель в ключ не
 * входят — это решение о показе, а не свойство листа.
 */
const rosterCardCache = createDerivedCache<LoadedGrantCharacter>({
  max: 1024,
  maxBytes: 4 * 1024 * 1024,
  ttlMs: 5 * 60_000,
  cacheable: (value) => value.available,
});

/** Наблюдаемость кэша витрин листов: только размеры и байты. */
export function partySummaryCacheStats(): {
  entries: number;
  max: number;
  bytes: number;
  maxBytes: number;
} {
  return partySummaryCache.stats();
}

/** Наблюдаемость кэша карточек ростера/ТВ: только размеры и байты. */
export function rosterCardCacheStats(): {
  entries: number;
  max: number;
  bytes: number;
  maxBytes: number;
} {
  return rosterCardCache.stats();
}

async function loadGrantCharacter(
  member: PartyMemberRecord,
  grant: PartyGrantRecord,
  includeSummary: boolean,
): Promise<LoadedGrantCharacter> {
  const [profileSignature, characterSignature] = await Promise.all([
    getFileSignature(getUserFile(member.uid)),
    getCharacterFileSignature(member.uid, grant.characterId),
  ]);
  const key = [
    member.uid,
    grant.characterId,
    profileSignature ?? '-',
    characterSignature ?? '-',
    includeSummary ? 'summary' : 'card',
  ].join('\u0000');
  const loaded = await rosterCardCache.getOrLoad(key, async () => {
    const profile = await readStoredUser(member.uid);
    if (!profile || profile.isBlocked) {
      return { characterName: null, available: false };
    }
    const character = await getCharacterFromServer(
      member.uid,
      grant.characterId,
    );
    if (!character) {
      return { characterName: null, available: false };
    }
    // Витрину считает плагин: ядро не знает, где у редакции HP и раны.
    // `mode: 'summary'` её не раскрывает — грант отдаёт только визитку.
    const systemId =
      character.systemId ?? resolveCharacterSystemId(character) ?? null;
    let summary: PartySummaryData | undefined;
    if (includeSummary && systemId) {
      const summaryKey = [
        characterSignature ?? `rev:${(character as { rev?: number }).rev ?? 0}`,
        systemId,
      ].join('\u0000');
      summary =
        (await partySummaryCache.getOrLoad(summaryKey, async () => {
          const gameModule = getGameModule(systemId);
          if (!gameModule?.partySummary) return null;
          return gameModule.partySummary(character as never);
        })) ?? undefined;
    }
    return {
      characterName: character.name,
      available: true,
      ...(summary ? { summary } : {}),
    };
  });
  return loaded ?? { characterName: null, available: false };
}

/**
 * Дешёвая подпись входов ростера для раннего 304: запись стола, профили
 * всех, чьи имена/цвет/доступность попадут в ответ, и файлы листов всех
 * видимых грантов. Содержимое листа и профиля не читается — только stat.
 */
export async function partyRosterInputSignature(
  party: PartyRecordV1,
  viewer: PartyMemberRecord,
  actorUid: string,
): Promise<string> {
  const isGm = viewer.role === 'gm' && party.ownerUid === actorUid;
  const members = visibleMembers(party, viewer);
  const grants = visibleGrants(party, viewer);
  const membersById = new Map(
    party.members.map((member) => [member.id, member]),
  );
  const profileIds = new Set(members.map((member) => member.id));
  for (const grant of grants) {
    if (membersById.has(grant.memberId)) profileIds.add(grant.memberId);
  }
  const [profiles, characters] = await Promise.all([
    Promise.all(
      [...profileIds].map(async (id) => {
        const member = membersById.get(id);
        const signature = member
          ? await getFileSignature(getUserFile(member.uid))
          : null;
        return `${id}:${signature ?? '-'}`;
      }),
    ),
    Promise.all(
      grants.map(async (grant) => {
        const member = membersById.get(grant.memberId);
        if (!member) return `${grant.id}:no-member`;
        const signature = await getCharacterFileSignature(
          member.uid,
          grant.characterId,
        );
        return `${grant.id}:${grant.characterId}:${signature ?? '-'}`;
      }),
    ),
  ]);
  return JSON.stringify({
    party,
    viewer: { id: viewer.id, uid: viewer.uid, role: viewer.role },
    actorUid,
    isGm,
    profiles: profiles.sort(),
    characters: characters.sort(),
  });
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
  const colorCache = new Map<string, Promise<string>>();

  const nameFor = (member: PartyMemberRecord): Promise<string> => {
    let pending = nameCache.get(member.id);
    if (!pending) {
      pending = resolveMemberDisplayName(member);
      nameCache.set(member.id, pending);
    }
    return pending;
  };

  const colorFor = (member: PartyMemberRecord): Promise<string> => {
    let pending = colorCache.get(member.id);
    if (!pending) {
      pending = resolveMemberColor(member);
      colorCache.set(member.id, pending);
    }
    return pending;
  };

  const [characters, memberViews] = await Promise.all([
    Promise.all(
      grants.map(async (grant): Promise<RosterEntryView | null> => {
        const member = membersById.get(grant.memberId);
        if (!member) return null;
        // Чужой лист показывается витриной: витальные данные нужны, полный
        // лист — нет. Правило общее для PC другого игрока и видимого NPC
        // мастера: полный лист чужого персонажа не открывается даже при
        // `mode: 'sheet'`.
        const restricted = !isGm && grant.memberId !== viewer.id;
        const [memberName, memberColor, loaded] = await Promise.all([
          nameFor(member),
          colorFor(member),
          loadGrantCharacter(
            member,
            grant,
            grant.mode === 'sheet' || restricted,
          ),
        ]);
        return {
          memberId: member.id,
          memberColor,
          memberName,
          characterId: grant.characterId,
          characterName: loaded.characterName,
          systemId: party.systemId,
          // Любой чужой лист для игрока — только витрина: кнопки «Открыть
          // лист» нет, а API ответит `403 summary_only` даже на `mode: 'sheet'`.
          mode: restricted ? 'summary' : grant.mode,
          kind: grant.kind,
          active: grant.active,
          available: loaded.available,
          ...(loaded.summary ? { summary: loaded.summary } : {}),
          updatedAt: grant.updatedAt,
        };
      }),
    ),
    resolveMemberViews(members),
  ]);

  return {
    members: memberViews,
    characters: characters.filter(
      (entry): entry is RosterEntryView => entry !== null,
    ),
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
  const cards = await Promise.all(
    party.grants
      .filter((grant) => grant.kind === 'pc')
      .map(async (grant): Promise<DisplayPartyCardView | null> => {
        const member = membersById.get(grant.memberId);
        if (!member) return null;
        const [loaded, memberName, color] = await Promise.all([
          loadGrantCharacter(member, grant, true),
          resolveMemberDisplayName(member),
          resolveMemberColor(member),
        ]);
        if (!loaded.available || !loaded.summary || !loaded.characterName) {
          return null;
        }
        const { summary } = loaded;
        return {
          memberId: member.id,
          characterId: grant.characterId,
          // Живое имя из профиля: снимок в party.json не переписывается при
          // смене displayName, а ТВ должен увидеть новое имя на следующем poll.
          memberName,
          color,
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
        };
      }),
  );
  return cards.filter((card): card is DisplayPartyCardView => card !== null);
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
