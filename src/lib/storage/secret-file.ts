import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { writeFileAtomic } from './fs-atomic';
import { invalidateCachedFile } from './read-cache';

/**
 * ─── LANDMARK: SECRET FILE ──────────────────────────────────────────────────
 * Запись одноразовых секретов (`.session-secret`, `.totp-key`,
 * `.initial-admin.txt`). `rename` не умеет «не перезаписывать существующий
 * файл», поэтому у хелпера два явных режима:
 *
 *   • по умолчанию — эксклюзивное создание `wx` + mode 0600 + fsync: если
 *     секрет уже есть, `EEXIST` пробрасывается, и вызывающий читает
 *     существующий (потеря ключа недопустима);
 *   • `overwrite: true` — temp+fsync+rename с mode: повторный bootstrap
 *     админки обновляет файл, а старый пароль не остаётся рядом в `.bak`.
 *
 * `.bak` не делается ни в одном режиме: копия секрета — это утечка. При
 * ошибке после создания файла недописанный секрет удаляется, чтобы следующий
 * запрос создал ключ заново, а не прочитал обрезанный. `fsync` best effort,
 * как в `fs-atomic`: на ФС без поддержки sync запись уже состоялась.
 */
export interface SecretFileOptions {
  /** Права файла. Секреты — только 0600; параметр нужен для тестов/симметрии. */
  mode?: number;
  /** Перезаписать существующий файл (temp+fsync+rename) вместо `wx`. */
  overwrite?: boolean;
}

const DEFAULT_SECRET_MODE = 0o600;

async function writeExclusiveSecret(
  filePath: string,
  content: string,
  mode: number,
): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
  let created = false;
  try {
    handle = await fs.open(filePath, 'wx', mode);
    created = true;
    await handle.writeFile(content, 'utf8');
    try {
      await handle.sync();
    } catch {
      /* ФС не поддерживает fsync файла — запись уже состоялась. */
    }
    await handle.close();
    handle = null;
  } catch (error) {
    if (handle !== null) {
      try {
        await handle.close();
      } catch {
        /* уже закрыт */
      }
    }
    // EEXIST сюда не попадает: open не создал файл, существующий секрет цел.
    // Если же файл успели создать, но запись/закрытие сорвались — убираем
    // недописанный секрет, чтобы он не был прочитан как валидный ключ.
    if (created) {
      try {
        await fs.unlink(filePath);
      } catch {
        /* best effort */
      }
    }
    throw error;
  } finally {
    invalidateCachedFile(filePath);
  }
}

/** Записать секрет: по умолчанию эксклюзивно (`wx`), с `overwrite` — атомарно. */
export async function writeSecretFile(
  filePath: string,
  content: string,
  options: SecretFileOptions = {},
): Promise<void> {
  const mode = options.mode ?? DEFAULT_SECRET_MODE;
  if (options.overwrite) {
    // Родительский каталог создаём сами: writeFileAtomic его не делает.
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    // Без backup: `.bak` рядом с секретом хранил бы старый пароль/ключ.
    await writeFileAtomic(filePath, content, { mode });
    return;
  }
  await writeExclusiveSecret(filePath, content, mode);
}

function writeExclusiveSecretSync(
  filePath: string,
  content: string,
  mode: number,
): void {
  fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
  let fd: number | null = null;
  let created = false;
  try {
    fd = fsSync.openSync(filePath, 'wx', mode);
    created = true;
    fsSync.writeFileSync(fd, content, 'utf8');
    try {
      fsSync.fsyncSync(fd);
    } catch {
      /* ФС не поддерживает fsync файла — запись уже состоялась. */
    }
    fsSync.closeSync(fd);
    fd = null;
  } catch (error) {
    if (fd !== null) {
      try {
        fsSync.closeSync(fd);
      } catch {
        /* уже закрыт */
      }
    }
    if (created) {
      try {
        fsSync.unlinkSync(filePath);
      } catch {
        /* best effort */
      }
    }
    throw error;
  } finally {
    invalidateCachedFile(filePath);
  }
}

/**
 * Синхронный вариант для путей, которые не могут быть async (`getTotpKey`).
 * `overwrite: true` — temp+fsync+rename; EXDEV-фолбэк не делается: временный
 * файл лежит в том же каталоге, а прямой `writeFileSync` вернул бы
 * неатомарную подмену секрета — ошибка пробрасывается.
 */
export function writeSecretFileSync(
  filePath: string,
  content: string,
  options: SecretFileOptions = {},
): void {
  const mode = options.mode ?? DEFAULT_SECRET_MODE;
  if (!options.overwrite) {
    writeExclusiveSecretSync(filePath, content, mode);
    return;
  }
  fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid.toString(36)}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  let fd: number | null = null;
  try {
    fd = fsSync.openSync(tmpPath, 'w', mode);
    fsSync.writeFileSync(fd, content, 'utf8');
    try {
      fsSync.fsyncSync(fd);
    } catch {
      /* ФС не поддерживает fsync файла — запись уже состоялась. */
    }
    fsSync.closeSync(fd);
    fd = null;
    fsSync.renameSync(tmpPath, filePath);
  } catch (error) {
    if (fd !== null) {
      try {
        fsSync.closeSync(fd);
      } catch {
        /* уже закрыт */
      }
    }
    try {
      fsSync.unlinkSync(tmpPath);
    } catch {
      /* best effort */
    }
    throw error;
  } finally {
    invalidateCachedFile(filePath);
  }
}
