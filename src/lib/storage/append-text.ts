import fs from 'node:fs/promises';
import path from 'node:path';

import { invalidateCachedFile } from './read-cache';

/**
 * ─── LANDMARK: APPEND TEXT ──────────────────────────────────────────────────
 * Единственная точка `appendFile` в рантайме. Append-only журналы (история
 * листа, согласия, события почты, отчёт карантина) дописываются строкой, а не
 * переписываются целиком: temp+rename здесь не нужен и превратил бы журнал в
 * копию последней строки.
 *
 * Гарантии:
 *   • родительский каталог создаётся заранее — вызывающим не нужно помнить
 *     про `mkdir`;
 *   • нет `.tmp`, `rename` и `.bak`: append остаётся append;
 *   • нет `withDataLock`: компакция журнала сама берёт глобальный лок, и
 *     append под тем же локом дал бы дедлок;
 *   • ошибка пробрасывается — best-effort решает вызывающий;
 *   • кэш чтения сбрасывается даже при ошибке: часть строки могла попасть на
 *     диск, и разобранное состояние до append больше не актуально.
 *
 * `mode` действует только при создании файла (как у `appendFile`); у
 * существующего журнала права не меняются.
 */
export interface AppendTextOptions {
  /** Права создаваемого файла (для журналов с ПДн — 0600). */
  mode?: number;
}

export async function appendText(
  filePath: string,
  text: string,
  options: AppendTextOptions = {},
): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  try {
    await fs.appendFile(filePath, text, {
      encoding: 'utf8',
      ...(options.mode !== undefined ? { mode: options.mode } : {}),
    });
  } finally {
    invalidateCachedFile(filePath);
  }
}
