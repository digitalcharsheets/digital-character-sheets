import fs from 'fs/promises';
import path from 'path';

import { invalidateCachedFile } from './read-cache';

/**
 * ─── LANDMARK: ATOMIC WRITE ─────────────────────────────────────────────────
 * Раньше лист писался прямо в файл (`writeFileSync`). Если процесс падал/
 * ронялся посреди записи (OOM, Ctrl+C, кончилось место, Windows EBUSY), в
 * `<id>.json` оставался ОБРЕЗАННЫЙ JSON: `getCharactersFromServer` такой файл
 * молча пропускает — персонаж «исчезал» из списка.
 *
 * Теперь пишем во временный файл рядом и подменяем им основной через
 * `rename` — на одной ФС это атомарная операция. Читатель видит либо старую
 * версию целиком, либо новую целиком, но никогда — половину.
 *
 * `rename` сам по себе ещё не гарантирует, что запись переживёт отключение
 * питания: обновлённому каталогу нужен `fsync`. Он делается best effort —
 * на части ФС (Windows, FUSE) каталог не открывается или не синхронизируется,
 * и падать из-за этого нельзя: файл уже подменён.
 *
 * Живёт в ядре, чтобы тем же способом писать `user.json` и листы
 * и индекс логинов: и то, и другое нельзя оставлять обрезанным.
 */

export interface AtomicWriteOptions {
  /**
   * Сохранить предыдущую версию файла в `<file>.bak` перед подменой.
   * Копия — одна: каждая следующая запись заменяет её (см.
   * docs/data-storage.md). Новый файл бэкапа не получает.
   */
  backup?: boolean;
  /** Права создаваемого файла (секреты — 0600). По умолчанию — как у umask. */
  mode?: number;
}

export type WriteJsonAtomicOptions = AtomicWriteOptions;

/**
 * `rename` обновляет запись каталога, но не гарантирует её на диске. `fsync`
 * каталога best effort: на Windows/FUSE открытие каталога или синхронизация
 * может не поддерживаться — запись уже состоялась, откатывать её нельзя.
 */
async function syncDirectory(dirPath: string): Promise<void> {
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    handle = await fs.open(dirPath, 'r');
    await handle.sync();
  } catch {
    /* ФС не умеет fsync каталога — атомарной подмены это не отменяет. */
  } finally {
    if (handle !== null) {
      try {
        await handle.close();
      } catch {
        /* уже закрыт */
      }
    }
  }
}

/**
 * Копия предыдущей версии рядом с файлом. Ошибка копирования не отменяет
 * запись: исходный файл на диске цел до `rename`, а без `.bak` сохранение
 * всё равно безопасно. Причины пишем в лог, чтобы оператор их видел.
 */
async function backupPreviousVersion(filePath: string): Promise<void> {
  try {
    await fs.copyFile(filePath, `${filePath}.bak`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
    console.warn(`Failed to back up ${filePath}.bak:`, error);
  }
}

/**
 * Внутренний атомарный писатель для строки: JSON и текст идут одним путём,
 * поэтому у них одинаковые гарантии (temp рядом, fsync, rename, каталог,
 * `.bak`, сброс кэша). Наружу через `@/lib/storage` он не отдаётся: системы
 * вызывают `writeJsonAtomic` или `writeTextAtomic`.
 */
export async function writeFileAtomic(
  filePath: string,
  content: string,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const tmpPath = `${filePath}.${process.pid.toString(36)}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const dirPath = path.dirname(filePath);
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  try {
    handle = await fs.open(tmpPath, 'w', options.mode ?? 0o666);
    await handle.writeFile(content, 'utf8');
    // fsync, чтобы запись пережила внезапное выключение питания/контейнера.
    try {
      await handle.sync();
    } catch {
      /* на некоторых ФС fsync не поддерживается */
    }
    await handle.close();
    handle = null;
    // Бэкап — строго до подмены: `.bak` должен содержать версию, которую
    // читатель увидел бы, если бы процесс упал между копией и `rename`.
    if (options.backup) await backupPreviousVersion(filePath);
    await fs.rename(tmpPath, filePath);
    invalidateCachedFile(filePath);
    await syncDirectory(dirPath);
  } catch (error) {
    if (handle !== null) {
      try {
        await handle.close();
      } catch {
        /* уже закрыт */
      }
    }
    try {
      await fs.unlink(tmpPath);
    } catch {
      /* best effort */
    }
    // EXDEV: временный файл лежит рядом с целевым, поэтому «честный» rename
    // внутри одного каталога EXDEV не даёт. Ветку могут вызвать только
    // экзотические FUSE/сетевые ФС, которые всё же отвечают EXDEV и здесь:
    // тогда деградируем до прямой записи — атомарность теряется, но данные
    // остаются целыми (лучше, чем 500 и потерянная правка).
    // Покрыто тестами tests/unit/exdev-storage.test.ts.
    if ((error as NodeJS.ErrnoException)?.code === 'EXDEV') {
      if (options.backup) await backupPreviousVersion(filePath);
      await fs.writeFile(filePath, content, {
        encoding: 'utf8',
        mode: options.mode ?? 0o666,
      });
      invalidateCachedFile(filePath);
      await syncDirectory(dirPath);
      try {
        await fs.unlink(tmpPath);
      } catch {
        /* best effort */
      }
      return;
    }
    throw error;
  }
}

export async function writeJsonAtomic(
  filePath: string,
  data: unknown,
  options: WriteJsonAtomicOptions = {},
): Promise<void> {
  await writeFileAtomic(filePath, JSON.stringify(data), options);
}
