import { writeFileAtomic, type AtomicWriteOptions } from './fs-atomic';

/**
 * Атомарная запись текста — тот же контракт, что у `writeJsonAtomic`: временный
 * файл рядом, `fsync`, `rename`, best-effort fsync каталога, снятие кэша и
 * опциональный один `.bak`. Нужен там, где перезаписывается не JSON, а текст
 * целиком (компакция JSONL-лога); append-only хвосты остаются `appendFile`.
 */
export type WriteTextAtomicOptions = AtomicWriteOptions;

export async function writeTextAtomic(
  filePath: string,
  content: string,
  options: WriteTextAtomicOptions = {},
): Promise<void> {
  await writeFileAtomic(filePath, content, options);
}
