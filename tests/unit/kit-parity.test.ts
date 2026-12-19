import type { ComponentProps } from 'react';

import { describe, expect, expectTypeOf, it } from 'vitest';

import * as dh1Kit from '@/games/dh1/kit';
import * as dh2Kit from '@/games/dh2/kit';

/**
 * Паритет API локальных китов DH1/DH2.
 *
 * Редакции независимы (D10) и значения у них свои, но имена компонентов и их
 * пропсы обязаны совпадать: иначе общий сценарий листа и перенос правки из
 * одной редакции в другую снова разъедутся. Тест сравнивает API, а не текст
 * файлов и не стили.
 *
 * `PanelTrigger` есть только в DH2: реквизиция и aptitudes — паттерны второй
 * редакции, а в DH1 такого заголовка нет, и мёртвый экспорт запрещён (D2).
 * Поэтому общий набор имён и явный список DH2-специфичных проверяются
 * по отдельности: случайное расхождение API всё так же роняет тест.
 */
const DH2_ONLY_EXPORTS = ['PanelTrigger'] as const;

describe('API китов DH1 и DH2', () => {
  it('общие имена совпадают, DH2-специфичные перечислены явно', () => {
    const dh1Names = Object.keys(dh1Kit).sort();
    const dh2Names = Object.keys(dh2Kit).sort();
    const dh2Only = DH2_ONLY_EXPORTS as readonly string[];
    expect(dh2Names.filter((name) => !dh2Only.includes(name))).toEqual(
      dh1Names,
    );
    expect(dh2Names.filter((name) => dh2Only.includes(name))).toEqual(
      [...DH2_ONLY_EXPORTS].sort(),
    );
  });

  it('PanelTrigger: пропсы open/title и только DH2', () => {
    expectTypeOf<ComponentProps<typeof dh2Kit.PanelTrigger>>().toHaveProperty(
      'open',
    );
    expectTypeOf<ComponentProps<typeof dh2Kit.PanelTrigger>>().toHaveProperty(
      'title',
    );
    expect('PanelTrigger' in dh1Kit).toBe(false);
  });

  it('SectionTrigger: одинаковые пропсы', () => {
    expectTypeOf<ComponentProps<typeof dh1Kit.SectionTrigger>>().toEqualTypeOf<
      ComponentProps<typeof dh2Kit.SectionTrigger>
    >();
  });

  it('RowTrigger: одинаковые пропсы', () => {
    expectTypeOf<ComponentProps<typeof dh1Kit.RowTrigger>>().toEqualTypeOf<
      ComponentProps<typeof dh2Kit.RowTrigger>
    >();
  });

  it('IconTrigger: одинаковые пропсы', () => {
    expectTypeOf<ComponentProps<typeof dh1Kit.IconTrigger>>().toEqualTypeOf<
      ComponentProps<typeof dh2Kit.IconTrigger>
    >();
  });

  it('MicroButton: одинаковые пропсы', () => {
    expectTypeOf<ComponentProps<typeof dh1Kit.MicroButton>>().toEqualTypeOf<
      ComponentProps<typeof dh2Kit.MicroButton>
    >();
  });

  it('TinyIcon: одинаковые пропсы', () => {
    expectTypeOf<ComponentProps<typeof dh1Kit.TinyIcon>>().toEqualTypeOf<
      ComponentProps<typeof dh2Kit.TinyIcon>
    >();
  });

  it('PhoneSectionToggle: одинаковые пропсы', () => {
    expectTypeOf<
      ComponentProps<typeof dh1Kit.PhoneSectionToggle>
    >().toEqualTypeOf<ComponentProps<typeof dh2Kit.PhoneSectionToggle>>();
  });
});
