import fs from 'fs/promises';
import path from 'path';

import { publishChange } from '@/lib/events';
import { logFailure } from '@/lib/log';
import { enforceCharacterQuota } from '@/lib/quotas';
import { revokeShareForCharacter } from '@/lib/shares';
import {
  afterDataLock,
  getArchiveDir,
  getArchiveFile,
  getCharactersDir,
  movePath,
  resolveCharacterFile,
  withDataLock,
} from '@/lib/storage';
import { Character } from '@/lib/types';

import type { ArchivedCharacterSummary, CharacterSummary } from '../shared';
import { listJsonFileNames, removeSheetBackup } from './internal';
import {
  invalidateCharacterList,
  readCharacterFile,
  readFileSummary,
} from './read';
import { trashArchivedCharacterFromServer } from './trash';
import { resetWriteSeqGuard } from './write';

// ─── LANDMARK: ARCHIVE AND TRASH ────────────────────────────────────────────
// Архив и корзина — перемещение файла между каталогами, а не флаг в JSON.
// Активный список читает только characters/, поэтому архивные и удалённые
// листы не нужно фильтровать на каждом чтении. Всё, что меняет два каталога,
// идёт под withDataLock — так PUT не допишет файл уже после перемещения.

/**
 * Архивировать лист: `characters/<id>.json` → `archive/<id>.json`.
 * Повторный вызов идемпотентен: если файл уже в архиве, вернётся его сводка.
 */
export async function archiveCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<ArchivedCharacterSummary | null> {
  const source = resolveCharacterFile(getCharactersDir(userId), characterId);
  const destination = getArchiveFile(userId, characterId);
  if (!source || !destination) return null;

  return withDataLock(async () => {
    try {
      await fs.stat(source);
    } catch {
      // Источника нет: либо листа не существует, либо он уже в архиве.
      const existing = await readFileSummary(destination, characterId);
      if (!existing) return null;
      let archivedAt: string;
      try {
        archivedAt = (await fs.stat(destination)).mtime.toISOString();
      } catch {
        return null;
      }
      invalidateCharacterList(userId);
      return { ...existing, archivedAt };
    }

    await fs.mkdir(getArchiveDir(userId), { recursive: true });
    await movePath(source, destination);
    await removeSheetBackup(source);
    const archivedAt = new Date().toISOString();
    const summary = await readFileSummary(destination, characterId);
    invalidateCharacterList(userId);
    afterDataLock(() =>
      publishChange({ type: 'character', uid: userId, characterId }),
    );
    resetWriteSeqGuard(userId, characterId);
    try {
      await revokeShareForCharacter(userId, characterId, { locked: true });
    } catch (error) {
      logFailure('character.archive.share_revoke.failed', error, {
        characterId,
      });
    }
    return summary ? { ...summary, archivedAt } : null;
  });
}

/** Вернуть лист из архива; квота листов проверяется как при создании. */
export async function unarchiveCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<CharacterSummary | null> {
  const source = getArchiveFile(userId, characterId);
  const destination = resolveCharacterFile(
    getCharactersDir(userId),
    characterId,
  );
  if (!source || !destination) return null;

  return withDataLock(async () => {
    try {
      await fs.stat(source);
    } catch {
      return null;
    }

    // Квота — не 500: роут превратит это в 409.
    await enforceCharacterQuota(userId, { isNewSheet: true });

    await fs.mkdir(getCharactersDir(userId), { recursive: true });
    await movePath(source, destination);
    invalidateCharacterList(userId);
    afterDataLock(() =>
      publishChange({ type: 'character', uid: userId, characterId }),
    );
    resetWriteSeqGuard(userId, characterId);
    return readFileSummary(destination, characterId);
  });
}

/** Полный архивный лист (для выгрузки права на доступ и бэкапа). */
export async function getArchivedCharacterFromServer(
  userId: string,
  characterId: string,
): Promise<Character | null> {
  const filePath = getArchiveFile(userId, characterId);
  if (!filePath) return null;
  return readCharacterFile(userId, filePath, characterId);
}

export async function listArchivedCharacters(
  userId: string,
): Promise<ArchivedCharacterSummary[]> {
  const dir = getArchiveDir(userId);
  const files = await listJsonFileNames(dir);
  const entries = await Promise.all(
    files.map(async (file) => {
      const characterId = file.slice(0, -'.json'.length);
      const filePath = path.join(dir, file);
      const summary = await readFileSummary(filePath, characterId);
      if (!summary) return null;
      try {
        const stat = await fs.stat(filePath);
        return { ...summary, archivedAt: stat.mtime.toISOString() };
      } catch {
        return null;
      }
    }),
  );
  return entries
    .filter((entry): entry is ArchivedCharacterSummary => !!entry)
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

/** Очистить архив навсегда: файлы, история и (на всякий случай) ссылки. */
export async function trashAllArchived(
  userId: string,
  now: number = Date.now(),
): Promise<number> {
  const archived = await listArchivedCharacters(userId);
  let moved = 0;
  for (const entry of archived) {
    const trashed = await trashArchivedCharacterFromServer(
      userId,
      entry.id,
      now,
    );
    if (trashed) moved += 1;
  }
  return moved;
}
