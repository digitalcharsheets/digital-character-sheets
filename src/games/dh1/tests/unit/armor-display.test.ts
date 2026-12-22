// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { LanguageProvider } from '@/context/language-context';
import { translations } from '@/lib/i18n/translations';

import { withChildren } from '@tests/support/sdk-dom';

import { ARMOR_TYPES, normalizeArmorType } from '../../armor-types';
import dh1En from '../../i18n/en.json';
import dh1Ru from '../../i18n/ru.json';
import { ArmorDisplay } from '../../sections/armor-display';
import type { Armor, DH1Character } from '../../types';
import fixture from '../fixtures/visual';

/**
 * ─── LANDMARK: ARMOR TYPE DISPLAY ─────────────────────────────────────────
 * Каноническое значение данных — `Flak`, а в старых листах встречается
 * `Flack`. Селект и блок локаций попадают на одно значение, поэтому тип
 * переводится по ключу плагина, а не по сырой строке из листа.
 */

const BODY_PARTS = [
  'Head',
  'Right arm',
  'Body',
  'Left arm',
  'Right leg',
  'Left leg',
] as const;

function armorWith(type: string): Armor {
  return Object.fromEntries(
    BODY_PARTS.map((part) => [
      part,
      { ap: 4, type, mods: '', quality: 'Common' },
    ]),
  ) as Armor;
}

function characterWithArmor(type: string): DH1Character {
  return {
    ...fixture,
    id: 'dh1-armor',
    equipment: { ...fixture.equipment, armor: armorWith(type) },
  } as DH1Character;
}

function renderArmor(type: string, language: 'en' | 'ru') {
  const messages = {
    ...translations[language],
    ...(language === 'ru' ? dh1Ru : dh1En),
  };
  return render(
    createElement(
      LanguageProvider,
      withChildren(
        { initialLanguage: language, initialMessages: messages },
        createElement(ArmorDisplay, {
          character: characterWithArmor(type),
          isCompactView: false,
        }),
      ),
    ),
  );
}

afterEach(() => {
  cleanup();
});

describe('DH1: тип брони Flak/Flack', () => {
  it('канон — Flak; старое значение Flack сводится к нему', () => {
    expect(ARMOR_TYPES).toContain('Flak');
    expect(ARMOR_TYPES).not.toContain('Flack');
    expect(normalizeArmorType('Flak')).toBe('Flak');
    expect(normalizeArmorType('Flack')).toBe('Flak');
    expect(normalizeArmorType('Carapace')).toBe('Carapace');
    expect(normalizeArmorType('')).toBe('');
    expect(normalizeArmorType(null)).toBe('');
  });

  it('RU: и Flak, и старое Flack показываются как «Флак»', () => {
    for (const type of ['Flak', 'Flack']) {
      renderArmor(type, 'ru');
      expect(
        screen.queryAllByText('Flak', { exact: true }),
        `${type}: сырое значение в RU`,
      ).toHaveLength(0);
      expect(
        screen.getAllByText('Флак', { exact: true }),
        `${type}: перевод типа`,
      ).toHaveLength(BODY_PARTS.length);
      cleanup();
    }
  });

  it('EN: оба значения показываются как Flak, неизвестный тип — сырой строкой', () => {
    renderArmor('Flack', 'en');
    expect(screen.getAllByText('Flak', { exact: true })).toHaveLength(
      BODY_PARTS.length,
    );
    cleanup();

    renderArmor('Ceramite', 'en');
    expect(screen.getAllByText('Ceramite', { exact: true })).toHaveLength(
      BODY_PARTS.length,
    );
  });

  it('RU: заголовки частей тела полные, с title и без обрезки', () => {
    renderArmor('Flak', 'ru');
    for (const label of [
      'Голова',
      'Левая рука',
      'Тело',
      'Правая рука',
      'Левая нога',
      'Правая нога',
    ]) {
      const heading = screen.getByRole('heading', { level: 4, name: label });
      expect(heading, `${label}: подсказка`).toHaveAttribute('title', label);
      expect(
        heading.className.split(/\s+/),
        `${label}: заголовок не обрезается`,
      ).not.toContain('truncate');
    }
  });
});
