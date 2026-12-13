import { describe, expect, it } from 'vitest';

import { dnd5eModule } from '@/games/dnd5e';
import { createDnd5eDefaults } from '@/games/dnd5e/defaults';
import { validateDnd5e } from '@/games/dnd5e/invariants';
import type { DnD5eCharacter } from '@/games/dnd5e/types';

/**
 * ─── LANDMARK: DND5E INVARIANTS TESTS ─────────────────────────────────────
 * Хук `validate`: невозможные состояния листа (сумма мультикласса, экспертиза
 * без владения) дают issue с путём; валидный лист — пустой список. Лимит
 * настройки здесь не проверяется: он остаётся предупреждением UI.
 */

function sheet(overrides: Partial<DnD5eCharacter> = {}): DnD5eCharacter {
  return {
    ...createDnd5eDefaults({ name: 'Инвариант' }),
    id: 'invariant',
    ...overrides,
  } as DnD5eCharacter;
}

const mc = (characterClass: string, level: number, isDisabled = false) => ({
  class: characterClass,
  level,
  isDisabled,
});

describe('dnd5e: серверные инварианты', () => {
  it('модуль объявляет validate, валидный лист чист', () => {
    expect(dnd5eModule.validate).toBeTypeOf('function');
    expect(validateDnd5e(sheet())).toEqual([]);
  });

  it('экспертиза без владения — issue с путём навыка', () => {
    const issues = validateDnd5e(
      sheet({
        skills: [
          {
            name: 'stealth',
            label: 'Stealth (Dex)',
            proficient: false,
            expertise: true,
            value: 0,
          },
        ],
      }),
    );
    expect(issues).toEqual([
      {
        path: 'skills.0.expertise',
        message: 'Expertise "stealth" requires proficiency',
      },
    ]);
  });

  it('мультикласс без включённого флага и без классов', () => {
    expect(validateDnd5e(sheet({ multiclasses: [mc('Wizard', 1)] }))).toEqual([
      {
        path: 'isMulticlass',
        message: 'Classes are listed but multiclassing is off',
      },
    ]);
    expect(validateDnd5e(sheet({ isMulticlass: true }))).toEqual([
      {
        path: 'multiclasses',
        message: 'Multiclassing is on but no class is listed',
      },
    ]);
  });

  it('сумма уровней не оставляет уровень основному классу', () => {
    const issues = validateDnd5e(
      sheet({
        level: 3,
        isMulticlass: true,
        multiclasses: [mc('Wizard', 3)],
      }),
    );
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toBe('multiclasses');
  });

  it('дубль класса в мультиклассе — issue на второй записи', () => {
    const issues = validateDnd5e(
      sheet({
        level: 8,
        isMulticlass: true,
        multiclasses: [mc('Wizard', 3), mc('wizard', 2)],
      }),
    );
    expect(issues).toEqual([
      {
        path: 'multiclasses.1.class',
        message: 'Duplicate class "wizard"',
      },
    ]);
  });

  it('приостановленный мультикласс (все ветки отключены) валиден', () => {
    // Опыт опустил уровень ниже суммы веток — флаги снимаются, но записи
    // остаются, чтобы вернуть их при повышении уровня. Лист должен
    // сохраняться, иначе введённый XP теряется.
    expect(
      validateDnd5e(
        sheet({
          level: 2,
          isMulticlass: true,
          multiclasses: [mc('Rogue', 2, true), mc('Wizard', 1, true)],
        }),
      ),
    ).toEqual([]);
  });

  it('корректный мультикласс проходит, отключённая ветка не мешает', () => {
    expect(
      validateDnd5e(
        sheet({
          level: 8,
          isMulticlass: true,
          multiclasses: [
            mc('Wizard', 3),
            mc('Rogue', 2),
            mc('Wizard', 1, true),
          ],
        }),
      ),
    ).toEqual([]);
  });
});
