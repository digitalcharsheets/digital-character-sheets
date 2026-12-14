import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: SECTION SDK CONFORMANCE (SDK 2.0) ──────────────────────────
 * Редакция не держит собственной машинерии правки: единый режим приходит из
 * `editMode` контекста, черновики секций сами автосохраняются и
 * регистрируются в реестре листа, а кнопок Edit/Save у блоков и
 * `EditSaveBar` в коде нет. `saveAll()` листа досылает черновики через
 * `useSheetSaveRegistry`; агрегат листа — через `useSectionSave`.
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

/** Редактируемые секции листа и компаньона: без модальных диалогов. */
function editableSectionFiles(): string[] {
  return sectionFiles().filter((file) => !file.includes('-dialog.tsx'));
}

function allRuntimeFiles(): string[] {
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

describe('dnd5e: секции на SDK 2.0', () => {
  it('не держат ref-машинерии saveAll', () => {
    for (const file of sectionFiles()) {
      const text = read(file);
      expect(text, file).not.toContain('useImperativeHandle');
      expect(text, file).not.toContain('React.forwardRef');
    }
  });

  it('не содержат удалённых EditSaveBar/useSheetSave/showEditButtons', () => {
    for (const text of allRuntimeFiles()) {
      expect(text).not.toMatch(/\bEditSaveBar\b/);
      expect(text).not.toContain('EditSaveButton');
      // `useSheetSaveRegistry` (2.0) — не удалённый `useSheetSave`.
      expect(text).not.toMatch(/\buseSheetSave\b/);
      expect(text).not.toContain('showEditButtons');
      expect(text).not.toContain('onEditingChange');
      expect(text).not.toContain('setHasUnsavedChanges');
      expect(text).not.toContain('autoRegister');
      expect(text).not.toMatch(/\bis[A-Z]\w*Editing\b/);
      expect(text).not.toMatch(/\bisEditing\b/);
    }
  });

  it('не рисует собственных кнопок edit-button/save-button', () => {
    for (const text of allRuntimeFiles()) {
      expect(text).not.toContain('edit-button');
      expect(text).not.toContain('save-button');
    }
  });

  it('каждая редактируемая секция читает editMode', () => {
    for (const file of editableSectionFiles()) {
      expect(read(file), file).toContain('editMode');
    }
  });

  it('Add-кнопки не спрятаны за локальными флагами и уважают readOnly', () => {
    for (const text of allRuntimeFiles()) {
      expect(text).not.toMatch(/\bis[A-Z]\w*Editing\b/);
    }
    const withAdd = [
      'attunement-section.tsx',
      'inventory-section.tsx',
      'spells-section.tsx',
      'narrative-section.tsx',
      'divine-boons-section.tsx',
      'companions-section.tsx',
      'combat-section.tsx',
      'progression-section.tsx',
      'stats-section.tsx',
    ];
    for (const name of withAdd) {
      const text = read(`sections/${name}`);
      // Add в просмотре включает правку и пишет в черновик.
      expect(text, name).toContain('setEditMode');
      // Гостю Add-кнопки недоступны.
      expect(text, name).toContain('readOnly');
    }
    const sheet = read('sheet.tsx');
    expect(sheet).toContain('setEditMode');
    expect(sheet).toContain('readOnly');
  });

  it('вложенные секции компаньона читают editMode и пишут через общий черновик', () => {
    const sheet = read('sections/companion-sheet.tsx');
    expect(sheet).toContain('editMode');
    expect(sheet).not.toContain('editingCompanionId');
    expect(sheet).not.toContain('onToggleEdit');
    expect(sheet).not.toContain('useSheetSave');
    const list = read('sections/companions-section.tsx');
    expect(list).toContain('useSectionDraft');
    expect(list).not.toContain('editingCompanionId');
    expect(list).toContain('onPersist');
    expect(list).toContain('flush');
  });

  it('черновики секций живут на useSectionDraft, а не на локальных редакторах', () => {
    for (const name of [
      'attunement-section.tsx',
      'character-info-section.tsx',
      'inventory-section.tsx',
      'narrative-section.tsx',
      'spells-section.tsx',
      'divine-boons-section.tsx',
      'combat-section.tsx',
      'companions-section.tsx',
    ]) {
      expect(read(`sections/${name}`), name).toContain('useSectionDraft');
    }
  });

  it('лист отдаёт saveAll через реестр, а не через локальные handleSave*', () => {
    const sheet = read('sheet.tsx');
    expect(sheet).toContain('useSheetSaveRegistry');
    expect(sheet).toContain('saveRegistry.saveAll()');
    expect(sheet).toContain('useSectionDraft');
    // Агрегат пяти областей листа регистрируется через useSectionSave.
    expect(sheet).toContain('useSectionSave');
    expect(sheet).not.toContain('handleSaveAll');
    expect(sheet).not.toContain('isAnyEditing');
    expect(sheet).not.toContain('compact-stats-edit-button');
    expect(sheet).not.toContain('handlePersistExperience');
  });

  it('модальные редакторы и диалоги остаются со своими Save/Cancel', () => {
    // Домашние правила — модальный редактор, а не блок листа: свой Save у
    // него законен, и статический скан его не ловит.
    const houseRules = read('sections/house-rules-dialog.tsx');
    expect(houseRules).toContain('handleSave');
    expect(houseRules).toContain('common.saveChanges');
    // Блочные секции своих Save-обработчиков не заводят.
    for (const file of editableSectionFiles()) {
      expect(read(file), file).not.toMatch(/\bhandleSave(All)?\b/);
    }
    // Диалог добавления даров подтверждает своё действие, но пишет в черновик.
    const boonsDialog = read('sections/divine-boons-dialog.tsx');
    expect(boonsDialog).toContain('onAddBoon');
    const boons = read('sections/divine-boons-section.tsx');
    expect(boons).toContain('handleAddBoon');
    expect(boons).toContain('setDivineBoons');
    expect(boons).not.toContain('handleSave');
  });
});
