import fs from 'fs/promises';

import { deleteCharacterHistory } from '@/lib/character-history';
import { publishChange } from '@/lib/events';
import { logFailure } from '@/lib/log';
import { enforceCharacterQuota } from '@/lib/quotas';
import { revokeShareForCharacter } from '@/lib/shares';
import {
  afterDataLock,
  getArchiveFile,
  getCharactersDir,
  getTrashDir,
  getTrashFile,
  getTrashMetaFile,
  invalidateCachedFile,
  movePath,
  resolveCharacterFile,
  withDataLock,
  writeJsonAtomic,
} from '@/lib/storage';
import {
  createCharacterTrashMeta,
  isTrashExpired,
  readTrashMeta,
  recordDestruction,
} from '@/lib/trash';
import type { Character } from '@/lib/types';

import type { CharacterSummary, TrashedCharacterSummary } from '../shared';
import { listJsonFileNames, removeSheetBackup } from './internal';
import {
  invalidateCharacterList,
  readCharacterFile,
  readFileSummary,
} from './read';
import { resetWriteSeqGuard } from './write';

/** Внешние ссылки на удалённый лист снимает владелец данных (столы, админка). */
export type CharacterPurgedHook = (
  userId: string,
  characterId: string,
) => Promise<void>;

export interface PurgeOptions {
  /**
   * Вызывается под общим локом после окончательного удаления: корзина не
   * знает про гранты столов, и обратное знание дало бы цикл систем.
   */
  onPurged?: CharacterPurgedHook;
  /** Причина для акта уничтожения; по умолчанию — запрос пользователя. */
  reason?: 'user_request' | 'retention_expired';
  /** Момент уничтожения для акта (тесты и уборка просроченной записи). */
  now?: number;
}

async function readTrashedEntry(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary | null> {
  const file = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  if (!file || !metaFile) return null;

  const summary = await readFileSummary(file, characterId);
  if (!summary) return null;

  let meta = await readTrashMeta(metaFile);
  if (!meta || meta.kind !== 'character') {
    // Метаданные могли не записаться: возраст файла — запасной ориентир.
    try {
      const stat = await fs.stat(file);
      meta = createCharacterTrashMeta(characterId, stat.mtimeMs);
    } catch {
      return null;
    }
  }
  if (isTrashExpired(meta, now)) return null;

  return {
    ...summary,
    deletedAt: meta.deletedAt,
    expiresAt: meta.expiresAt,
  };
}

/**
 * Удалить лист в корзину. `DELETE /api/characters/[id]` использует эту
 * функцию; `deleteCharacterFromServer` остаётся окончательным удалением для
 * очистки корзины и тестов.
 */
async function trashFromSource(
  userId: string,
  characterId: string,
  source: string | null,
  now: number,
): Promise<TrashedCharacterSummary | null> {
  const destination = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  if (!source || !destination || !metaFile) return null;

  return withDataLock(async () => {
    try {
      await fs.stat(source);
    } catch {
      // Повторный DELETE не должен создавать вторую запись: отдаём уже
      // существующую, если срок ещё не истёк.
      return readTrashedEntry(userId, characterId, now);
    }

    await fs.mkdir(getTrashDir(userId), { recursive: true });
    await movePath(source, destination);
    await removeSheetBackup(source);
    const meta = createCharacterTrashMeta(characterId, now);
    try {
      await writeJsonAtomic(metaFile, meta);
    } catch (error) {
      // Файл уже в корзине: метаданные — вспомогательные, восстановление
      // умеет опираться на mtime. Не отдаём 500 из-за них.
      logFailure('character.trash.metadata.failed', error, {
        characterId,
        userId,
      });
    }

    invalidateCharacterList(userId);
    afterDataLock(() =>
      publishChange({ type: 'character', uid: userId, characterId }),
    );
    resetWriteSeqGuard(userId, characterId);
    try {
      await revokeShareForCharacter(userId, characterId, { locked: true });
    } catch (error) {
      logFailure('character.trash.share_revoke.failed', error, {
        characterId,
      });
    }
    return readTrashedEntry(userId, characterId, now);
  });
}

/**
 * Удалить лист в корзину. `DELETE /api/characters/[id]` использует эту
 * функцию; `deleteCharacterFromServer` остаётся окончательным удалением для
 * очистки корзины и тестов.
 */
export async function trashCharacterFromServer(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary | null> {
  return trashFromSource(
    userId,
    characterId,
    resolveCharacterFile(getCharactersDir(userId), characterId),
    now,
  );
}

/** Удалить в корзину лист, который уже лежит в архиве. */
export async function trashArchivedCharacterFromServer(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary | null> {
  return trashFromSource(
    userId,
    characterId,
    getArchiveFile(userId, characterId),
    now,
  );
}

export async function listTrashedCharacters(
  userId: string,
  now: number = Date.now(),
): Promise<TrashedCharacterSummary[]> {
  const dir = getTrashDir(userId);
  const files = await listJsonFileNames(dir);
  const entries = await Promise.all(
    files.map((file) => {
      const characterId = file.slice(0, -'.json'.length);
      return readTrashedEntry(userId, characterId, now);
    }),
  );
  return entries
    .filter((entry): entry is TrashedCharacterSummary => !!entry)
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

/**
 * Полный лист из корзины — только для вычисления подписи карточки в списке
 * архива. Просроченная запись не читается: её срок уже истёк, и показывать
 * её в UI нельзя.
 */
export async function getTrashedCharacterFromServer(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<Character | null> {
  const file = getTrashFile(userId, characterId);
  if (!file) return null;
  const metaFile = getTrashMetaFile(userId, characterId);
  if (!metaFile) return null;
  let meta = await readTrashMeta(metaFile);
  if (!meta || meta.kind !== 'character') {
    try {
      const stat = await fs.stat(file);
      meta = createCharacterTrashMeta(characterId, stat.mtimeMs);
    } catch {
      return null;
    }
  }
  if (isTrashExpired(meta, now)) return null;
  return readCharacterFile(userId, file, characterId);
}

/** Вернуть лист из корзины. Просроченная запись не восстанавливается. */
export async function restoreCharacterFromTrash(
  userId: string,
  characterId: string,
  now: number = Date.now(),
): Promise<CharacterSummary | null> {
  const source = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  const destination = resolveCharacterFile(
    getCharactersDir(userId),
    characterId,
  );
  if (!source || !metaFile || !destination) return null;

  return withDataLock(async () => {
    const entry = await readTrashedEntry(userId, characterId, now);
    if (!entry) {
      // Просрочено или уже удалено: чистим остатки, чтобы не копить мусор.
      await purgeTrashEntryLocked(userId, characterId, {
        reason: 'retention_expired',
        now,
      });
      return null;
    }

    await enforceCharacterQuota(userId, { isNewSheet: true });
    await fs.mkdir(getCharactersDir(userId), { recursive: true });
    await movePath(source, destination);
    await fs.unlink(metaFile).catch(() => undefined);
    invalidateCharacterList(userId);
    afterDataLock(() =>
      publishChange({ type: 'character', uid: userId, characterId }),
    );
    resetWriteSeqGuard(userId, characterId);
    return readFileSummary(destination, characterId);
  });
}

async function purgeTrashEntryLocked(
  userId: string,
  characterId: string,
  options: PurgeOptions = {},
): Promise<boolean> {
  const file = getTrashFile(userId, characterId);
  const metaFile = getTrashMetaFile(userId, characterId);
  if (!file || !metaFile) return false;

  let removed = false;
  try {
    await fs.unlink(file);
    invalidateCachedFile(file);
    removed = true;
  } catch {
    // Файла уже нет — не ошибка очистки.
  }
  await fs.unlink(metaFile).catch(() => undefined);
  if (removed) {
    afterDataLock(() =>
      publishChange({ type: 'character', uid: userId, characterId }),
    );
  }
  await deleteCharacterHistory(userId, characterId);
  await revokeShareForCharacter(userId, characterId, { locked: true }).catch(
    () => undefined,
  );
  if (options.onPurged) {
    try {
      await options.onPurged(userId, characterId);
    } catch (error) {
      logFailure('character.purge.hooks.failed', error, { characterId });
    }
  }
  if (removed) {
    invalidateCharacterList(userId);
    try {
      await recordDestruction({
        kind: 'character',
        uid: userId,
        objectId: characterId,
        reason: options.reason ?? 'user_request',
        now: options.now,
        performedBy: 'system',
      });
    } catch (error) {
      logFailure('character.destruction_act.failed', error, { characterId });
    }
  }
  return removed;
}

export async function purgeTrashEntry(
  userId: string,
  characterId: string,
  options: PurgeOptions = {},
): Promise<boolean> {
  return withDataLock(() =>
    purgeTrashEntryLocked(userId, characterId, options),
  );
}

/** Очистить корзину целиком; возвращает число удалённых листов. */
export async function purgeTrash(
  userId: string,
  options: PurgeOptions = {},
): Promise<number> {
  const dir = getTrashDir(userId);
  const files = await listJsonFileNames(dir);
  if (files.length === 0) return 0;

  return withDataLock(async () => {
    let removed = 0;
    for (const file of files) {
      const characterId = file.slice(0, -'.json'.length);
      if (await purgeTrashEntryLocked(userId, characterId, options))
        removed += 1;
    }
    return removed;
  });
}
