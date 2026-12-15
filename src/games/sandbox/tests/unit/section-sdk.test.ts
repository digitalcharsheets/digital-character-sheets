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

function readDirFiles(dir: string, extensions: string[]): string[] {
  const full = path.join(base, dir);
  if (!fs.existsSync(full)) return [];
  return fs
    .readdirSync(full)
    .filter((name) => extensions.some((ext) => name.endsWith(ext)))
    .map((name) => `${dir}/${name}`);
}

function allFiles(): string[] {
  return [
    ...sectionFiles().map(read),
    read('sheet.tsx'),
    ...readDirFiles('kit', ['.tsx', '.ts']).map(read),
  ];
}

/** Файлы с контролами листа: секции, кит, слоты, форма создания и баннер. */
function controlFiles(): string[] {
  return [
    'sheet.tsx',
    'create-form.tsx',
    'creation-review-banner.tsx',
    ...sectionFiles(),
    ...readDirFiles('kit', ['.tsx']),
    ...readDirFiles('slots', ['.tsx']),
  ];
}

/** Открывающий JSX-тег от `<Name` до `>`, с учётом строк и `{}`. */
function openingTag(source: string, start: number): string | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (char === '\\') {
        i += 1;
        continue;
      }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') {
      depth += 1;
      continue;
    }
    if (char === '}') {
      depth -= 1;
      continue;
    }
    if (char === '>' && depth === 0) return source.slice(start, i + 1);
  }
  return null;
}

/**
 * `h-6`…`h-9`, `h-[…]` и их адаптивные варианты. `h-auto` (строка-вкладка
 * заметок) — не высота контрола и не ловится.
 */
const RAW_HEIGHT =
  /(?<![\w-])(?:sm:|md:|max-sm:|max-md:|lg:|xl:)?h-(?:\d+|\[[^\]]+\])/;
const CONTROL_TAG = /<(?:Button|Input|Select|Textarea|SelectTrigger)(?=[\s>])/g;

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

  it('контролы следуют UI-киту: высота задаётся вариантом, а не className', () => {
    // Песочница — образец для новых игр: поле ввода 40px, кнопки 40/36/32,
    // иконки — icon/icon-sm/icon-md, плотность — dense; ручных `h-*` нет.
    const violations: string[] = [];
    for (const file of controlFiles()) {
      const text = read(file);
      for (const match of text.matchAll(CONTROL_TAG)) {
        const tag = openingTag(text, match.index ?? 0);
        if (!tag || !RAW_HEIGHT.test(tag)) continue;
        const line = text.slice(0, match.index).split('\n').length;
        violations.push(`${file}:${line}: ${tag.replace(/\s+/g, ' ')}`);
      }
    }
    expect(violations).toEqual([]);
  });
});
