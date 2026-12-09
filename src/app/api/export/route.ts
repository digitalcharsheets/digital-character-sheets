import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import { toPortableCharacter } from '@/lib/character-portable';
import { getPartyForMember, requireGm } from '@/lib/parties/access';
import { listJournal, listNotes, listShared } from '@/lib/parties/docs';
import { gmRequired } from '@/lib/parties/http';
import { isPartyId } from '@/lib/parties/ids';
import {
  toPortableTable,
  type PortableTableSource,
} from '@/lib/portable-table';
import { getCharactersFromServer } from '@/lib/server-storage';
import { getSessionUid } from '@/lib/session';

/**
 * ─── LANDMARK: PORTABLE EXPORT ──────────────────────────────────────────────
 * «Backup All» и одиночная выгрузка отдают лист или стол в переносимом виде:
 * без провенанса миграции (`migratedFrom/At/FromUid`), старых Firestore-полей
 * и `userId` (владелец при импорте назначается заново). На диске эти поля
 * остаются — чистим только на выходе.
 *
 * `?tableId=` — только владелец-мастер: участник видит стол, но это чужая
 * кампания, а не его личные данные. Ответ на чужой/несуществующий стол —
 * `404`, на членство без владения — `403 gm_required`: участник и так знает
 * о существовании стола, не-участник не должен.
 *
 * Конверт 4.0 здесь не собирается: маршрут отдаёт `PortableTable`, как
 * `?characterId` отдаёт лист, а обёртку `kind: table` добавляет клиент
 * (`buildTableExport`) — форма ответа одинакова для обоих видов.
 */
export async function GET(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) {
    return unauthorized();
  }

  const { searchParams } = new URL(request.url);

  const tableId = searchParams.get('tableId');
  if (tableId !== null) {
    if (!isPartyId(tableId)) {
      return jsonError(400, 'Invalid party id.', 'invalid_id');
    }
    const membership = await getPartyForMember(tableId, uid);
    if (!membership) {
      return jsonError(404, 'Party not found.', 'not_found');
    }
    if (!requireGm(membership.party, uid)) {
      return gmRequired();
    }
    const { party, member } = membership;
    // Заметки мастера читаются по uid (роль проверяется внутри сервиса),
    // общие документы и журнал — по членству: владелец-мастер видит всё,
    // включая gmNotes.
    const [notes, shared, journal] = await Promise.all([
      listNotes(party, uid),
      listShared(party, member),
      listJournal(party, member),
    ]);
    const source: PortableTableSource = {
      party,
      ownerUid: uid,
      notes,
      shared,
      journal,
    };
    const table = toPortableTable(source);
    return NextResponse.json(table, { headers: NO_STORE });
  }

  const characterId = searchParams.get('characterId');

  const characters = await getCharactersFromServer(uid);

  if (characterId) {
    // Один лист по `characterId`; чужой id неотличим от несуществующего.
    const character = characters.find((c) => c.id === characterId);
    if (!character) {
      return NextResponse.json(
        { error: 'Character not found' },
        { status: 404 },
      );
    }
    return NextResponse.json(
      toPortableCharacter(character as unknown as Record<string, unknown>),
    );
  }

  // Бэкап всех листов без служебных полей.
  return NextResponse.json(
    characters.map((character) =>
      toPortableCharacter(character as unknown as Record<string, unknown>),
    ),
  );
}
