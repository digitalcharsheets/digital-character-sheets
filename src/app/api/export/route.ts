import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import {
  getArchivedCharacterFromServer,
  getCharacterFromServer,
  getCharactersFromServer,
  listArchivedCharacters,
  toPortableCharacter,
} from '@/lib/characters';
import { stripLegacyExportFields } from '@/lib/export-legacy';
import { gmRequired } from '@/lib/parties';
import { getSessionUid } from '@/lib/session';
import {
  getPortableTableForOwner,
  listOwnerPortableTables,
} from '@/lib/transfer';

/**
 * ─── LANDMARK: PORTABLE EXPORT ──────────────────────────────────────────────
 * «Backup All» и одиночная выгрузка отдают лист или стол в переносимом виде:
 * без служебных полей (`rev`, `userId`, `__page`/`__seq`) и полей данных
 * прежних версий (`gameSystem`, `advancedPath`/`alternatePath`,
 * `migratedFrom*`, `originalFirebaseId`, `Document ID`, `_key`, `email`).
 * На диске эти поля остаются — чистим только на выходе.
 *
 * `?tableId=` — только владелец-мастер: участник видит стол, но это чужая
 * кампания, а не его личные данные. Ответ на чужой/несуществующий стол —
 * `404`, на членство без владения — `403 gm_required`: участник и так знает
 * о существовании стола, не-участник не должен.
 *
 * Конверт 5.0 здесь не собирается: маршрут отдаёт `PortableTable`, как
 * `?characterId` отдаёт лист, а обёртку `kind: table` добавляет клиент
 * (`buildTableExport`) — форма ответа одинакова для обоих видов.
 *
 * `?tables=1` — массив всех owner-столов для «Backup All»: `?tableId=`
 * тянет документы одного стола, а полный бэкап собирается на клиенте из
 * листов и этого массива. Список тоже owner-only; у игрока он пустой, а не
 * `403`: чужих столов там нет по определению.
 */
function portableExportCharacter(
  character: Record<string, unknown>,
): Record<string, unknown> {
  return stripLegacyExportFields(toPortableCharacter(character));
}
export async function GET(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) {
    return unauthorized();
  }

  const { searchParams } = new URL(request.url);

  if (searchParams.get('tables') === '1') {
    const tables = await listOwnerPortableTables(uid);
    return NextResponse.json(tables, { headers: NO_STORE });
  }

  const tableId = searchParams.get('tableId');
  if (tableId !== null) {
    const result = await getPortableTableForOwner(tableId, uid);
    if (!result.ok) {
      if (result.reason === 'invalid') {
        return jsonError(400, 'Invalid party id.', 'invalid_id');
      }
      if (result.reason === 'forbidden') return gmRequired();
      return jsonError(404, 'Party not found.', 'not_found');
    }
    return NextResponse.json(result.table, { headers: NO_STORE });
  }

  // Архивные листы — отдельный запрос: их немного и они нужны только
  // «Backup All»/праву на доступ, а не обычному списку листов.
  if (searchParams.get('archived') === '1') {
    const summaries = await listArchivedCharacters(uid);
    const archived = await Promise.all(
      summaries.map((summary) =>
        getArchivedCharacterFromServer(uid, summary.id),
      ),
    );
    return NextResponse.json(
      archived
        .filter((character): character is NonNullable<typeof character> =>
          Boolean(character),
        )
        .map((character) =>
          portableExportCharacter(
            character as unknown as Record<string, unknown>,
          ),
        ),
      { headers: NO_STORE },
    );
  }

  const characterId = searchParams.get('characterId');

  if (characterId) {
    // Один лист по `characterId`; чужой id неотличим от несуществующего.
    // Читаем только его, а не весь список (этап 6).
    const character = await getCharacterFromServer(uid, characterId);
    if (!character) {
      return NextResponse.json(
        { error: 'Character not found' },
        { status: 404 },
      );
    }
    return NextResponse.json(
      portableExportCharacter(character as unknown as Record<string, unknown>),
    );
  }

  // Бэкап всех листов без служебных полей.
  const characters = await getCharactersFromServer(uid);
  return NextResponse.json(
    characters.map((character) =>
      portableExportCharacter(character as unknown as Record<string, unknown>),
    ),
  );
}
