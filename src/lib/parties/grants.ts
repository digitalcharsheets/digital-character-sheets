import { resolveCharacterSystemId } from '@/games/character-system';
import { withDataLock } from '@/lib/data-lock';
import { isSafeId } from '@/lib/security/paths';
import { getCharacterFromServer } from '@/lib/server-storage';
import {
  parseSharePermissions,
  type SharePermissions,
} from '@/lib/share-permissions';

import { findMember, getPartyForMember, requireGm } from './access';
import { newGrantId } from './ids';
import { PARTY_LIMITS } from './limits';
import type {
  PartyGrantRecord,
  PartyMemberRecord,
  PartyRecordV1,
} from './record';
import { listPartyRecords, updateParty } from './store';
import type { PartyGrantMode, PartySettings } from './types';

/**
 * ─── LANDMARK: PARTY GRANTS ───────────────────────────────────────────────
 * Грант — разрешение владельца листа показать его столу. Создаёт его только
 * сам игрок, полным списком (`PUT /grants`), поэтому мастер не может выдать
 * себе доступ к чужому листу: он не проходит проверку владения листом.
 *
 * Проверки под `withDataLock`, потому что один инвариант — «не больше 10
 * активных грантов на лист» — считается по всем партиям, а не по одной.
 * Внутри лока пишем одну партию через `updateParty({ locked: true })`, иначе
 * повторный захват глока дал бы deadlock.
 *
 * `If-Match: <grantsRev>` обязателен: два окна не должны перетирать права
 * друг друга (last-write-wins запрещён). Конфликт возвращает текущий
 * `grantsRev`, чтобы клиент перечитал, а не потерял правку.
 */

export interface IncomingPartyGrant {
  characterId: string;
  mode: PartyGrantMode;
  permissions: SharePermissions;
}

export type ParseGrantsResult =
  | { ok: true; grants: IncomingPartyGrant[] }
  | {
      ok: false;
      status: 400 | 409;
      reason: 'invalid_payload' | 'grant_exists' | 'too_many_grants';
      error: string;
    };

/**
 * Разобрать `grants` из тела запроса. Поля `mode`/`permissions` можно не
 * присылать: тогда берутся настройки стола по умолчанию. Неизвестный ключ
 * прав — `400`, а не молчаливый default: опечатка не должна открывать раздел.
 */
export function parseIncomingGrants(
  value: unknown,
  defaults: PartySettings['defaultGrant'],
): ParseGrantsResult {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      status: 400,
      reason: 'invalid_payload',
      error: 'grants must be an array.',
    };
  }
  if (value.length > PARTY_LIMITS.grantsPerParty) {
    return {
      ok: false,
      status: 409,
      reason: 'too_many_grants',
      error: `A party holds at most ${PARTY_LIMITS.grantsPerParty} grants.`,
    };
  }

  const grants: IncomingPartyGrant[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        ok: false,
        status: 400,
        reason: 'invalid_payload',
        error: 'Each grant must be an object.',
      };
    }
    const item = raw as Record<string, unknown>;
    if (!isSafeId(item.characterId)) {
      return {
        ok: false,
        status: 400,
        reason: 'invalid_payload',
        error: 'Each grant needs a valid characterId.',
      };
    }
    if (seen.has(item.characterId)) {
      return {
        ok: false,
        status: 409,
        reason: 'grant_exists',
        error: 'The same character is listed twice.',
      };
    }
    seen.add(item.characterId);

    const mode = item.mode === undefined ? defaults.mode : item.mode;
    if (mode !== 'sheet' && mode !== 'summary') {
      return {
        ok: false,
        status: 400,
        reason: 'invalid_payload',
        error: 'mode must be "sheet" or "summary".',
      };
    }

    const permissions =
      item.permissions === undefined
        ? { ...defaults.permissions }
        : parseSharePermissions(item.permissions);
    if (!permissions) {
      return {
        ok: false,
        status: 400,
        reason: 'invalid_payload',
        error: 'permissions must contain only known boolean keys.',
      };
    }

    grants.push({ characterId: item.characterId, mode, permissions });
  }

  return { ok: true, grants };
}

export type ReplaceGrantsOutcome =
  | { ok: true; party: PartyRecordV1; grantsRev: number }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409;
      reason: string;
      error: string;
      grantsRev?: number;
    };

type ParsedActorGrant = IncomingPartyGrant & {
  visibleToPlayers?: boolean;
};

type ParseActorResult =
  | { ok: true; grants: ParsedActorGrant[] }
  | {
      ok: false;
      status: 400 | 409;
      reason: string;
      error: string;
    };

export interface ReplaceGrantsInputBase {
  partyId: string;
  actorUid: string;
  /** Текущий `grantsRev` из `If-Match`; `any` — клиент прислал `*`. */
  expectedGrantsRev: number | 'any';
  nowMs?: number;
}

interface ReplaceActorConfig {
  /** Кто заменяет набор: игрок (свои PC) или owner-GM (свои NPC). */
  role: 'player' | 'gm';
  parse: (
    value: unknown,
    defaults: PartySettings['defaultGrant'],
  ) => ParseActorResult;
  /** Дополнительная проверка перед сборкой (например, лимит active). */
  validate?: (
    party: PartyRecordV1,
    member: PartyMemberRecord,
    grants: ParsedActorGrant[],
  ) => Promise<ReplaceGrantsOutcome | null>;
  /** Собрать новые записи грантов из разобранного списка. */
  build: (
    party: PartyRecordV1,
    member: PartyMemberRecord,
    grants: ParsedActorGrant[],
    nowIso: string,
  ) => PartyGrantRecord[];
  /** Какие чужие записи сохранить при замене (остальные удаляются). */
  keep: (grant: PartyGrantRecord, memberId: string) => boolean;
}

/**
 * Общий путь замены набора грантов: членство → архив → роль → `If-Match` →
 * разбор → владение листами/редакция → лимит → запись под глоком. Различия
 * PC/NPC живут в `parse`/`validate`/`build`/`keep`, а не в двух копиях
 * проверок.
 */
async function replaceActorGrants(
  input: ReplaceGrantsInputBase & { value: unknown },
  config: ReplaceActorConfig,
): Promise<ReplaceGrantsOutcome> {
  return withDataLock(async () => {
    const membership = await getPartyForMember(input.partyId, input.actorUid);
    if (!membership) {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Party not found.',
      };
    }
    const { party, member } = membership;

    if (party.archivedAt) {
      return {
        ok: false,
        status: 403,
        reason: 'party_archived',
        error: 'An archived party is read-only.',
      };
    }
    if (config.role === 'player' && member.role !== 'player') {
      return {
        ok: false,
        status: 403,
        reason: 'gm_grants_forbidden',
        error: 'The GM cannot issue grants through this endpoint.',
      };
    }
    if (config.role === 'gm' && !requireGm(party, input.actorUid)) {
      return {
        ok: false,
        status: 403,
        reason: 'gm_required',
        error: 'Only the GM can manage NPC sheets.',
      };
    }
    if (
      input.expectedGrantsRev !== 'any' &&
      input.expectedGrantsRev !== party.grantsRev
    ) {
      return {
        ok: false,
        status: 409,
        reason: 'grants_conflict',
        error: 'Grants were changed in another request.',
        grantsRev: party.grantsRev,
      };
    }

    const parsed = config.parse(input.value, party.settings.defaultGrant);
    if (!parsed.ok) return parsed;

    for (const grant of parsed.grants) {
      const character = await getCharacterFromServer(
        input.actorUid,
        grant.characterId,
      );
      if (!character) {
        return {
          ok: false,
          status: 403,
          reason: 'not_character_owner',
          error: 'A grant points to a character of another account.',
        };
      }
      if (resolveCharacterSystemId(character) !== party.systemId) {
        return {
          ok: false,
          status: 400,
          reason: 'system_mismatch',
          error: 'A character belongs to another game edition.',
        };
      }
    }

    const rejected = config.validate
      ? await config.validate(party, member, parsed.grants)
      : null;
    if (rejected) return rejected;

    const nowIso = new Date(input.nowMs ?? Date.now()).toISOString();
    const nextGrants = config.build(party, member, parsed.grants, nowIso);
    let limitReached: ReplaceGrantsOutcome | null = null;
    const saved = await updateParty(
      party.id,
      (current) => {
        const others = current.grants.filter((grant) =>
          config.keep(grant, member.id),
        );
        if (others.length + nextGrants.length > PARTY_LIMITS.grantsPerParty) {
          limitReached = {
            ok: false,
            status: 409,
            reason: 'too_many_grants',
            error: `A party holds at most ${PARTY_LIMITS.grantsPerParty} grants.`,
          };
          return null;
        }
        return {
          ...current,
          grants: [...others, ...nextGrants],
          grantsRev: current.grantsRev + 1,
        };
      },
      { locked: true, nowMs: input.nowMs },
    );
    if (limitReached) return limitReached;
    if (!saved) {
      return {
        ok: false,
        status: 404,
        reason: 'not_found',
        error: 'Party not found.',
      };
    }
    return { ok: true, party: saved, grantsRev: saved.grantsRev };
  });
}

export interface ReplaceMemberGrantsInput extends ReplaceGrantsInputBase {
  grants: unknown;
}

/**
 * Заменить PC-гранты участника полным списком. Гранты других участников и
 * NPC мастера не трогаются: у каждого свой набор.
 */
export async function replaceMemberGrants(
  input: ReplaceMemberGrantsInput,
): Promise<ReplaceGrantsOutcome> {
  return replaceActorGrants(
    { ...input, value: input.grants },
    {
      role: 'player',
      parse: (value, defaults) => parseIncomingGrants(value, defaults),
      validate: async (party, member, grants) => {
        const previousActive = party.grants.find(
          (grant) => grant.memberId === member.id && grant.active,
        )?.characterId;
        const activeCharacterId =
          previousActive &&
          grants.some((grant) => grant.characterId === previousActive)
            ? previousActive
            : (grants[0]?.characterId ?? null);
        if (!activeCharacterId) return null;
        const activeCount = await countActiveGrantsForCharacter(
          member.uid,
          activeCharacterId,
          party.id,
        );
        if (activeCount + 1 <= PARTY_LIMITS.activeGrantsPerCharacter) {
          return null;
        }
        return {
          ok: false,
          status: 409,
          reason: 'grant_limit',
          error: `A sheet can be active in at most ${PARTY_LIMITS.activeGrantsPerCharacter} parties.`,
        };
      },
      build: (party, member, grants, nowIso) => {
        const previousActive = party.grants.find(
          (grant) => grant.memberId === member.id && grant.active,
        )?.characterId;
        const activeCharacterId =
          previousActive &&
          grants.some((grant) => grant.characterId === previousActive)
            ? previousActive
            : (grants[0]?.characterId ?? null);
        const previousByCharacter = new Map(
          party.grants
            .filter((grant) => grant.memberId === member.id)
            .map((grant) => [grant.characterId, grant]),
        );
        return grants.map((grant) => ({
          // id переиспользуется: PATCH-подобное сохранение не должно ломать
          // ссылки на грант в будущем UI.
          id: previousByCharacter.get(grant.characterId)?.id ?? newGrantId(),
          memberId: member.id,
          characterId: grant.characterId,
          mode: grant.mode,
          permissions: grant.permissions,
          kind: 'pc',
          active: grant.characterId === activeCharacterId,
          visibleToPlayers: false,
          updatedAt: nowIso,
        }));
      },
      keep: (grant, memberId) => grant.memberId !== memberId,
    },
  );
}

export interface ReplaceNpcGrantsInput extends ReplaceGrantsInputBase {
  npcs: unknown;
}

/**
 * Заменить NPC-гранты мастера полным списком. Меняются только гранты
 * `kind: 'npc'` этого мастера; гранты игроков не трогаются.
 */
export async function replaceGmNpcGrants(
  input: ReplaceNpcGrantsInput,
): Promise<ReplaceGrantsOutcome> {
  return replaceActorGrants(
    { ...input, value: input.npcs },
    {
      role: 'gm',
      parse: (value, defaults) => {
        const result = parseIncomingNpcs(value, defaults);
        return result.ok ? { ok: true, grants: result.npcs } : result;
      },
      build: (party, member, grants, nowIso) => {
        const previousByCharacter = new Map(
          party.grants
            .filter(
              (grant) => grant.memberId === member.id && grant.kind === 'npc',
            )
            .map((grant) => [grant.characterId, grant]),
        );
        return grants.map((grant) => ({
          id: previousByCharacter.get(grant.characterId)?.id ?? newGrantId(),
          memberId: member.id,
          characterId: grant.characterId,
          mode: grant.mode,
          permissions: grant.permissions,
          kind: 'npc',
          active: false,
          visibleToPlayers: grant.visibleToPlayers ?? true,
          updatedAt: nowIso,
        }));
      },
      keep: (grant, memberId) =>
        !(grant.memberId === memberId && grant.kind === 'npc'),
    },
  );
}

/**
 * Активные гранты на лист во всех партиях, кроме указанной. Нужен, чтобы
 * лимит «10 столов на лист» считался по системе, а не по одной партии.
 */
async function countActiveGrantsForCharacter(
  ownerUid: string,
  characterId: string,
  exceptPartyId: string,
): Promise<number> {
  let count = 0;
  for (const party of await listPartyRecords()) {
    if (party.id === exceptPartyId) continue;
    const member = findMember(party, ownerUid);
    if (!member) continue;
    for (const grant of party.grants) {
      if (
        grant.memberId === member.id &&
        grant.characterId === characterId &&
        grant.active
      ) {
        count += 1;
      }
    }
  }
  return count;
}

/**
 * Снять гранты на лист во всех столах (удаление/архивация листа, удаление
 * аккаунта). `locked: true` обязателен, если вызывающий уже держит
 * `withDataLock`: иначе повторный захват даст deadlock.
 *
 * Если снят активный грант, активным становится первый оставшийся PC-грант
 * участника: «Мой персонаж» не должен молча исчезнуть.
 */
export async function revokePartyGrantsForCharacter(
  ownerUid: string,
  characterId: string,
  options: { locked?: boolean } = {},
): Promise<number> {
  const run = async (): Promise<number> => {
    let removed = 0;
    for (const party of await listPartyRecords()) {
      const member = findMember(party, ownerUid);
      if (!member) continue;

      const own = party.grants.filter(
        (grant) =>
          grant.memberId === member.id && grant.characterId === characterId,
      );
      if (own.length === 0) continue;

      const removeIds = new Set(own.map((grant) => grant.id));
      const wasActive = own.some((grant) => grant.active);
      const remaining = party.grants.filter(
        (grant) => !removeIds.has(grant.id),
      );

      let next = remaining;
      if (wasActive) {
        const promote = remaining.find(
          (grant) => grant.memberId === member.id && grant.kind === 'pc',
        );
        next = remaining.map((grant) => {
          if (grant.memberId !== member.id || grant.kind !== 'pc') return grant;
          return { ...grant, active: promote?.id === grant.id };
        });
      }

      const saved = await updateParty(
        party.id,
        (current) => ({
          ...current,
          grants: next,
          grantsRev: current.grantsRev + 1,
        }),
        { locked: true },
      );
      if (saved) removed += own.length;
    }
    return removed;
  };

  return options.locked ? run() : withDataLock(run);
}

export interface IncomingNpcGrant extends IncomingPartyGrant {
  visibleToPlayers: boolean;
}

export type ParseNpcsResult =
  | { ok: true; npcs: IncomingNpcGrant[] }
  | Extract<ParseGrantsResult, { ok: false }>;

/**
 * NPC-гранты мастера: свой лист, который виден игрокам только при
 * `visibleToPlayers`. Формат повторяет `grants`, плюс флаг видимости;
 * `mode`/`permissions` по умолчанию берутся из настроек стола.
 */
export function parseIncomingNpcs(
  value: unknown,
  defaults: PartySettings['defaultGrant'],
): ParseNpcsResult {
  const parsed = parseIncomingGrants(value, defaults);
  if (!parsed.ok) return parsed;
  if (!Array.isArray(value)) {
    return {
      ok: false,
      status: 400,
      reason: 'invalid_payload',
      error: 'npcs must be an array.',
    };
  }
  const byId = new Map<string, unknown>();
  for (const raw of value) {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const item = raw as Record<string, unknown>;
      if (typeof item.characterId === 'string') {
        byId.set(item.characterId, item.visibleToPlayers);
      }
    }
  }
  const npcs: IncomingNpcGrant[] = [];
  for (const grant of parsed.grants) {
    const visible = byId.get(grant.characterId);
    if (visible !== undefined && typeof visible !== 'boolean') {
      return {
        ok: false,
        status: 400,
        reason: 'invalid_payload',
        error: 'visibleToPlayers must be a boolean.',
      };
    }
    npcs.push({
      ...grant,
      visibleToPlayers: visible === undefined ? true : visible,
    });
  }
  return { ok: true, npcs };
}
