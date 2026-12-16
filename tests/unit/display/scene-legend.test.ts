// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SceneLegend } from '@/components/display/display-controls';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';
import { ruTranslations } from '@/lib/i18n/translations.ru';

import { withChildren } from '@tests/support/sdk-dom';

afterEach(() => cleanup());

function wrap(
  language: 'en' | 'ru',
  messages: typeof enTranslations | typeof ruTranslations,
) {
  return createElement(
    LanguageProvider,
    withChildren(
      { initialLanguage: language, initialMessages: messages },
      createElement(SceneLegend),
    ),
  );
}

function legendLabels(): string[] {
  return screen
    .getAllByRole('listitem')
    .map((item) => item.textContent?.trim() ?? '');
}

/**
 * ─── LANDMARK: TV SCENE LEGEND ────────────────────────────────────────────
 * Легенда ТВ объясняет все шесть ролей поверхности, включая door и decor:
 * раньше дверь и декор рисовались на карте, но в легенде их не было.
 */
describe('SceneLegend: все роли поверхности', () => {
  it('EN: floor, stone, water, hazard, door, decor', () => {
    render(wrap('en', enTranslations));
    expect(legendLabels()).toEqual([
      'floor',
      'stone',
      'water',
      'hazard',
      'door',
      'decor',
    ]);
    // У каждой роли есть цветной образец.
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
  });

  it('RU: пол, камень, вода, опасно, дверь, декор', () => {
    render(wrap('ru', ruTranslations));
    expect(legendLabels()).toEqual([
      'пол',
      'камень',
      'вода',
      'опасно',
      'дверь',
      'декор',
    ]);
  });

  it('ключи door/decor есть в обеих локалях', () => {
    expect(enTranslations['display.legendDoor']).toBe('door');
    expect(enTranslations['display.legendDecor']).toBe('decor');
    expect(ruTranslations['display.legendDoor']).toBe('дверь');
    expect(ruTranslations['display.legendDecor']).toBe('декор');
  });
});
