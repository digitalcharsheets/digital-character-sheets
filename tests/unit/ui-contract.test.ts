import { describe, expect, it } from 'vitest';

import {
  compositeContrast,
  contrast,
  cssTokens,
  DOC,
  DOC_FLAT,
  DOC_HEADINGS,
  documentedTokens,
  REQUIRED_TOKENS,
  SELECTORS,
  THEMES,
  tuple,
} from '@tests/support/ui-contract';

/**
 * Контракт токенов и прозы `docs/ui-contract.md`.
 *
 * Тест сверяет ручной JSON ролей с `src/app/globals.css` и пересчитывает
 * числа, которые проза контракта обещает читателю (порядок light / dark /
 * warm, composite «Saved»). Сама доска, её блоки стандартов и шапка
 * проверяются в `tests/unit/ui-board.test.ts`; общие чтения и формулы — в
 * `tests/support/ui-contract.ts`.
 */
describe('контракт токенов', () => {
  for (const theme of THEMES) {
    it(`${theme}: docs/ui-contract.md совпадает с globals.css`, () => {
      const actual = cssTokens(SELECTORS[theme]);
      for (const [name, value] of Object.entries(documentedTokens()[theme])) {
        expect(actual[name], `${theme}: --${name}`).toBe(value);
      }
    });
  }

  it('в JSON задокументированы все 26 ролей, включая secondary и primary-foreground', () => {
    for (const theme of THEMES) {
      const documented = documentedTokens()[theme];
      for (const name of REQUIRED_TOKENS) {
        expect(documented[name], `${theme}: --${name}`).toBeTruthy();
      }
      expect(Object.keys(documented).length).toBe(REQUIRED_TOKENS.length);
    }
  });
});

describe('docs/ui-contract.md: новые стандарты и исправленные числа', () => {
  it('есть разделы mobile windows, steppers, notes/Add, banners/sticky и Rule 10 gate', () => {
    for (const heading of DOC_HEADINGS) {
      expect(DOC, heading).toContain(heading);
    }
  });

  it('правила и гейты описаны в прозе', () => {
    for (const phrase of [
      'Only navigation is sticky',
      'Board-first means',
      '24 px visible square, 16 px icon',
      'one column',
      '24 px desktop hit / 40 px',
      'bare `text-primary`',
      'single allowance',
      'NoteButton',
      'AddButton',
      'data-note-state',
      'data-add-state',
      '24×24',
      '40×40',
      '16×16',
      '32×32',
      '4.11:1',
      '4.98:1',
      'games-ui-standards.test.ts',
      'sheet-action-buttons.test.ts',
      'sheet-ui-standard.ts',
      'ui-rule10.test.ts',
      'a11y.spec.ts',
      'dark and warm',
      '`/terms`, `/privacy`',
      'wizard done-step',
      'tests/unit/ui-contract.test.ts',
      'tests/unit/ui-board.test.ts',
    ]) {
      expect(DOC_FLAT, phrase).toContain(phrase);
    }
  });

  it('контраст primary-soft-foreground/card в прозе — light / dark / warm', () => {
    const expected = tuple((theme) => {
      const vars = cssTokens(SELECTORS[theme]);
      return contrast(vars['primary-soft-foreground'], vars.card);
    });
    expect(DOC_FLAT).toContain(`${expected} in light / dark / warm`);
    // Перепутанные dark/warm из старой версии текста не возвращаются.
    expect(DOC_FLAT).not.toContain('9.38 / 9.94 / 9.54');
  });

  it('«Saved»: composite над --card и --background пересчитан, старые числа ушли', () => {
    const overCard = tuple((theme) =>
      compositeContrast(theme, 'primary-soft-foreground', 0.1, 'card'),
    );
    const overBackground = tuple((theme) =>
      compositeContrast(theme, 'primary-soft-foreground', 0.1, 'background'),
    );
    expect(DOC_FLAT).toContain(overCard);
    expect(DOC_FLAT).toContain(overBackground);
    // Раньше здесь стояли числа над --background в порядке light/warm/dark.
    expect(DOC_FLAT).not.toContain('7.68 / 8.11 / 9.83');
  });
});
