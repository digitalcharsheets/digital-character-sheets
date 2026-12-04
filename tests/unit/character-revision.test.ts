/**
 * `rev` — серверный счётчик содержимого листа: чтение старого файла как 0,
 * штамп +1 без потери полей, сохранение поля нормализацией каждой редакции.
 */

import { describe, expect, it } from 'vitest';

import { listGameModules } from '@/games/registry';
import {
  readCharacterRevision,
  setCharacterRevision,
  stampCharacterRevision,
} from '@/lib/character-revision';
import { normalizeCharacterRecord } from '@/lib/character-version';

describe('readCharacterRevision', () => {
  it('отсутствующее или нечисловое поле читается как 0', () => {
    expect(readCharacterRevision({})).toBe(0);
    expect(readCharacterRevision(null)).toBe(0);
    expect(readCharacterRevision('rev')).toBe(0);
    expect(readCharacterRevision({ rev: '7' })).toBe(0);
    expect(readCharacterRevision({ rev: Number.NaN })).toBe(0);
    expect(readCharacterRevision({ rev: Number.POSITIVE_INFINITY })).toBe(0);
  });

  it('отрицательное и дробное значение не ломают счётчик', () => {
    expect(readCharacterRevision({ rev: -3 })).toBe(0);
    expect(readCharacterRevision({ rev: 4.9 })).toBe(4);
  });

  it('целое >= 0 возвращается как есть', () => {
    expect(readCharacterRevision({ rev: 0 })).toBe(0);
    expect(readCharacterRevision({ rev: 7 })).toBe(7);
  });
});

describe('stampCharacterRevision', () => {
  it('прибавляет единицу и не теряет остальные поля', () => {
    const source = { id: 'x', name: 'Кайн', rev: 4 };
    const stamped = stampCharacterRevision(source);
    expect(stamped).toEqual({ id: 'x', name: 'Кайн', rev: 5 });
    // Исходный объект не мутируется: его ещё читают diff и история.
    expect(source.rev).toBe(4);
  });

  it('без поля начинает с 1; явная база важнее значения в объекте', () => {
    expect(stampCharacterRevision({ id: 'x' }).rev).toBe(1);
    expect(stampCharacterRevision({ id: 'x', rev: 2 }, 10).rev).toBe(11);
  });
});

describe('setCharacterRevision', () => {
  it('ставит версию, не трогая поля', () => {
    expect(setCharacterRevision({ name: 'Кайн' }, 0)).toEqual({
      name: 'Кайн',
      rev: 0,
    });
  });
});

describe('нормализация листа', () => {
  it('каждая установленная редакция сохраняет rev', () => {
    for (const gameModule of listGameModules()) {
      const raw = {
        ...gameModule.createDefaults({ name: 'Рев' }),
        id: 'sheet-rev',
        userId: 'user-rev',
        systemId: gameModule.id,
        rev: 7,
      } as Record<string, unknown>;

      const normalized = normalizeCharacterRecord(raw);
      expect(normalized.character.rev, gameModule.id).toBe(7);
    }
  });
});
