import { describe, expect, it } from 'vitest';

import { getGamePlugin } from '@/games/registry';
import {
  applyCharacterDerive,
  healCharacterDerive,
  isServerDeriveEnabled,
  SERVER_DERIVE_FLAG,
} from '@/lib/characters';

/**
 * ─── LANDMARK: SERVER DERIVE FLAG ─────────────────────────────────────────
 * Пересчёт производных на сервере — за флагом: включение меняет сохранённые
 * данные пользователей, поэтому он управляется явно; по умолчанию включён,
 * выключается только `0`/`false` (аварийный тормоз).
 */

/** Редакция для проверок: одна на файл, чтобы не плодить игровые упоминания. */
const SYSTEM_ID = 'dnd5e';

/** Текущая версия схемы редакции из манифеста: тест не знает её номера. */
function currentSchemaVersion(): number {
  const version = getGamePlugin(SYSTEM_ID)?.manifest.schemaVersion;
  if (typeof version !== 'number') {
    throw new Error(`Плагин ${SYSTEM_ID} не зарегистрирован`);
  }
  return version;
}

function dndSheet(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 'char-1',
    systemId: SYSTEM_ID,
    schemaVersion: currentSchemaVersion(),
    level: 5,
    proficiencyBonus: 99,
    stats: {
      strength: 20,
      dexterity: 10,
      constitution: 10,
      intelligence: 10,
      wisdom: 10,
      charisma: 10,
    },
    savingThrows: [
      { name: 'Strength', proficient: false, value: 0 },
      { name: 'Dexterity', proficient: true, value: 0 },
    ],
    skills: [
      {
        name: 'athletics',
        label: 'Athletics (Str)',
        proficient: false,
        expertise: false,
        value: 0,
      },
    ],
    ...overrides,
  };
}

describe('флаг серверного пересчёта', () => {
  it('по умолчанию включён: согласованность — норма', () => {
    expect(isServerDeriveEnabled({})).toBe(true);
    expect(isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: '1' })).toBe(true);
    expect(isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: 'true' })).toBe(true);
  });

  it('выключается только явными значениями', () => {
    expect(isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: '0' })).toBe(false);
    expect(isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: 'false' })).toBe(
      false,
    );
  });

  it('понимает off/no и пробелы/регистр: аварийный тормоз срабатывает', () => {
    for (const value of ['off', 'OFF', 'no', ' no ', 'false ', ' 0 ']) {
      expect(
        isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: value }),
        value,
      ).toBe(false);
    }
    for (const value of ['on', 'ON', 'yes', ' TRUE ', '']) {
      expect(
        isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: value }),
        value,
      ).toBe(true);
    }
  });

  it('мусорное значение не выключает пересчёт: безопасный дефолт', () => {
    // На старте такое значение отсекает validateRuntimeEnv; в рантайм-пути
    // (тесты, CLI) пересчёт остаётся включённым, чтобы не пропустить мусор.
    expect(isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: 'maybe' })).toBe(true);
    expect(isServerDeriveEnabled({ [SERVER_DERIVE_FLAG]: 'enabled' })).toBe(
      true,
    );
  });
});

describe('applyCharacterDerive', () => {
  it('при выключенном флаге возвращает документ как есть', () => {
    const input = dndSheet();
    const output = applyCharacterDerive(input, {
      env: { [SERVER_DERIVE_FLAG]: '0' },
    });
    expect(output.proficiencyBonus).toBe(99);
    expect(output).not.toBe(input);
  });

  it('по умолчанию пересчитывает производные', () => {
    const output = applyCharacterDerive(dndSheet(), { env: {} });
    expect(output.proficiencyBonus).toBe(3);
    const saves = output.savingThrows as { name: string; value: number }[];
    expect(saves.find((save) => save.name === 'Strength')?.value).toBe(5);
    expect(saves.find((save) => save.name === 'Dexterity')?.value).toBe(3);
    const skills = output.skills as { name: string; value: number }[];
    expect(skills.find((skill) => skill.name === 'athletics')?.value).toBe(5);
  });

  it('не трогает документ неизвестной редакции и не мутирует вход', () => {
    const unknown = dndSheet({ systemId: 'unknown-system' });
    const output = applyCharacterDerive(unknown, { env: {} });
    expect(output.proficiencyBonus).toBe(99);

    const input = dndSheet();
    const snapshot = JSON.stringify(input);
    applyCharacterDerive(input, { env: {} });
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it('неполный документ не ломает сохранение', () => {
    const partial = {
      id: 'char-2',
      systemId: SYSTEM_ID,
      name: 'Черновик',
    };
    expect(() => applyCharacterDerive(partial, { env: {} })).not.toThrow();
    expect(applyCharacterDerive(partial, { env: {} })).toEqual(partial);
  });
});

describe('healCharacterDerive', () => {
  it('догоняет только отставшие версии схемы', () => {
    const version = currentSchemaVersion();
    const stale = healCharacterDerive(
      dndSheet({ schemaVersion: version - 1 }),
      version - 1,
      { env: {} },
    );
    expect(stale.proficiencyBonus).toBe(3);

    // Текущую версию схемы редакции не пересчитываем.
    const current = healCharacterDerive(dndSheet(), version, { env: {} });
    expect(current.proficiencyBonus).toBe(99);
  });

  it('уважает выключенный флаг', () => {
    const staleVersion = currentSchemaVersion() - 1;
    const stale = healCharacterDerive(
      dndSheet({ schemaVersion: staleVersion }),
      staleVersion,
      { env: { [SERVER_DERIVE_FLAG]: '0' } },
    );
    expect(stale.proficiencyBonus).toBe(99);
  });
});
