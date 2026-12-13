import { NextResponse } from 'next/server';

import { jsonError, NO_STORE, unauthorized } from '@/lib/api/respond';
import {
  deleteCharacterHistory,
  listArchivedCharacters,
  listTrashedCharacters,
  trashAllArchived,
} from '@/lib/characters';
import { getSessionUid } from '@/lib/session';
import { cleanupExpiredTrash, TRASH_RETENTION_DAYS } from '@/lib/trash';

/**
 * ─── LANDMARK: ARCHIVE LIST (/api/characters/archive) ───────────────────────
 * GET отдаёт архив и корзину одним ответом: странице `/archive` нужны обе
 * вкладки, а полные листы ей не нужны — только сводки. cleanupExpiredTrash
 * вызывается лениво (не чаще раза в час), чтобы давно работающий процесс
 * тоже убирал просроченное без перезапуска.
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
    console.error('Lazy trash cleanup failed:', error);
  }

  const [archive, trash] = await Promise.all([
    listArchivedCharacters(uid),
    listTrashedCharacters(uid),
  ]);

  return NextResponse.json(
    {
      success: true,
      archive,
      trash,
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
