import { describe, expect, it } from 'vitest';

import {
  activeMulticlassLevel,
  clampMulticlassLevel,
  firstAvailableMulticlass,
  syncMulticlassDisabled,
  toggleMulticlass,
  type MulticlassStats,
  type ProgressionData,
} from '@/games/dnd5e/progression-rules';

/**
 * Мультикласс: тумблер и уровни веток проверялись только глазами, а серверный
 * инвариант отклонял лист с 400 («классы есть, мультикласс выключен» /
 * «мультикласс включён, классов нет»). Здесь — границы этого правила.
 */

const STATS: MulticlassStats = {
  strength: 8,
  dexterity: 14,
  constitution: 12,
  intelligence: 18,
  wisdom: 13,
  charisma: 10,
};

function base(overrides: Partial<ProgressionData> = {}): ProgressionData {
  return {
    characterClass: 'Wizard',
    level: 5,
    experiencePoints: 6500,
    isMulticlass: false,
    multiclasses: [],
    ...overrides,
  };
}

describe('dnd5e: мультикласс', () => {
  it('выключение очищает список классов, чтобы лист проходил инвариант', () => {
    const withClasses = base({
      isMulticlass: true,
      multiclasses: [{ class: 'Rogue', level: 2 }],
    });

    const next = toggleMulticlass(withClasses, false, STATS);

    expect(next.isMulticlass).toBe(false);
    expect(next.multiclasses).toEqual([]);
  });

  it('включение без классов добавляет первый доступный класс', () => {
    const next = toggleMulticlass(base(), true, STATS);

    expect(next.isMulticlass).toBe(true);
    expect(next.multiclasses).toHaveLength(1);
    expect(next.multiclasses[0]).toMatchObject({ level: 1 });
    expect(next.multiclasses[0].class).not.toBe('Wizard');
  });

  it('не включает мультикласс, если ни один класс не подходит', () => {
    const weak: MulticlassStats = {
      ...STATS,
      strength: 8,
      dexterity: 8,
      constitution: 8,
      intelligence: 8,
      wisdom: 8,
      charisma: 8,
    };

    const data = base();
    const next = toggleMulticlass(data, true, weak);

    // Включённый мультикласс без веток сервер отклоняет, поэтому клик
    // не должен менять состояние.
    expect(next).toBe(data);
    expect(next.isMulticlass).toBe(false);
    expect(firstAvailableMulticlass(data, weak)).toBeUndefined();
  });

  it('включение с активными классами оставляет список как есть', () => {
    const withClasses = base({
      multiclasses: [{ class: 'Rogue', level: 2 }],
    });

    const next = toggleMulticlass(withClasses, true, STATS);

    expect(next.multiclasses).toEqual([{ class: 'Rogue', level: 2 }]);
  });

  it('помечает лишние ветки отключёнными по суммарному уровню', () => {
    const next = syncMulticlassDisabled(
      base({
        level: 5,
        isMulticlass: true,
        multiclasses: [
          { class: 'Rogue', level: 2 },
          { class: 'Fighter', level: 3 },
        ],
      }),
    );

    expect(next.multiclasses[0].isDisabled).toBeFalsy();
    expect(next.multiclasses[1].isDisabled).toBe(true);
    expect(activeMulticlassLevel(next)).toBe(2);
  });

  it('приостанавливает все ветки, если опыт опустил уровень', () => {
    const data = base({
      level: 1,
      isMulticlass: true,
      multiclasses: [
        { class: 'Rogue', level: 2 },
        { class: 'Fighter', level: 1 },
      ],
    });

    const next = syncMulticlassDisabled(data);

    expect(next.multiclasses.every((entry) => entry.isDisabled)).toBe(true);
    expect(activeMulticlassLevel(next)).toBe(0);
    // Возврат уровня включает ветки обратно.
    expect(
      syncMulticlassDisabled({ ...next, level: 6 }).multiclasses.map(
        (entry) => entry.isDisabled ?? false,
      ),
    ).toEqual([false, false]);
  });

  it('первый доступный класс учитывает основного и уже взятых', () => {
    const data = base({
      multiclasses: [{ class: 'Artificer', level: 1 }],
    });
    const available = firstAvailableMulticlass(data, STATS);
    expect(available).toBeDefined();
    expect(available).not.toBe('Wizard');
    expect(available).not.toBe('Artificer');
  });

  it('не меняет объект, если флаги уже верные', () => {
    const data = base({
      level: 5,
      multiclasses: [{ class: 'Rogue', level: 2, isDisabled: false }],
    });

    expect(syncMulticlassDisabled(data)).toBe(data);
  });

  it('отключённые ветки не занимают бюджет при ограничении уровня', () => {
    const data = base({
      level: 5,
      multiclasses: [
        { class: 'Rogue', level: 2 },
        { class: 'Fighter', level: 3, isDisabled: true },
      ],
    });

    const raised = clampMulticlassLevel(data, 0, 9);
    expect(raised.multiclasses[0].level).toBe(4);

    const kept = clampMulticlassLevel(data, 0, 3);
    expect(kept.multiclasses[0].level).toBe(3);
    expect(kept.multiclasses[1]).toEqual(data.multiclasses[1]);
  });

  it('не опускает уровень ниже первого', () => {
    const data = base({
      multiclasses: [{ class: 'Rogue', level: 2 }],
    });

    expect(clampMulticlassLevel(data, 0, 0).multiclasses[0].level).toBe(1);
    expect(clampMulticlassLevel(data, 0, -3).multiclasses[0].level).toBe(1);
  });
});
