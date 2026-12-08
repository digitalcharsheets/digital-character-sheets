/**
 * Фикстуры партий для хост-тестов: общий стол с игроком и листы игрока.
 *
 * `createPartyWithPlayer` собирает партию через прод-функции (`createParty`,
 * `updateParty`), а не пишет `party.json` руками: тест проверяет тот же путь,
 * которым пользуется приложение. Редакция берётся из реестра, поэтому хелпер
 * не знает имён игр и не ломается при удалении плагина.
 *
 * Живёт отдельным подпутём (`@tests/support/party-fixtures`), чтобы не
 * раздувать индекс кита: он нужен только сценариям партий.
 */

import { newUid } from '@/lib/ids';
import { newMemberId } from '@/lib/parties/ids';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { createParty, updateParty } from '@/lib/parties/store';
import { saveCharacterToServer } from '@/lib/server-storage';

import { makeCharacter, pluginIds } from './fixtures';

/** Фиксированное время, чтобы `createdAt`/`joinedAt` не дрейфовали. */
export const PARTY_TEST_NOW = Date.parse('2026-05-12T18:00:00.000Z');
export const PARTY_TEST_NOW_ISO = new Date(PARTY_TEST_NOW).toISOString();
/** Первый установленный плагин; тест не выбирает конкретную редакцию. */
export const PARTY_TEST_SYSTEM = pluginIds()[0];

export interface CreatePartyWithPlayerOptions {
  ownerUid?: string;
  ownerDisplayName?: string;
  playerUid: string;
  playerDisplayName?: string;
  systemId?: string;
  name?: string;
  nowMs?: number;
}

/** Добавить игрока в партию и вернуть обновлённую запись. */
export async function addPartyPlayer(
  partyId: string,
  uid: string,
  displayName: string,
  nowMs = PARTY_TEST_NOW,
): Promise<PartyRecordV1> {
  const updated = await updateParty(
    partyId,
    (current) => ({
      ...current,
      members: [
        ...current.members,
        {
          id: newMemberId(),
          uid,
          role: 'player',
          displayName,
          joinedAt: new Date(nowMs).toISOString(),
        },
      ],
    }),
    { nowMs },
  );
  if (!updated) throw new Error('party fixture: party disappeared');
  return updated;
}

/** Партия мастера с одним игроком; владелец по умолчанию — отдельный uid. */
export async function createPartyWithPlayer(
  options: CreatePartyWithPlayerOptions,
): Promise<PartyRecordV1> {
  const party = await createParty({
    name: options.name ?? 'Стол',
    systemId: options.systemId ?? PARTY_TEST_SYSTEM,
    ownerUid: options.ownerUid ?? newUid(),
    ownerDisplayName: options.ownerDisplayName ?? 'Master',
    nowMs: options.nowMs ?? PARTY_TEST_NOW,
  });
  return addPartyPlayer(
    party.id,
    options.playerUid,
    options.playerDisplayName ?? 'Player',
    options.nowMs ?? PARTY_TEST_NOW,
  );
}

/** Сохранить листы игрока: по умолчанию `char-a` и `char-b`. */
export async function seedPartySheets(
  playerUid: string,
  ids: readonly string[] = ['char-a', 'char-b'],
): Promise<void> {
  for (const id of ids) {
    await saveCharacterToServer(
      playerUid,
      makeCharacter(PARTY_TEST_SYSTEM, { id, name: id }),
    );
  }
}
