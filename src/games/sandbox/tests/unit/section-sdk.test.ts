import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: SECTION SDK CONFORMANCE ────────────────────────────────────
 * Редакция не держит собственной saveAll-машинерии: секции не экспортируют
 * `useImperativeHandle`/ref-контракт, а лист собирает сохранение через реестр
 * `useSheetSaveRegistry`. Кнопка «править/сохранить» — общий host-компонент
 * `EditSaveBar` (напрямую или через helper/kit редакции).
 */

const base = path.resolve(__dirname, '../..');

function read(relative: string): string {
  return fs.readFileSync(path.join(base, relative), 'utf8');
}

function sectionFiles(): string[] {
  const dir = path.join(base, 'sections');
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => `sections/${name}`);
}

describe('sandbox: секции на общем SDK', () => {
  it('не держат ref-машинерии saveAll', () => {
    for (const file of sectionFiles()) {
      const text = read(file);
      expect(text, file).not.toContain('useImperativeHandle');
      expect(text, file).not.toContain('React.forwardRef');
    }
  });

  it('кнопка править/сохранить берётся у хоста', () => {
    const all = [
      ...sectionFiles().map(read),
      read('sheet.tsx'),
      ...(fs.existsSync(path.join(base, 'kit'))
        ? fs
            .readdirSync(path.join(base, 'kit'))
            .filter((name) => name.endsWith('.tsx'))
            .map((name) => read(`kit/${name}`))
        : []),
      ...(fs.existsSync(path.join(base, 'sections', 'dh-ui-helpers.tsx'))
        ? [read('sections/dh-ui-helpers.tsx')]
        : []),
    ].join('\n');
    expect(all).not.toMatch(/function EditSaveButton|const EditSaveButton/);
    expect(all).toContain('EditSaveBar');
  });

  it('лист отдаёт saveAll через реестр', () => {
    const sheet = read('sheet.tsx');
    expect(sheet).toContain('useSheetSaveRegistry');
    expect(sheet).toContain('saveRegistry.saveAll()');
  });
});
