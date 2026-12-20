import { NextResponse } from 'next/server';

import { NO_STORE, unauthorized } from '@/lib/api/respond';
import {
  getArchivedCharacterFromServer,
  getTrashedCharacterFromServer,
  listArchivedCharacters,
  listTrashedCharacters,
  trashAllArchived,
} from '@/lib/characters';
import { buildCharacterCardSummaries } from '@/lib/characters/card-summary-server';
import { resolveRequestLanguage } from '@/lib/language';
import { logFailure } from '@/lib/log';
import { getSessionUid } from '@/lib/session';
import { cleanupExpiredTrash, TRASH_RETENTION_DAYS } from '@/lib/trash';

/**
 * ─── LANDMARK: ARCHIVE LIST (/api/characters/archive) ───────────────────────
 * GET отдаёт архив и корзину одним ответом. Полные листы наружу не уходят:
 * странице нужны сводки и локализованная подпись карточки из плагинного слота
 * `CardSummary`, поэтому лист читается только на время расчёта подписи и
 * языком из cookie/`Accept-Language` запроса. cleanupExpiredTrash вызывается
 * лениво (не чаще раза в час), чтобы давно работающий процесс тоже убирал
 * просроченное без перезапуска.
 *
 * DELETE переносит весь архив в корзину на 14 дней, а не удаляет файлы
 * безвозвратно: «очистить архив» не должно обходить корзину.
 */
export async function GET(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  try {
    await cleanupExpiredTrash();
  } catch (error) {
    // Очистка не должна ломать просмотр архива: показываем то, что есть.
    logFailure('trash.lazy_cleanup.failed', error);
  }

  const [archive, trash] = await Promise.all([
    listArchivedCharacters(uid),
    listTrashedCharacters(uid),
  ]);

  const language = resolveRequestLanguage(
    request.headers.get('cookie'),
    request.headers.get('accept-language'),
  );
  const [archiveCharacters, trashedCharacters] = await Promise.all([
    Promise.all(
      archive.map((entry) => getArchivedCharacterFromServer(uid, entry.id)),
    ),
    Promise.all(
      trash.map((entry) => getTrashedCharacterFromServer(uid, entry.id)),
    ),
  ]);
  const summaries = await buildCharacterCardSummaries(
    [...archiveCharacters, ...trashedCharacters],
    language,
  );
  const withSummary = <T extends { id: string }>(
    entries: T[],
    offset: number,
  ): (T & { cardSummary: (typeof summaries)[number] })[] =>
    entries.map((entry, index) => ({
      ...entry,
      cardSummary: summaries[offset + index] ?? null,
    }));

  return NextResponse.json(
    {
      success: true,
      archive: withSummary(archive, 0),
      trash: withSummary(trash, archive.length),
      retentionDays: TRASH_RETENTION_DAYS,
    },
    { headers: NO_STORE },
  );
}

export async function DELETE(request: Request) {
  const uid = await getSessionUid(request);
  if (!uid) return unauthorized();

  const removed = await trashAllArchived(uid);
  return NextResponse.json({ success: true, removed }, { headers: NO_STORE });
}
