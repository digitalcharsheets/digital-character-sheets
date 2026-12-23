/**
 * Хранение неудачных патчей на устройстве: TTL, лимиты, замена по листу и
 * классификация при восстановлении.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Character } from '@/lib/types';
import {
  appendUnsaved,
  classifyRestoredEntry,
  clearUnsaved,
  mergeRestoredPatch,
  pickBaseValues,
  readUnsaved,
  removeUnsaved,
  type UnsavedEntry,
} from '@/lib/unsaved-store';

const uid = '5f1c9a52-5b4e-4d3a-9f6e-1c2b3a4d5e6f';
const storageKey = `dcs:unsaved:v1:${uid}`;
const NOW = Date.parse('2026-12-04T12:00:00.000Z');

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  clear(): void {
    this.data.clear();
  }
}

function entry(overrides: Partial<UnsavedEntry> = {}): UnsavedEntry {
  return {
    id: 'sheet-1',
    page: 'page-a',
    seq: 1,
    data: { name: 'Кайн' },
    base: { name: 'Кайн' },
    baseRev: 1,
    savedAt: NOW - 1000,
    ...overrides,
  };
}

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: new MemoryStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('appendUnsaved / readUnsaved', () => {
  it('хранит патч и заменяет его более новой записью того же листа', () => {
    appendUnsaved(uid, entry(), NOW);
    appendUnsaved(uid, entry({ seq: 2, data: { name: 'Второй' } }), NOW);

    const read = readUnsaved(uid, NOW);
    expect(read).toHaveLength(1);
    expect(read[0].seq).toBe(2);
    expect(read[0].data).toEqual({ name: 'Второй' });
  });

  it('не откатывает запись более старым seq', () => {
    appendUnsaved(uid, entry({ seq: 5 }), NOW);
    appendUnsaved(uid, entry({ seq: 3, data: { name: 'Старый' } }), NOW);

    expect(readUnsaved(uid, NOW)[0].data).toEqual({ name: 'Кайн' });
  });

  it('выбрасывает записи старше 24 часов и мусор', () => {
    const store = new MemoryStorage();
    store.setItem(
      storageKey,
      JSON.stringify([
        entry({ savedAt: NOW - 25 * 60 * 60 * 1000 }),
        { id: '../bad', data: { x: 1 } },
        'garbage',
        entry({ id: 'sheet-2' }),
      ]),
    );
    vi.stubGlobal('window', { localStorage: store });

    const read = readUnsaved(uid, NOW);
    expect(read.map((item) => item.id)).toEqual(['sheet-2']);
  });

  it('отбрасывает записи старого формата без base', () => {
    const store = new MemoryStorage();
    store.setItem(
      storageKey,
      JSON.stringify([
        {
          id: 'legacy',
          page: 'page-old',
          seq: 1,
          data: { name: 'Старое' },
          baseRev: 1,
          savedAt: NOW - 1000,
        },
        entry({ id: 'new-format' }),
      ]),
    );
    vi.stubGlobal('window', { localStorage: store });

    expect(readUnsaved(uid, NOW).map((item) => item.id)).toEqual([
      'new-format',
    ]);
  });

  it('ограничивает число записей, вытесняя старые', () => {
    for (let index = 0; index < 25; index += 1) {
      appendUnsaved(
        uid,
        entry({ id: `sheet-${index}`, savedAt: NOW - index * 1000 }),
        NOW,
      );
    }
    const read = readUnsaved(uid, NOW);
    expect(read).toHaveLength(20);
    // Самая старая (sheet-24) вытеснена.
    expect(read.some((item) => item.id === 'sheet-24')).toBe(false);
  });

  it('ограничивает размер хранилища байтами', () => {
    const huge = 'x'.repeat(250_000);
    appendUnsaved(
      uid,
      entry({ id: 'big', data: { notes: huge }, savedAt: NOW - 2000 }),
      NOW,
    );
    appendUnsaved(uid, entry({ id: 'small', savedAt: NOW }), NOW);

    const read = readUnsaved(uid, NOW);
    expect(read.some((item) => item.id === 'small')).toBe(true);
    expect(read.length).toBeLessThan(2);
  });

  it('removeUnsaved и clearUnsaved убирают записи', () => {
    appendUnsaved(uid, entry({ id: 'a' }), NOW);
    appendUnsaved(uid, entry({ id: 'b' }), NOW);

    removeUnsaved(uid, 'a', NOW);
    expect(readUnsaved(uid, NOW).map((item) => item.id)).toEqual(['b']);

    clearUnsaved(uid);
    expect(readUnsaved(uid, NOW)).toEqual([]);
  });
});

describe('восстановление', () => {
  const character = {
    id: 'sheet-1',
    name: 'Сервер',
    rev: 2,
  } as Character;

  it('классификация: уже на сервере, дослать, конфликт, лист удалён', () => {
    expect(
      classifyRestoredEntry(entry({ data: { name: 'Сервер' } }), character),
    ).toBe('applied');
    expect(classifyRestoredEntry(entry({ baseRev: 2 }), character)).toBe(
      'resend',
    );
    expect(classifyRestoredEntry(entry({ baseRev: 1 }), character)).toBe(
      'conflict',
    );
    expect(classifyRestoredEntry(entry(), undefined)).toBe('applied');
  });

  it('pickBaseValues снимает только запрошенные поля', () => {
    const character = {
      id: 'sheet-1',
      name: 'Сервер',
      level: 7,
      rev: 2,
    } as Character;
    expect(pickBaseValues(character, ['name', 'level'])).toEqual({
      name: 'Сервер',
      level: 7,
    });
  });
});

describe('mergeRestoredPatch: «Применить» поверх более новой версии', () => {
  const server = (overrides: Record<string, unknown> = {}) =>
    ({
      id: 'sheet-1',
      name: 'Сервер',
      spellSlots: { 2: { max: 3, current: 3 } },
      spells: [{ id: 'sp-1', name: 'Shield', level: 1, notes: '' }],
      level: 7,
      experiencePoints: 23000,
      rev: 2,
      ...overrides,
    }) as Character;

  it('применяет только реально изменённые поля, чужие не трогает', () => {
    const stale = { 1: { max: 2, current: 2 } };
    const current = server({
      // Другое устройство уже изменило уровни ячеек; список заклинаний — нет.
      spellSlots: { 2: { max: 3, current: 3 }, 3: { max: 2, current: 2 } },
    });
    // Старый широкий патч: правились только заклинания, ячейки — попутный
    // устаревший снимок.
    const result = mergeRestoredPatch(
      entry({
        data: {
          spells: [{ id: 'sp-1', name: 'Shield+', level: 1, notes: '' }],
          spellSlots: stale,
        },
        base: {
          spells: [{ id: 'sp-1', name: 'Shield', level: 1, notes: '' }],
          spellSlots: stale,
        },
      }),
      current,
    );
    // Заклинания сервер не менял — локальная правка применяется; ячейки в
    // патче не менялись относительно base и сервер их обновил — не трогаем.
    expect(result.data).toEqual({
      spells: [{ id: 'sp-1', name: 'Shield+', level: 1, notes: '' }],
    });
    expect(result.skipped).toEqual([]);
  });

  it('поле, изменённое и локально, и на сервере, не перетирает сервер', () => {
    const baseSlots = { 1: { max: 2, current: 2 } };
    const localSlots = { 1: { max: 2, current: 1 } };
    const serverSlots = {
      1: { max: 2, current: 2 },
      2: { max: 3, current: 3 },
    };
    const result = mergeRestoredPatch(
      entry({
        data: { spellSlots: localSlots },
        base: { spellSlots: baseSlots },
      }),
      server({ spellSlots: serverSlots }),
    );
    expect(result.data).toEqual({});
    expect(result.skipped).toEqual(['spellSlots']);
  });

  it('прогрессия: чужие level/experiencePoints не сбрасываются старым патчем', () => {
    const local = {
      characterClass: 'Wizard',
      level: 7,
      experiencePoints: 23000,
      isMulticlass: false,
      multiclasses: [],
    };
    const result = mergeRestoredPatch(
      entry({
        data: { ...local, experiencePoints: 34000, level: 8 },
        base: local,
      }),
      server({ level: 9, experiencePoints: 48000 }),
    );
    expect(result.data).toEqual({});
    expect(result.skipped.sort()).toEqual(['experiencePoints', 'level']);
  });

  it('если сервер не менял поле, локальная правка применяется', () => {
    const result = mergeRestoredPatch(
      entry({ data: { name: 'Моё имя' }, base: { name: 'Сервер' } }),
      server(),
    );
    expect(result.data).toEqual({ name: 'Моё имя' });
    expect(result.skipped).toEqual([]);
  });

  it('уже применённая правка не отправляется повторно', () => {
    const result = mergeRestoredPatch(
      entry({ data: { name: 'Сервер' }, base: { name: 'Старое' } }),
      server(),
    );
    expect(result.data).toEqual({});
    expect(result.skipped).toEqual([]);
  });
});
