/**
 * Фикстуры сцен для хост-тестов: стол мастера с игроком, валидные примитивы
 * и вызовы сервиса через прод-функции.
 *
 * Живёт отдельным подпутём (`@tests/support/party-scenes`), чтобы оба набора
 * (модель/лимиты и жизненный цикл) не копировали один и тот же стол.
 */

import { getPartySceneFile } from '@/lib/data-dir';
import { newUid } from '@/lib/ids';
import type { PartyRecordV1 } from '@/lib/parties/record';
import { createPartyScene, PartySceneError } from '@/lib/parties/scenes';
import { readPartyRecord } from '@/lib/parties/store';

import { createPartyWithPlayer } from './party-fixtures';

/** Фиксированное время, чтобы `createdAt` не дрейфовал между прогонами. */
export const SCENE_TEST_NOW = Date.parse('2026-06-01T12:00:00.000Z');

export interface SceneParty {
  gmUid: string;
  playerUid: string;
  party: PartyRecordV1;
}

/** Стол мастера с одним игроком; данные ложатся в текущий DCS_DATA_DIR. */
export async function newSceneParty(): Promise<SceneParty> {
  const gmUid = newUid();
  const playerUid = newUid();
  const party = await createPartyWithPlayer({ ownerUid: gmUid, playerUid });
  return { gmUid, playerUid, party };
}

/** Перечитать партию: сервис пишет под локом в живую запись. */
export async function reloadParty(partyId: string): Promise<PartyRecordV1> {
  return (await readPartyRecord(partyId))!;
}

export function scenePath(partyId: string, sceneId: string): string {
  const file = getPartySceneFile(partyId, sceneId);
  if (!file) throw new Error('unexpected scene id');
  return file;
}

/** Валидная фигура схемы v2: роль поверхности отделена от геометрии. */
export function makeShape(id: string, role = 'floor') {
  return {
    id,
    kind: 'polygon',
    role,
    opacity: 1,
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 0, y: 3 },
    ],
  };
}

export function makeToken(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    kind: 'enemy',
    label: 'Гарпия A',
    x: 2,
    y: 2,
    size: 1,
    visible: true,
    showHp: false,
    ...overrides,
  };
}

/** Сцена с одним ревизионным шагом; возвращает запись и свежий стол. */
export async function createScene(
  party: PartyRecordV1,
  gmUid: string,
  name = 'Мост через каньон',
): Promise<{
  scene: Awaited<ReturnType<typeof createPartyScene>>;
  party: PartyRecordV1;
}> {
  const scene = await createPartyScene(
    party,
    gmUid,
    { name },
    { nowMs: SCENE_TEST_NOW + 1000 },
  );
  return { scene, party: await reloadParty(party.id) };
}

export async function expectSceneError(
  promise: Promise<unknown>,
): Promise<PartySceneError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof PartySceneError) return error;
    throw error;
  }
  throw new Error('expected PartySceneError');
}
