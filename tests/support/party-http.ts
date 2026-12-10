/**
 * HTTP-каркас API-тестов столов: адрес, `params` динамических сегментов
 * Next App Router и вызовы archive/restore как обычных route handler'ов.
 *
 * Живёт отдельным подпутём (`@tests/support/party-http`), чтобы не раздувать
 * индекс кита: он нужен только сценариям партий. Копии этого блока в каждом
 * тесте расходились при правках путей и дублировались по jscpd, поэтому
 * минимум вынесен сюда.
 */

import fs from 'node:fs';
import path from 'node:path';

import { expect } from 'vitest';

import { POST as archiveRoute } from '@/app/api/parties/[id]/archive/route';
import { POST as restoreRoute } from '@/app/api/parties/[id]/restore/route';
import { DELETE as partyDelete } from '@/app/api/parties/[id]/route';
import { getPartyDir, getPartyTrashDir } from '@/lib/data-dir';

import { cookieFor, register } from './character-flows';
import { req } from './http';
import { createPartyWithPlayer } from './party-fixtures';

export const PARTY_API = 'http://localhost/api/parties';

/** URL стола; суффикс — путь вложенного ресурса (`/archive`, `/characters`). */
export function partyUrl(id: string, suffix = ''): string {
  return `${PARTY_API}/${id}${suffix}`;
}

/** `params` динамического сегмента Next App Router. */
export function paramsFor(id: string) {
  return { params: Promise.resolve({ id }) };
}

/** `params` сцены: `[sceneId]` лежит вложенно под `[id]`. */
export function sceneParams(id: string, sceneId: string) {
  return { params: Promise.resolve({ id, sceneId }) };
}

/**
 * `params` вложенного документа: notes и shared читают `docId`, journal —
 * `sessionId`, поэтому ключи оба: лишний роут просто не смотрит.
 */
export function itemParams(id: string, item: string) {
  return { params: Promise.resolve({ id, docId: item, sessionId: item }) };
}

/** Владелец уводит стол в архив; статус ответа проверяет вызывающий тест. */
export function archiveAs(cookie: string, id: string) {
  return archiveRoute(
    req(partyUrl(id, '/archive'), 'POST', { cookie }),
    paramsFor(id),
  );
}

/** Восстановление из архива; предусловие «стол архивный» — на тесте. */
export function restoreAs(cookie: string, id: string) {
  return restoreRoute(
    req(partyUrl(id, '/restore'), 'POST', { cookie }),
    paramsFor(id),
  );
}

/** DELETE стола владельцем; статус и тело ответа проверяет тест. */
export function deleteAs(cookie: string, id: string) {
  return partyDelete(req(partyUrl(id), 'DELETE', { cookie }), paramsFor(id));
}

/**
 * Следы DELETE архивного стола: каталог стола исчез, в `.trash/parties`
 * появились записи. Список отдаётся целиком — вид записи и срок проверяет
 * тест.
 */
export function partyTrashEntries(partyId: string): string[] {
  const partyDir = getPartyDir(partyId);
  if (!partyDir) throw new Error('неожиданный id партии');
  expect(fs.existsSync(partyDir)).toBe(false);
  return fs.readdirSync(getPartyTrashDir());
}

/**
 * Каталог `/api/parties/[id]/display`: публичного дисплея стола пока нет,
 * поэтому архив закрыт отсутствием маршрута. Путь собирается здесь, чтобы
 * проверка «каталога нет» была одна на все сценарии.
 */
export function partyDisplayRouteDir(): string {
  return path.join(
    process.cwd(),
    'src',
    'app',
    'api',
    'parties',
    '[id]',
    'display',
  );
}

/**
 * Стол мастера с одним игроком. `prefix` разводит логины: тесты идут в своих
 * временных data-dir, но имена не должны совпадать, если сценарии объединят.
 */
export async function setupParty(prefix: string) {
  const gm = await register(`${prefix}-gm`);
  const player = await register(`${prefix}-player`);
  const party = await createPartyWithPlayer({
    ownerUid: gm.uid,
    playerUid: player.uid,
  });
  return {
    gm,
    player,
    party,
    gmCookie: cookieFor(gm.uid).cookie,
    playerCookie: cookieFor(player.uid).cookie,
  };
}
