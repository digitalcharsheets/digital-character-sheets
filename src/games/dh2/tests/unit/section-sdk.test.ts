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
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.tsx'))
    .map((name) => `kit/${name}`);
}

/** Редактируемые секции DH2: у каждой свой черновик и чтение `editMode`. */
const EDITABLE_SECTIONS = [
  'sections/characteristics-section.tsx',
  'sections/custom-resource-counter.tsx',
  'sections/equipment-inventory-section.tsx',
  'sections/info-progression-section.tsx',
  'sections/skills-talents-section.tsx',
];

/** Модальный редактор редакции: остаётся вне режима правки листа. */
const MODAL_SECTIONS = ['sections/dh-house-rules-dialog.tsx'];

/** Удалённые в SDK 2.0 имена и локальные флаги правки. */
const REMOVED_EDIT_API = [
  'EditSaveBar',
  'EditSaveButton',
  'useSheetSave',
  'showEditButtons',
  'onEditingChange',
  'setHasUnsavedChanges',
  'isAnyEditing',
  'autoRegister',
];

function editScannedFiles(): string[] {
  return [
    ...sectionFiles().map((file) => read(file)),
    read('sheet.tsx'),
    ...kitFiles().map((file) => read(file)),
  ];
}

describe('dh2: секции на общем SDK', () => {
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
        /!readOnly\s*&&\s*\(\s*<AddButton\s+editing=\{editMode\}[\s\S]*?onClick=\{addCriticalCondition\}/g,
      ),
      'Add критических состояний скрыт в readOnly',
    ).toHaveLength(2);

    // Условия правятся общим списком ядра: Add там виден при !readOnly,
    // а в просмотре клик включает editMode и добавляет строку в черновик.
    const info = read('sections/info-progression-section.tsx');
    expect(info).toContain('<ConditionsList');
    expect(info).toContain('conditions={draft.conditions}');
    expect(info).toContain('editing={editMode}');
  });

  it('счётчики собраны общим Stepper ядра, а не локальными кнопками', () => {
    const sheet = read('sheet.tsx');
    const resources = read('sections/custom-resource-counter.tsx');
    const characteristics = read('sections/characteristics-section.tsx');
    for (const [file, text] of [
      ['sheet.tsx', sheet],
      ['sections/custom-resource-counter.tsx', resources],
      ['sections/characteristics-section.tsx', characteristics],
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
      'influence',
    ]) {
      expect(sheet, `счётчик ${testId}`).toContain(`testId="${testId}"`);
    }
    // Горизонтальное Влияние в секции характеристик — тот же общий шаг.
    expect(characteristics).toContain('testId="influence"');
  });

  it('пустые Add не уходят в файл: save фильтрует строки и снимает dirty', () => {
    const equipment = read('sections/equipment-inventory-section.tsx');
    expect(equipment).toContain("weapon.name.trim() !== ''");
    expect(equipment).toContain("item.name.trim() !== ''");
    expect(equipment).toContain('flush();');

    const skills = read('sections/skills-talents-section.tsx');
    expect(skills).toContain("skill.name.trim() !== ''");
    expect(skills).toContain("talent.name.trim() !== ''");
    expect(skills).toContain('flush();');

    const resources = read('sections/custom-resource-counter.tsx');
    expect(resources).toContain("resource.description.trim() !== ''");
    expect(resources).toContain('flush();');

    const sheet = read('sheet.tsx');
    expect(sheet).toContain("condition.name.trim() !== ''");
    expect(sheet).toContain('flushCriticalConditions();');

    const info = read('sections/info-progression-section.tsx');
    expect(info).toContain("condition.name.trim() !== ''");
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
    expect(sheet).not.toContain('editingPoints');
    expect(sheet).not.toContain('sectionEditing');
    expect(sheet).not.toContain('reportSectionEditing');
    expect(sheet).not.toContain('handleSaveCharacteristics');
    // Метрики очков остаются, но без собственных кнопок правки.
    expect(sheet).toContain('MetricBox');
    expect(sheet).not.toContain('openPointEditing');
    expect(sheet).not.toContain('savePoint(');
  });

  it('модальные редакторы не попадают под правила editMode', () => {
    // Домашние правила DH2 — модальный редактор со своими Close/Cancel:
    // он не секция режима правки и не держит черновиков листа.
    const dialog = read(MODAL_SECTIONS[0]);
    expect(dialog).not.toContain('useSectionDraft');
    expect(dialog).not.toContain('editMode');
    expect(dialog).not.toContain('useImperativeHandle');
    expect(dialog).toContain('onOpenChange');
    expect(EDITABLE_SECTIONS).not.toContain(MODAL_SECTIONS[0]);
    // Бэкстори и журнал опыта остаются модальными редакторами ядра.
    const info = read('sections/info-progression-section.tsx');
    expect(info).toContain('NarrativeSheet');
    expect(info).toContain('ExperienceLogSheet');
  });
});
