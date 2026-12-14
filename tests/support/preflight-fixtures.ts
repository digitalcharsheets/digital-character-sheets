/**
 * Фикстуры preflight: минимальные файлы data-dir и снимок дерева.
 *
 * Игровые id здесь не зашиты: тесты берут systemId/версии из манифестов
 * плагинов, а helper'ы работают с произвольными путями. Снимок нужен, чтобы
 * доказать отсутствие побочных записей: preflight не создаёт, не меняет и
 * не карантинит файлы.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Валидные id для сценариев, где maintenance действительно читал бы данные. */
export const TEST_UID = '11111111-1111-4111-8111-111111111111';
export const TEST_PARTY_ID = 'p_0123456789';
export const TEST_SCENE_ID = 'sc_0123456789';

/**
 * Записать файл в data-dir. Строка пишется как есть (для битого JSON),
 * остальное — как отформатированный JSON.
 */
export function writeDataFile(
  dataDir: string,
  relativePath: string,
  content: unknown,
): string {
  const full = path.join(dataDir, ...relativePath.split('/'));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const text =
    typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  fs.writeFileSync(full, text, 'utf8');
  return full;
}

export interface SnapshotOptions {
  /** Пути относительно data-dir, которые не сравниваются (например, лок). */
  ignore?: readonly string[];
}

/**
 * Снимок дерева: относительный путь → содержимое файла; каталоги помечаются
 * `<dir>`, чтобы появление пустого `.quarantine/` тоже было видно.
 */
export function snapshotDataDir(
  dataDir: string,
  options: SnapshotOptions = {},
): Record<string, string> {
  const ignore = new Set(options.ignore ?? []);
  const snapshot: Record<string, string> = {};

  const walk = (dir: string, prefix: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (ignore.has(relative)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        snapshot[`${relative}/`] = '<dir>';
        walk(full, relative);
      } else if (entry.isFile()) {
        snapshot[relative] = fs.readFileSync(full, 'utf8');
      }
    }
  };

  walk(dataDir, '');
  return snapshot;
}
