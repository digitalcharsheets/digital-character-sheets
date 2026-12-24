import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: SECTION SDK CONFORMANCE ────────────────────────────────────
 * Редакция не держит собственной saveAll-машинерии: секции не экспортируют
 * `useImperativeHandle`/ref-контракт, а лист собирает сохранение через реестр
 * `useSheetSaveRegistry`. Режимом правки управляет общий `editMode` листа:
 * по-блочных кнопок править/сохранить и локальных флагов `is*Editing` нет.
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

function kitFiles(): string[] {
  const dir = path.join(base, 'kit');
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => `kit/${name}`);
}

/** Редактируемые секции DH1: у каждой свой черновик и чтение `editMode`. */
const EDITABLE_SECTIONS = [
  'sections/characteristics-section.tsx',
  'sections/custom-resource-counter.tsx',
  'sections/equipment-inventory-section.tsx',
  'sections/info-progression-section.tsx',
  'sections/skills-talents-section.tsx',
];

/** Удалённые в SDK 2.0 имена и локальные флаги правки. */
const REMOVED_EDIT_API = [
  'EditSaveBar',
  'EditSaveButton',
  'useSheetSave',
  'showEditButtons',
  'onEditingChange',
  'setHasUnsavedChanges',
  'isAnyEditing',
];

function editScannedFiles(): string[] {
  return [
    ...sectionFiles().map((file) => read(file)),
    read('sheet.tsx'),
    ...kitFiles().map((file) => read(file)),
  ];
}

describe('dh1: секции на общем SDK', () => {
  it('не держат ref-машинерии saveAll', () => {
    for (const file of sectionFiles()) {
      const text = read(file);
      expect(text, file).not.toContain('useImperativeHandle');
      expect(text, file).not.toContain('React.forwardRef');
    }
  });

  it('не используют удалённый по-блочный API правки и локальные флаги', () => {
    for (const text of editScannedFiles()) {
      for (const token of REMOVED_EDIT_API) {
        // Границы слова: `useSheetSave` не должен ловить `useSheetSaveRegistry`.
        expect(text).not.toMatch(new RegExp(`\\b${token}\\b`));
      }
      // Локальные `is*Editing`-флаги (включая `isAnyEditing`).
      expect(text).not.toMatch(/\bis[A-Z]\w*Editing\b/);
    }
  });

  it('не рисуют собственных кнопок edit/save у блоков', () => {
    for (const file of [...sectionFiles(), 'sheet.tsx', ...kitFiles()]) {
      const text = read(file);
      expect(text, file).not.toMatch(/data-testid="(?:edit|save)-button"/);
      expect(text, file).not.toContain('data-testid="conditions-edit"');
      expect(text, file).not.toContain('data-testid="conditions-save"');
    }
  });

  it('редактируемые секции читают editMode и держат черновик в SDK', () => {
    for (const file of EDITABLE_SECTIONS) {
      const text = read(file);
      expect(text, file).toContain('useSectionDraft');
      expect(text, file).toContain('editMode');
      // Гостю секция не показывает действий, меняющих данные.
      expect(text, file).toContain('readOnly');
    }
  });

  it('Add видны в просмотре: кнопки не заперты в editMode и скрыты только readOnly', () => {
    const equipment = read('sections/equipment-inventory-section.tsx');
    expect(equipment).toMatch(
      /!readOnly\s*&&\s*\(\s*<AddButton\s+editing=\{editMode\}\s+data-testid="add-melee-weapon"/,
    );
    expect(equipment).toMatch(
      /!readOnly\s*&&\s*\(\s*<AddButton\s+editing=\{editMode\}\s+data-testid="add-ranged-weapon"/,
    );
    expect(equipment).toContain('addEmptyInventoryItem');

    const skills = read('sections/skills-talents-section.tsx');
    expect(skills).toContain('addEmptySkill');
    expect(skills).toContain('addEmptyTalent');

    const resources = read('sections/custom-resource-counter.tsx');
    expect(resources).toContain('addEmptyResource');

    // Критические состояния: Add в просмотре включает правку и пишет в черновик.
    const sheet = read('sheet.tsx');
    expect(sheet).toContain('addCriticalCondition');
    expect(
      sheet.match(
        /!readOnly\s*&&\s*\(\s*<div[^>]*>\s*<AddButton\s+editing=\{editMode\}[\s\S]*?onClick=\{addCriticalCondition\}/g,
      ),
      'Add критических состояний скрыт в readOnly',
    ).toHaveLength(2);
  });

  it('счётчики собраны общим Stepper ядра, а не локальными кнопками', () => {
    const sheet = read('sheet.tsx');
    const resources = read('sections/custom-resource-counter.tsx');
    for (const [file, text] of [
      ['sheet.tsx', sheet],
      ['sections/custom-resource-counter.tsx', resources],
    ] as const) {
      expect(text, file).toContain("from '@/components/ui/stepper'");
      expect(text, file).not.toContain('PointsStepper');
    }
    // Микрокнопка остаётся заметкам и корзине, но не счётчикам «−/+».
    expect(sheet).not.toContain('<MicroButton');
    for (const testId of [
      'wounds-points',
      'fate-points',
      'fatigue-points',
      'insanity-points',
      'corruption-points',
    ]) {
      expect(sheet, `счётчик ${testId}`).toContain(`testId="${testId}"`);
    }
  });

  it('пустые Add сразу отдают черновик save, не дожидаясь паузы', () => {
    const skills = read('sections/skills-talents-section.tsx');
    expect(skills).toMatch(
      /const addEmptySkill = [\s\S]*?skillsDraft\.flush\(\)/,
    );
    expect(skills).toMatch(
      /const addEmptyTalent = [\s\S]*?talentsDraft\.flush\(\)/,
    );

    const equipment = read('sections/equipment-inventory-section.tsx');
    expect(equipment).toMatch(
      /const addMeleeWeapon = [\s\S]*?draft\.flush\(\)/,
    );
    expect(equipment).toMatch(
      /const addRangedWeapon = [\s\S]*?draft\.flush\(\)/,
    );
    expect(equipment).toMatch(
      /const addEmptyInventoryItem = [\s\S]*?draft\.flush\(\)/,
    );

    const resources = read('sections/custom-resource-counter.tsx');
    expect(resources).toMatch(
      /const addEmptyResource = [\s\S]*?draft\.flush\(\)/,
    );

    const sheet = read('sheet.tsx');
    expect(sheet).toMatch(
      /const addCriticalCondition = [\s\S]*?criticalDraft\.flush\(\)/,
    );
  });

  it('MetricBox остаётся метрикой без кнопок правки', () => {
    const helpers = read('sections/dh-ui-helpers.tsx');
    expect(helpers).toContain('export const MetricBox');
    expect(helpers).not.toContain('EditSave');
    expect(helpers).not.toContain('showEditButtons');
    expect(helpers).not.toContain('onSave');
  });

  it('лист отдаёт saveAll через реестр', () => {
    const sheet = read('sheet.tsx');
    expect(sheet).toContain('useSheetSaveRegistry');
    expect(sheet).toContain('saveRegistry.saveAll()');
    expect(sheet).toContain('useSectionDraft');
    expect(sheet).toContain('editMode');
    // ref остаётся только хост-API `saveAll`, без ручных saveAllPoints.
    expect(sheet).not.toContain('saveAllPoints');
    expect(sheet).not.toContain('handleSaveAll');
  });

  it('модальные редакторы не попадают под правила editMode', () => {
    // Домашние правила DH1 — модальный редактор со своими Close/Cancel:
    // он не секция режима правки и не держит черновиков листа.
    const dialog = read('sections/dh-house-rules-dialog.tsx');
    expect(dialog).not.toContain('useSectionDraft');
    expect(dialog).not.toContain('editMode');
    expect(dialog).not.toContain('useImperativeHandle');
  });
});
