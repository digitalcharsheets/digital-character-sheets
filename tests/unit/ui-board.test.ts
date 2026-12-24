import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  BOARD,
  BOARD_BLOCKS,
  BOARD_HTML_PATH,
  BOARD_PNG_PATH,
  boardBlock,
  boardTheme,
  boardTokens,
  contrast,
  cssTokens,
  documentedTokens,
  PACKAGE_JSON,
  plain,
  rounded,
  SELECTORS,
  THEMES,
} from '@tests/support/ui-contract';

/**
 * Доска `public/ui/theme-palette.{html,png}` как согласованный макет.
 *
 * Токены и проза контракта проверяются в `tests/unit/ui-contract.test.ts`;
 * здесь — только доска: совпадение всех 26 ролей с контрактом, контрастные
 * числа, обязательные блоки стандартов (мобильные окна, счётчики, залипание,
 * анатомия), отсутствие устаревших примеров и хардкода версии приложения.
 */
describe('доска совпадает с контрактом', () => {
  it('палитра-доска лежит в репозитории и открывается как статика', () => {
    expect(fs.existsSync(BOARD_HTML_PATH)).toBe(true);
    expect(fs.existsSync(BOARD_PNG_PATH)).toBe(true);
    expect(fs.statSync(BOARD_PNG_PATH).size).toBeGreaterThan(50_000);
    expect(BOARD).toContain('--primary');
    /*
      Доска — входная точка для новых экранов, поэтому на ней обязаны быть
      families, из которых собираются статусы, и сами примеры ролей. Значения
      токенов проверяет таблица ниже; здесь сторожим, что раздел не потеряли
      при перерисовке макета.
    */
    for (const token of [
      '--primary-soft',
      '--primary-soft-foreground',
      '--card-raised',
      '--success-soft',
      '--warning-soft',
      '--info-soft',
      '--destructive-soft',
    ]) {
      expect(BOARD, token).toContain(token);
    }
    for (const sample of ['Администратор', 'Заблокирован', 'Активен']) {
      expect(BOARD, sample).toContain(sample);
    }
  });

  for (const theme of THEMES) {
    it(`${theme}: все документированные токены есть на доске и совпадают`, () => {
      const documented = documentedTokens()[theme];
      const boardValues = boardTokens(theme);
      // Наборы совпадают: пропавший токен или новый «только на доске» — дрейф.
      expect(Object.keys(boardValues).sort()).toEqual(
        Object.keys(documented).sort(),
      );
      for (const [name, value] of Object.entries(documented)) {
        expect(boardValues[name], `${theme}: доска не показывает ${name}`).toBe(
          value,
        );
      }
    });
  }

  for (const theme of THEMES) {
    it(`${theme}: контрастные числа на доске пересчитаны из globals.css`, () => {
      const section = boardTheme(theme);
      const rows = [
        ...section.matchAll(
          /<span data-contrast="([\w-]+)\/([\w-]+)" data-min="([\d.]+)">[^<]*<b[^>]*>([\d.]+)<\/b><\/span>/g,
        ),
      ];
      // 8 пар: текст на фоне/primary/soft/card, поля, кнопка danger, danger-текст, ring.
      expect(rows, `${theme}: пар контраста`).toHaveLength(8);
      const vars = cssTokens(SELECTORS[theme]);
      const pairs: string[] = [];
      for (const [, fg, bg, min, shown] of rows) {
        pairs.push(`${fg}/${bg}`);
        expect(vars[fg], `${theme}: нет --${fg}`).toBeTruthy();
        expect(vars[bg], `${theme}: нет --${bg}`).toBeTruthy();
        const ratio = contrast(vars[fg], vars[bg]);
        expect(shown, `${theme} ${fg}/${bg}`).toBe(rounded(ratio));
        expect(
          ratio,
          `${theme} ${fg}/${bg} = ${ratio.toFixed(2)} < ${min}`,
        ).toBeGreaterThanOrEqual(Number(min));
      }
      for (const required of [
        'background/foreground',
        'primary/primary-foreground',
        'primary-soft/primary-soft-foreground',
        'primary-soft-foreground/card',
        'input/card',
        'destructive/destructive-foreground',
        'destructive-soft-foreground/card',
        'ring/background',
      ]) {
        expect(pairs, `${theme}: пара ${required}`).toContain(required);
      }
    });
  }
});

describe('доска: шапка, версия и инвентарь', () => {
  it('ссылается на инвентарь кита и контракт', () => {
    expect(BOARD).toContain('href="/docs/ui-kit"');
    expect(BOARD).toContain('docs/ui-kit.md');
    expect(BOARD).toContain('href="/docs/ui-contract"');
    expect(BOARD).toContain('docs/ui-contract.md');
  });

  it('не хардкодит версию приложения: источник — package.json', () => {
    expect(PACKAGE_JSON.version).toMatch(/^\d+\.\d+\.\d+/);
    // Любая semver-строка на доске устареет на следующем релизе.
    expect(BOARD).not.toMatch(/\b\d+\.\d+\.\d+\b/);
    expect(BOARD).not.toContain(PACKAGE_JSON.version ?? '__нет_версии__');
    expect(plain(BOARD)).toContain('package.json');
  });
});

describe('доска: стандарты и анатомия', () => {
  it('обязательные блоки на месте; заметки и «Добавить» описаны по стандарту', () => {
    for (const id of BOARD_BLOCKS) {
      expect(BOARD, id).toContain(`data-board-block="${id}"`);
      expect(boardBlock(id).length, id).toBeGreaterThan(200);
    }
    // Блок заметок и Add: состояния, размеры, тональность, исключения, контраст.
    const notes = plain(boardBlock('notes-add'));
    for (const phrase of [
      'NoteButton',
      'AddButton',
      'data-note-state',
      'data-add-state',
      'empty',
      'filled',
      'view',
      'edit',
      '24×24',
      '40×40',
      '16×16',
      '32×32',
      'touch={false}',
      'muted-foreground',
      'primary',
      'outline',
      'bg-background',
      'primary-foreground',
      'editing',
      'InfoTip',
      'ConditionsList',
      'NotesSheet',
      'QuestJournalDialog',
      '4.11:1',
      '4.98:1',
      '3:1',
      'Spend XP',
      'исключени',
    ]) {
      expect(notes, phrase).toContain(phrase);
    }
    // Rule 10: NoteButton — единственное исключение гейта (иконка, не текст).
    expect(plain(BOARD)).toContain('NoteButton');
    expect(plain(BOARD)).toContain('единственное исключение');
  });

  it('mobile windows: одна колонка, 234 / 64–72 / 218 и md+ 2/3 колонки', () => {
    const text = plain(boardBlock('mobile-windows'));
    for (const phrase of [
      'одна колонка',
      '234',
      '64–72',
      '218',
      'md:grid-cols-2',
      'lg:grid-cols-3',
      'md:auto-rows-[minmax(234px,auto)]',
      'md:min-h-[200px]',
      '641–767',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
  });

  it('stepper: квадрат 24, иконка 16, hit 24/40, Stepper и StepButton', () => {
    const text = plain(boardBlock('stepper'));
    for (const phrase of [
      '24×24',
      '16 px',
      '40×40',
      'Stepper',
      'StepButton',
      'src/components/ui/stepper.tsx',
      'icon-xs-touch',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
    // Стандарт — 16 px иконка, а не 12; и не капсула.
    expect(text.toLowerCase()).toContain('капсул');
    expect(text).not.toContain('12 px');
    // Заметки больше не зона MicroButton: у них свой стандарт NoteButton.
    expect(boardBlock('stepper')).not.toContain('для заметок, удаления');
  });

  it('sticky: только шапка и TOC, AccessPanel в потоке, fixed-баннеры обходят шапку', () => {
    const text = plain(boardBlock('banners-sticky'));
    for (const phrase of [
      'sticky',
      'Шапка приложения',
      'TOC',
      'AccessPanel',
      'в потоке',
      'update-banner',
      'unsaved-indicator',
      'unsaved-restore-banner',
      'z-40',
      'z-50',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
  });

  it('анатомия: Checkbox без галочки, Alert без кружка, Switch 44×24, Badge 22, Card/Dialog/Select/InfoTip', () => {
    const block = boardBlock('anatomy');
    const text = plain(block);
    for (const phrase of [
      'Checkbox',
      'не рисуется',
      'dot',
      'Alert',
      'AlertDescription',
      'Switch',
      '44×24',
      'Badge',
      '22 px',
      'Card',
      'Dialog',
      'Select',
      'InfoTip',
      'bg-background',
      '0 ниже 640',
      '8 с 640',
      'role="dialog"',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
    // Галочки в самом Checkbox и круглой подложки иконки Alert нет: ✓
    // остаётся только словами в подписи «заливка, без ✓».
    expect(BOARD).not.toContain('class="checkbox">✓');
    expect(block).not.toContain('class="checkbox">✓');
    expect(block).not.toContain('--a-icon-bg');
  });

  it('типографика и размеры приведены к факту, устаревших примеров нет', () => {
    const text = plain(BOARD);
    for (const phrase of [
      'Manrope 700 · 24 → 30 (sm)',
      'Inter 600 · 24',
      'Inter 14 / 400',
      'Inter 12 / 600 · бейдж 22',
      '44×24',
      'dialog 0 (<640) / 8 (sm+)',
      'bg-background',
      'radius 12',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
    for (const stale of [
      'Manrope 30 / 800',
      'Manrope 24 / 700',
      'Inter 13 / 400',
      '37 / 400',
      'height 20',
      'radius 8 / 12',
      '38×21',
      'max-sm:h-11',
      'v0.31.0',
    ]) {
      expect(BOARD, stale).not.toContain(stale);
    }
    for (const real of ['max-md:h-10', 'h-11 sm:h-8', 'h-8 md:h-9']) {
      expect(BOARD, real).toContain(real);
    }
  });

  it('единое тач-правило: ≥32 обычные, ≥40 close/destructive/счётчики, sm 640 vs md 768', () => {
    const text = plain(BOARD);
    for (const phrase of [
      '≥32×32',
      '≥40×40',
      'sm = 640',
      'md = 768',
      '641–767',
      'icon-header',
      'icon-xs-touch',
      'touch-icon',
      'dialog-close',
      'sheet-close',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
  });

  it('board-first: объём доски и синхронные команды', () => {
    const text = plain(BOARD);
    for (const phrase of [
      'Board-first',
      'docs/ui-kit.md',
      'docs/ui-contract.md',
      'npm run ui:palette',
      'npm run ui:kit',
    ]) {
      expect(text, phrase).toContain(phrase);
    }
  });
});
