// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CarrySummary } from '@/games/dh1/sections/carry-summary';

type CarrySummaryProps = Parameters<typeof CarrySummary>[0];

/**
 * ─── LANDMARK: CARRY SUMMARY TESTS ────────────────────────────────────────
 * Шкала нагрузки Dark Heresy 1-й редакции: сегменты «броня / оружие /
 * инвентарь» в долях от
 * Ноши, легенда с весами, запас/перегруз и перегруз с риской «Ноши».
 * Отдельно проверяется поповер «Как считается»: он объясняет характеристики
 * (SB/TB), а состав веса живёт в поповере — без дублей.
 */

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  // Radix Popper измеряет якорь через ResizeObserver, которого нет в jsdom.
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LABELS: CarrySummaryProps['labels'] = {
  total: 'Общий вес',
  carry: 'Ноша',
  lift: 'Подъём',
  push: 'Толкание',
  armor: 'Броня',
  weapons: 'Оружие',
  inventory: 'Инвентарь',
  free: 'Свободно',
  overload: 'Перегруз',
  encumbered: 'Перегружен',
  capped: 'SB+TB > 20: показан максимум таблицы',
  notes: 'Модификаторы',
  notesHint: 'Ручная заметка; на расчёт не влияет.',
  unit: 'кг',
  how: 'Как считается',
  sb: 'SB',
  tb: 'TB',
  howWeight:
    'Общий вес: строки инвентаря (вес × количество) + броня + экипированное оружие. Пустое поле веса = 0.',
  bar: 'Шкала нагрузки: броня 12 кг, оружие 5 кг, инвентарь 21 кг из 45 кг',
  howLimits:
    'Ноша, Подъём и Толкание — по таблице от бонусов Силы и Выносливости:',
  howSb: 'бонус Силы',
  howTb: 'бонус Выносливости',
  howSbExample: 'Сила 38 → 3',
  howTbExample: 'Выносливость 42 → 4',
  howFormula: 'SB 3 + TB 4 = 7 → Ноша 45 · Подъём 90 · Толкание 180 кг',
  howOverload: 'Перегруз — вес строго больше Ноши.',
  howRounding: 'Подъём и Толкание округляются вверх до целых кг.',
};

function renderSummary(overrides: Partial<CarrySummaryProps> = {}) {
  const props: CarrySummaryProps = {
    title: 'Груз',
    values: { total: '38', carry: '45', lift: '90', push: '180' },
    breakdown: { armor: 12, weapons: 5, inventory: 21 },
    carryLimit: 45,
    formatWeight: (value) => String(Math.round(value * 100) / 100),
    labels: LABELS,
    encumbered: false,
    capped: false,
    notes: '—',
    notesEditing: false,
    onNotesBlur: vi.fn(),
    ...overrides,
  };
  render(createElement(CarrySummary, props));
  return { props, root: screen.getByTestId('carry-summary') };
}

function segmentWidth(container: HTMLElement, kind: string): number {
  const segment = container.querySelector(
    `[data-carry-segment="${kind}"]`,
  ) as HTMLElement | null;
  expect(segment, `сегмент ${kind}`).not.toBeNull();
  return Number.parseFloat(segment!.style.width);
}

describe('CarrySummary: шкала и легенда', () => {
  it('рисует три сегмента в долях от Ноши, легенду и запас', () => {
    const { root } = renderSummary();

    // 12 / 45, 5 / 45, 21 / 45 — доли именно от Ноши, а не от общего веса.
    expect(segmentWidth(root, 'armor')).toBeCloseTo((12 / 45) * 100, 2);
    expect(segmentWidth(root, 'weapons')).toBeCloseTo((5 / 45) * 100, 2);
    expect(segmentWidth(root, 'inventory')).toBeCloseTo((21 / 45) * 100, 2);

    expect(root.querySelector('[data-carry-segment="weapons"]')).toHaveStyle({
      left: `${(12 / 45) * 100}%`,
    });
    expect(root.querySelector('[data-carry-segment="inventory"]')).toHaveStyle({
      left: `${(17 / 45) * 100}%`,
    });

    expect(screen.getByTestId('carry-legend-armor')).toHaveTextContent(
      'Броня 12 кг',
    );
    expect(screen.getByTestId('carry-legend-weapons')).toHaveTextContent(
      'Оружие 5 кг',
    );
    expect(screen.getByTestId('carry-legend-inventory')).toHaveTextContent(
      'Инвентарь 21 кг',
    );
    expect(screen.getByTestId('carry-legend-free')).toHaveTextContent(
      'Свободно 7 кг',
    );
    expect(screen.queryByTestId('carry-marker')).toBeNull();
    expect(screen.queryByTestId('carry-over-zone')).toBeNull();

    // Текущие четыре карточки, заметка и подсказка остались на месте.
    expect(root).toHaveTextContent('Общий вес');
    expect(root).toHaveTextContent('38 кг');
    expect(root).toHaveTextContent('Ноша');
    expect(root).toHaveTextContent('45 кг');
    expect(root).toHaveTextContent('Подъём');
    expect(root).toHaveTextContent('90 кг');
    expect(root).toHaveTextContent('Толкание');
    expect(root).toHaveTextContent('180 кг');
    expect(root).toHaveTextContent('Модификаторы');
    expect(root).toHaveTextContent(LABELS.notesHint);
    // Состав веса есть только в поповере «Как считается».
    expect(screen.queryByText(LABELS.howWeight)).toBeNull();
    expect(root).not.toHaveTextContent('Перегружен');
    expect(screen.getByTestId('carry-bar')).toHaveAttribute(
      'aria-label',
      LABELS.bar,
    );
  });

  it('перегруз: растягивает шкалу до общего веса, ставит риску и штриховку', () => {
    renderSummary({
      values: { total: '52', carry: '45', lift: '90', push: '180' },
      breakdown: { armor: 14, weapons: 9, inventory: 29 },
      encumbered: true,
      capped: true,
    });

    // Шкала 52 кг: сегменты fill 100%, риска Ноши — 45 / 52.
    const root = screen.getByTestId('carry-summary');
    const totalWidth =
      segmentWidth(root, 'armor') +
      segmentWidth(root, 'weapons') +
      segmentWidth(root, 'inventory');
    expect(totalWidth).toBeCloseTo(100, 2);
    expect(screen.getByTestId('carry-marker').style.left).toBe(
      `${(45 / 52) * 100}%`,
    );
    expect(screen.getByTestId('carry-over-zone')).toBeTruthy();
    expect(screen.getByTestId('carry-legend-free')).toHaveTextContent(
      'Перегруз +7 кг',
    );
    expect(root).toHaveTextContent('Перегружен');
    expect(root).toHaveTextContent(LABELS.capped);
    // Бейдж и «Перегруз +7 кг» — разные места: статус и легенда.
    expect(within(root).getByText('Перегружен')).toBeVisible();
  });

  it('без груза: шкала пустая, запас равен Ноше', () => {
    renderSummary({
      values: { total: '0', carry: '45', lift: '90', push: '180' },
      breakdown: { armor: 0, weapons: 0, inventory: 0 },
    });

    const root = screen.getByTestId('carry-summary');
    expect(segmentWidth(root, 'armor')).toBe(0);
    expect(segmentWidth(root, 'weapons')).toBe(0);
    expect(segmentWidth(root, 'inventory')).toBe(0);
    expect(screen.getByTestId('carry-legend-free')).toHaveTextContent(
      'Свободно 45 кг',
    );
    expect(screen.queryByTestId('carry-marker')).toBeNull();
  });
});

describe('CarrySummary: подсказка «Как считается»', () => {
  it('поповер объясняет SB/TB, формулу и редакции; текст не в DOM до открытия', async () => {
    renderSummary();

    const trigger = screen.getByTestId('carry-info');
    expect(trigger).toHaveAttribute('aria-label', LABELS.how);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('carry-info-content')).toBeNull();

    fireEvent.click(trigger);

    const content = await screen.findByTestId('carry-info-content');
    expect(content).toBeVisible();
    expect(content).toHaveAttribute('role', 'dialog');
    expect(content).toHaveTextContent(LABELS.howWeight);
    expect(content).toHaveTextContent(LABELS.howLimits);
    expect(content).toHaveTextContent('SB');
    expect(content).toHaveTextContent(LABELS.howSb);
    expect(content).toHaveTextContent(LABELS.howSbExample);
    expect(content).toHaveTextContent('TB');
    expect(content).toHaveTextContent(LABELS.howTb);
    expect(content).toHaveTextContent(LABELS.howTbExample);
    expect(content).toHaveTextContent(LABELS.howFormula);
    expect(content).toHaveTextContent(LABELS.howOverload);
    expect(content).toHaveTextContent(LABELS.howRounding);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('в режиме правки заметка — поле ввода с onBlur', () => {
    const onNotesBlur = vi.fn();
    renderSummary({ notesEditing: true, notes: 'Тяжёлый рюкзак', onNotesBlur });
    const input = screen.getByLabelText('Модификаторы');
    fireEvent.change(input, { target: { value: 'Лёгкий рюкзак' } });
    fireEvent.blur(input);
    expect(onNotesBlur).toHaveBeenCalledWith('Лёгкий рюкзак');
  });
});
