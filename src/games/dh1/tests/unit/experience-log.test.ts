import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  dh1ExperienceRows,
  removeDh1ExperienceEntry,
} from '@/games/dh1/experience';
import dh1En from '@/games/dh1/i18n/en.json';
import dh1Ru from '@/games/dh1/i18n/ru.json';

/**
 * ─── LANDMARK: DH1 EXPERIENCE LOG ADAPTERS ───────────────────────────────
 * Журнал опыта открывается общим правым Sheet. DH1 уже хранит `label`,
 * поэтому адаптер отдаёт строки как есть. Здесь же закреплена подпись Судьбы
 * на листе: ярлык берётся из модуля, а не из общего слоя.
 *
 * Проверки 1e живут рядом с редакцией: соседняя редакция в них не
 * упоминается и её удаление не ломает этот файл.
 */

describe('журнал опыта: адаптеры редакций', () => {
  it('DH1 отдаёт строки и направление операции', () => {
    expect(
      dh1ExperienceRows([
        {
          id: 'xp-1',
          label: 'Dodge',
          cost: 100,
          createdAt: '2026-01-02T10:00:00.000Z',
        },
      ]),
    ).toEqual([
      {
        id: 'xp-1',
        label: 'Dodge',
        cost: 100,
        createdAt: '2026-01-02T10:00:00.000Z',
        direction: 'spend',
        editable: true,
      },
    ]);
    expect(dh1ExperienceRows(undefined)).toEqual([]);
  });

  it('награда — приход, покупка и штраф — расход', () => {
    const rows = dh1ExperienceRows([
      {
        id: 'xp-award:1',
        label: 'Session award',
        cost: 200,
        createdAt: '2026-01-02T10:00:00.000Z',
        kind: 'award',
      },
      {
        id: 'xp-award:2',
        label: 'Penalty',
        cost: -50,
        createdAt: '2026-01-03T10:00:00.000Z',
        kind: 'award',
      },
      {
        id: 'xp:1',
        label: 'Dodge',
        cost: 100,
        createdAt: '2026-01-04T10:00:00.000Z',
      },
    ]);

    expect(rows.map((row) => row.direction)).toEqual([
      'award',
      'spend',
      'spend',
    ]);
  });
});

describe('журнал опыта: удаление строки', () => {
  const award = {
    id: 'xp-award:1',
    label: 'Award',
    cost: 100,
    createdAt: '2026-01-02T10:00:00.000Z',
    kind: 'award' as const,
  };
  const purchase = {
    id: 'xp:1',
    label: 'Dodge',
    cost: 100,
    createdAt: '2026-01-02T10:00:00.000Z',
  };

  it('начисление после ручной правки опыта не уводит опыт ниже нуля', () => {
    expect(
      removeDh1ExperienceEntry(
        {
          experience: 50,
          totalExpSpent: 0,
          experienceLog: [award],
        },
        award.id,
      ),
    ).toEqual({ experience: 0, experienceLog: [] });
  });

  it('покупка после ручной правки потраченного опыта не уходит в минус', () => {
    expect(
      removeDh1ExperienceEntry(
        {
          experience: 0,
          totalExpSpent: 30,
          experienceLog: [purchase],
        },
        purchase.id,
      ),
    ).toEqual({ totalExpSpent: 0, experienceLog: [] });
  });
});

describe('Судьба на листе', () => {
  it('подпись `fatePoints` — «Очки судьбы» в DH1', () => {
    expect(dh1Ru['dh1.fatePoints']).toBe('Очки судьбы');
    expect(dh1En['dh1.fatePoints']).toBe('Fate Points');
  });

  it('лист DH1 берёт ярлык из `fatePoints`, а `fate` остаётся подсказкам', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'src', 'games', 'dh1', 'sheet.tsx'),
      'utf8',
    );
    expect(source, 'dh1: ярлык счётчика').toContain(
      `title={t('dh1.fatePoints')}`,
    );
    expect(source, 'dh1: старый ярлык счётчика').not.toContain(
      `title={t('dh1.fate')}`,
    );
  });
});
