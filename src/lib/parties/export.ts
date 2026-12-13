import { isPartyId } from '@/lib/entity-ids';
import {
  toPortableTable,
  type PortableTable,
  type PortableTableSource,
} from '@/lib/portable-table';

import { getPartyForMember, requireGm } from './access';
import { listJournal, listNotes, listShared } from './docs';
import type { PartyMemberRecord, PartyRecordV1 } from './record';
import { getPartyScene, listPartyScenes } from './scenes';
import { listPartyRecords } from './store';

/**
 * ─── LANDMARK: PARTY EXPORT ────────────────────────────────────────────────
 * Серверная сборка owner-столов для экспорта. Один владелец-мастер — одна
 * таблица в файле; member-столы не выгружаются, потому что это чужая
 * кампания, а не личные данные спрашивающего.
 *
 * Модуль серверный (читает `data/`), поэтому клиент получает готовый
 * `PortableTable` через `/api/export`; общая чистая логика (allowlist полей,
 * запрет секретов) живёт в `portable-table.ts`.
 */

/** Результат поиска одного стола: различаем «нет доступа» и «нет стола». */
export type PortableTableLookup =
  | { ok: true; table: PortableTable }
  | { ok: false; reason: 'invalid' | 'not_found' | 'forbidden' };

async function collectTable(
  party: PartyRecordV1,
  ownerUid: string,
  member: PartyMemberRecord,
): Promise<PortableTable> {
  const [notes, shared, journal, sceneList] = await Promise.all([
    listNotes(party, ownerUid),
    listShared(party, member),
    listJournal(party, member),
    listPartyScenes(party, ownerUid),
  ]);
  // Сцены выгружаются целиком (мастер видит и скрытые токены), в порядке
  // стола: индекс активной сцены остаётся валидным при переносе.
  const scenes = await Promise.all(
    sceneList.scenes.map((summary) =>
      getPartyScene(party, ownerUid, summary.id),
    ),
  );
  const source: PortableTableSource = {
    party,
    ownerUid,
    notes,
    shared,
    journal,
    scenes,
  };
  return toPortableTable(source);
}

/**
 * Один стол для владельца. `forbidden` — участник без владения (он и так
 * знает о столе), `not_found` — нет членства или битый id (чужой стол не
 * подтверждаем).
 */
export async function getPortableTableForOwner(
  partyId: string,
  ownerUid: string,
): Promise<PortableTableLookup> {
  if (!isPartyId(partyId)) return { ok: false, reason: 'invalid' };
  const membership = await getPartyForMember(partyId, ownerUid);
  if (!membership) return { ok: false, reason: 'not_found' };
  if (!requireGm(membership.party, ownerUid)) {
    return { ok: false, reason: 'forbidden' };
  }
  return {
    ok: true,
    table: await collectTable(membership.party, ownerUid, membership.member),
  };
}

/**
 * Все столы, где спрашивающий — владелец-мастер. Порядок — как у списка
 * столов (свежие сверху): бэкап не должен зависеть от порядка каталога.
 */
export async function listOwnerPortableTables(
  ownerUid: string,
): Promise<PortableTable[]> {
  const parties = await listPartyRecords();
  const owned = parties.filter(
    (party) => party.ownerUid === ownerUid && requireGm(party, ownerUid),
  );
  return Promise.all(
    owned.map(async (party) => {
      const member = party.members.find((entry) => entry.uid === ownerUid);
      // requireGm уже проверил членство; страховка для типов, а не ветка логики.
      if (!member) throw new Error('Owner membership disappeared.');
      return collectTable(party, ownerUid, member);
    }),
  );
}
