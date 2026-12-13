import fs from 'fs/promises';
import path from 'path';

import { resolveCharacterSystemId } from '@/games/character-system';

import type {
  AdminCharacterStatus,
  AdminCharacterSummary,
} from '../../admin-types';
import { readTrashMeta } from '../../trash';
import { findAccountLocation } from '../internal';

async function readCharacterSummary(
  filePath: string,
  fallbackId: string,
  status: AdminCharacterStatus,
  deletedAt: string | null,
  expiresAt: string | null,
): Promise<AdminCharacterSummary | null> {
  try {
    const stat = await fs.stat(filePath);
    const raw = JSON.parse(await fs.readFile(filePath, 'utf8')) as Record<
      string,
      unknown
    >;
    return {
      id:
        typeof raw.id === 'string' && raw.id
          ? raw.id
          : fallbackId.replace(/\.json$/, ''),
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : '—',
      status,
      systemId: resolveCharacterSystemId(raw as Record<string, string>) ?? null,
      gameSystem:
        typeof raw.gameSystem === 'string' ? raw.gameSystem : 'Unknown',
      sheet: raw,
      updatedAt: stat.mtime.toISOString(),
      deletedAt,
      expiresAt,
    };
  } catch {
    // Битый лист не должен ломать весь список — просто пропускаем.
    return null;
  }
}

/**
 * Листы пользователя для диалога «список чарлистов». `null` — профиля нет.
 * Отдаём только безопасную сводку: без backstory/notes и прочего содержимого.
 * Активные, архивные и удалённые листы помечаются статусом.
 */
export async function listCharactersForAdmin(
  uid: string,
): Promise<AdminCharacterSummary[] | null> {
  const location = await findAccountLocation(uid);
  if (!location) return null;

  const characters: AdminCharacterSummary[] = [];
  const activeDir = path.join(location.dir, 'characters');
  const archiveDir = path.join(location.dir, 'archive');
  const trashDir = path.join(location.dir, 'trash');

  /*
    Удалённый аккаунт целиком лежит в корзине: его листы ещё не потеряны, но
    восстановить их можно только вместе с аккаунтом. Поэтому для такого
    профиля все строки помечаются `trashed` и получают срок корзины аккаунта.
  */
  const accountDeleted = location.deleted;

  try {
    const files = (await fs.readdir(activeDir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    );
    for (const file of files) {
      const summary = await readCharacterSummary(
        path.join(activeDir, file),
        file,
        accountDeleted ? 'trashed' : 'active',
        accountDeleted?.deletedAt ?? null,
        accountDeleted?.expiresAt ?? null,
      );
      if (summary) characters.push(summary);
    }
  } catch {
    // Каталога ещё нет — это нормально.
  }

  try {
    const files = (await fs.readdir(archiveDir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    );
    for (const file of files) {
      const summary = await readCharacterSummary(
        path.join(archiveDir, file),
        file,
        'archived',
        accountDeleted?.deletedAt ?? null,
        accountDeleted?.expiresAt ?? null,
      );
      if (summary) characters.push(summary);
    }
  } catch {
    // Архива может не быть.
  }

  try {
    const files = (await fs.readdir(trashDir)).filter(
      (file) => file.endsWith('.json') && !file.endsWith('.meta.json'),
    );
    for (const file of files) {
      const id = file.replace(/\.json$/, '');
      const meta = await readTrashMeta(path.join(trashDir, `${id}.meta.json`));
      const summary = await readCharacterSummary(
        path.join(trashDir, file),
        file,
        'trashed',
        meta?.deletedAt ?? accountDeleted?.deletedAt ?? null,
        meta?.expiresAt ?? accountDeleted?.expiresAt ?? null,
      );
      if (summary) characters.push(summary);
    }
  } catch {
    // Корзины может не быть.
  }

  return characters.sort((a, b) =>
    (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''),
  );
}
