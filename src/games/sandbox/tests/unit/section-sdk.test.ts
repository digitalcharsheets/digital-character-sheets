import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: SECTION SDK CONFORMANCE (SDK 2.0) ──────────────────────────
 * Редакция не держит собственной машинерии правки: единый режим приходит из
 * `editMode` контекста, черновики секций сами автосохраняются и
 * регистрируются в реестре листа, а кнопок Edit/Save у блоков и
 * `EditSaveBar` в коде нет. `saveAll()` листа досылает черновики через
 * `useSheetSaveRegistry`.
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

function allFiles(): string[] {
  return [
    ...sectionFiles().map(read),
    read('sheet.tsx'),
    ...(fs.existsSync(path.join(base, 'kit'))
      ? fs
          .readdirSync(path.join(base, 'kit'))
          .filter((name) => name.endsWith('.tsx') || name.endsWith('.ts'))
          .map((name) => read(`kit/${name}`))
      : []),
  ];
}

describe('sandbox: секции на SDK 2.0', () => {
  it('не держат ref-машинерии saveAll', () => {
    for (const file of sectionFiles()) {
      const text = read(file);
      expect(text, file).not.toContain('useImperativeHandle');
      expect(text, file).not.toContain('React.forwardRef');
    }
  });

  it('не содержат удалённых EditSaveBar/useSheetSave/showEditButtons', () => {
    for (const text of allFiles()) {
      expect(text).not.toMatch(/\bEditSaveBar\b/);
      expect(text).not.toContain('EditSaveButton');
      // `useSheetSaveRegistry` (2.0) — не удалённый `useSheetSave`.
      expect(text).not.toMatch(/\buseSheetSave\b/);
      expect(text).not.toContain('showEditButtons');
      expect(text).not.toContain('onEditingChange');
      expect(text).not.toContain('setHasUnsavedChanges');
      expect(text).not.toMatch(/\bis[A-Z]\w*Editing\b/);
    }
  });

  it('не рисует собственных кнопок edit-button/save-button', () => {
    for (const text of allFiles()) {
      expect(text).not.toContain('edit-button');
      expect(text).not.toContain('save-button');
    }
  });

  it('каждая редактируемая секция читает editMode', () => {
    const editable = [
      'info-section.tsx',
      'derived-section.tsx',
      'collection-section.tsx',
      'conditions-section.tsx',
      'companion-section.tsx',
      'progression-section.tsx',
      'narrative-section.tsx',
    ];
    for (const name of editable) {
      expect(read(`sections/${name}`), name).toContain('editMode');
    }
  });

  it('лист отдаёт saveAll через реестр, а не через локальные handleSave*', () => {
    const sheet = read('sheet.tsx');
    expect(sheet).toContain('useSheetSaveRegistry');
    expect(sheet).toContain('saveRegistry.saveAll()');
    expect(sheet).not.toContain('setHasUnsavedChanges');
    expect(sheet).not.toContain('handleSaveAll');
  });

  it('кит не тянет host-компоненты правки', () => {
    const kit = [read('kit/index.ts'), read('kit/ui-helpers.tsx')].join('\n');
    expect(kit).not.toContain('plugin-host');
    expect(kit).not.toContain('EditSaveBar');
  });
});
