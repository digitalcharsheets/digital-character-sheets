import fs from 'fs/promises';
import path from 'path';

import { getUserDir } from '@/lib/data-dir';

// Каталог пользователя создаётся при первой записи: профиль и листы
// появляются в одном месте.
export async function ensureUserDir(userId: string): Promise<string> {
  const userDir = getUserDir(userId);
  await fs.mkdir(userDir, { recursive: true });
  return userDir;
}

// Подкаталог листов — рядом с user.json, чтобы удаление аккаунта было
// одним `rm -rf` по каталогу. Создаётся только на записи: чтение не должно
// оставлять каталоги для uid, которого нет в данных.
export async function ensureCharactersDir(userId: string): Promise<string> {
  await ensureUserDir(userId);
  const charsDir = path.join(getUserDir(userId), 'characters');
  await fs.mkdir(charsDir, { recursive: true });
  return charsDir;
}

/** Ключ per-sheet лока: один лист — один ресурс. */
export function sheetLockKey(userId: string, characterId: string): string {
  return `sheet:${userId}/${characterId}`;
}

/**
 * Разобрать файл листа через кэш. Подпись `(ino, mtime, size)` меняется при
 * записи через `writeJsonAtomic` (rename даёт новый inode), поэтому кэш не
 * отдаёт старые данные после сохранения.
 */
export async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/**
 * `.bak` относится к живому файлу листа. Когда лист уезжает в архив/корзину
 * или удаляется, копия больше не нужна: иначе она осталась бы сиротой в
 * каталоге листов и продолжала занимать квоту.
 */
export async function removeSheetBackup(filePath: string): Promise<void> {
  try {
    await fs.unlink(`${filePath}.bak`);
  } catch {
    /* копии не было */
  }
}

export async function listJsonFileNames(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .filter((entry) => !entry.name.endsWith('.meta.json'))
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}
