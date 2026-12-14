import { constants as fsConstants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { invalidateCachedFile } from './read-cache';

/**
 * ─── LANDMARK: PATH OPS ─────────────────────────────────────────────────────
 * Общие перемещение и копирование файлов/каталогов внутри data-dir. Раньше
 * EXDEV-фолбэк был скопирован в trash, parties/manage и mail/outbox с разными
 * флагами и без общего сброса кэша; теперь это один примитив.
 *
 * `rename` на одной ФС атомарен. На сетевых/FUSE-ФС он может ответить `EXDEV`:
 * тогда данные копируются и только после успешной копии удаляется источник.
 * Ошибка копирования не должна терять исходник: удаление идёт строго после
 * копии, поэтому при сбое файл/каталог остаётся на месте.
 *
 * Назначение по умолчанию не перезаписывается (`force: false`): конфликт —
 * `EEXIST`. На это завязаны ретраи корзины столов (новый суффикс при
 * `EEXIST`/`ENOTEMPTY`) и безопасность карантина (доказательство не должно
 * быть затёрто). `movePath` пробрасывает `EEXIST`/`ENOTEMPTY` как от
 * `rename`, так и от EXDEV-фолбэка.
 *
 * Кэш чтения сбрасывается для обоих путей в `finally`: даже частичный сбой
 * (файл уже скопирован, но не удалён) не должен оставлять в кэше состояние
 * «до перемещения». Для каталога это ключи самих путей; кэш дочерних файлов
 * по-прежнему снимают вызывающие, знающие конкретный файл.
 */

export interface CopyPathOptions {
  /**
   * Перезаписывать существующий файл/каталог назначения. По умолчанию `false`:
   * назначение обязано не существовать, иначе `EEXIST`.
   */
  force?: boolean;
}

/** Ошибка с кодом errno: вызывающие проверяют `error.code`. */
function withCode(error: unknown, code: string): NodeJS.ErrnoException {
  const wrapped =
    error instanceof Error ? error : new Error(String(error ?? code));
  (wrapped as NodeJS.ErrnoException).code = code;
  return wrapped as NodeJS.ErrnoException;
}

/**
 * Скопировать файл или каталог. Источник остаётся на месте; каталог копируется
 * рекурсивно. `force: true` разрешает перезапись/слияние назначения, по
 * умолчанию существующее назначение — `EEXIST`.
 */
export async function copyPath(
  source: string,
  destination: string,
  options: CopyPathOptions = {},
): Promise<void> {
  const force = options.force === true;
  await fs.mkdir(path.dirname(destination), { recursive: true });
  try {
    const stat = await fs.stat(source);
    if (stat.isDirectory()) {
      try {
        await fs.cp(source, destination, {
          recursive: true,
          force,
          errorOnExist: !force,
        });
      } catch (error) {
        // `fs.cp` сообщает о существующем назначении своим кодом; наружу
        // отдаём привычный EEXIST, чтобы ретраи и проверки не знали о cp.
        if (
          !force &&
          (error as NodeJS.ErrnoException)?.code === 'ERR_FS_CP_EEXIST'
        ) {
          throw withCode(error, 'EEXIST');
        }
        throw error;
      }
    } else {
      await fs.copyFile(
        source,
        destination,
        force ? 0 : fsConstants.COPYFILE_EXCL,
      );
    }
  } finally {
    invalidateCachedFile(source);
    invalidateCachedFile(destination);
  }
}

/**
 * Переместить файл или каталог. На одной ФС — `rename` (ошибки `EEXIST`/
 * `ENOTEMPTY` пробрасываются как есть). При `EXDEV` — копирование и удаление
 * источника только после успешной копии:
 *
 *   • файл копируется с перезаписью назначения — как `rename` на POSIX
 *     (корзина/очереди пишут в уникальные имена, а восстановление листа
 *     исторически заменяет файл);
 *   • каталог — без перезаписи: существующее назначение даёт `EEXIST`, и
 *     ретрай корзины столов (новый суффикс при `EEXIST`/`ENOTEMPTY`) работает
 *     и на EXDEV-ФС, не смешивая два стола в одной тени.
 */
export async function movePath(
  source: string,
  destination: string,
): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  try {
    try {
      await fs.rename(source, destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EXDEV') throw error;
      // Сетевые/экзотические ФС не умеют rename между каталогами: копируем
      // целиком и только потом удаляем источник, чтобы данные не остались
      // «нигде».
      const stat = await fs.stat(source);
      if (stat.isDirectory()) {
        await copyPath(source, destination);
        await fs.rm(source, { recursive: true, force: true });
      } else {
        await copyPath(source, destination, { force: true });
        await fs.unlink(source);
      }
    }
  } finally {
    invalidateCachedFile(source);
    invalidateCachedFile(destination);
  }
}
