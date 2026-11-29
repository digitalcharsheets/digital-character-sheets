import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: PATTERNS INDEX GUARD ──────────────────────────────────────
 * `PATTERNS.md` — вход в макет: по нему автор новой игры решает, что
 * копировать. Таблица обязана сходиться с кодом, иначе через две недели она
 * описывает удалённые файлы.
 *
 * Проверяются: файл-пример существует, тест из строки существует, статус
 * «готов» (на приёмке недоделанных строк быть не должно) и каждый файл
 * секции упомянут в индексе.
 */
const ROOT = process.cwd();
const PLUGIN = path.join(ROOT, 'src', 'games', 'sandbox');

function backtick(cell: string): string | undefined {
  return cell.match(/`([^`]+)`/)?.[1];
}

describe('sandbox: индекс паттернов', () => {
  const text = fs.readFileSync(path.join(PLUGIN, 'PATTERNS.md'), 'utf8');
  const rows = text
    .split('\n')
    .filter((line) => /^\| P\d+ \|/.test(line))
    .map((line) => line.split('|').map((cell) => cell.trim()));

  it('каждая строка ссылается на существующий файл и тест', () => {
    expect(rows.length).toBe(12);
    for (const cells of rows) {
      const id = cells[1];
      const file = backtick(cells[3]);
      expect(file, `${id}: нет файла`).toBeTruthy();
      const firstFile = file!.split(',')[0].trim();
      expect(
        fs.existsSync(path.join(PLUGIN, firstFile)),
        `${id}: нет ${firstFile}`,
      ).toBe(true);

      const testCell = cells[5];
      const testFile = backtick(testCell);
      if (testFile?.endsWith('.test.ts')) {
        expect(
          fs.existsSync(path.join(PLUGIN, 'tests', 'unit', testFile)),
          `${id}: нет tests/unit/${testFile}`,
        ).toBe(true);
      } else {
        expect(
          fs.existsSync(path.join(PLUGIN, 'tests', 'visual')),
          `${id}: нет каталога визуальных тестов`,
        ).toBe(true);
      }
    }
  });

  it('все строки готовы, недоделанных «план» нет', () => {
    const planned = rows
      .filter((cells) => cells[6] !== 'готов')
      .map((cells) => `${cells[1]}: ${cells[6]}`);
    expect(planned).toEqual([]);
  });

  it('каждый файл секции упомянут в индексе', () => {
    const sections = fs
      .readdirSync(path.join(PLUGIN, 'sections'))
      .filter((file) => file.endsWith('.tsx'))
      .filter((file) => file !== 'house-rules-dialog.tsx');
    for (const file of sections) {
      expect(text, `${file} не упомянут в PATTERNS.md`).toContain(file);
    }
  });
});
