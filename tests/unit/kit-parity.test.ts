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
 */
describe('API китов DH1 и DH2', () => {
  it('экспортируют одни и те же имена', () => {
    expect(Object.keys(dh1Kit).sort()).toEqual(Object.keys(dh2Kit).sort());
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
});
