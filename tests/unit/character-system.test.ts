import { describe, expect, it } from 'vitest';

import {
  getCharacterModule,
  resolveCharacterSystemId,
  resolveSheetReadOnly,
  type CharacterSystemSource,
} from '@/games/character-system';
import { listGameModules, listGamePlugins } from '@/games/registry';

/**
 * ─── LANDMARK: CHARACTER SYSTEM RESOLUTION TESTS ──────────────────────────
 * `systemId` — единственный дискриминант листа: ядро не хардкодит имена игр и
 * не угадывает редакцию по старым полям. Неизвестный или отсутствующий
 * `systemId` означает `plugin_missing`: лист открывается только на чтение.
 *
 * Общие инварианты проверяются для каждого обнаруженного модуля; точные
 * значения редакции — в её собственном тесте.
 */

describe('разрешение systemId', () => {
  it('явный systemId разрешается только для установленного плагина', () => {
    for (const gameModule of listGameModules()) {
      expect(resolveCharacterSystemId({ systemId: gameModule.id })).toBe(
        gameModule.id,
      );
      expect(getCharacterModule({ systemId: gameModule.id })).toBe(gameModule);
    }
  });

  it('неизвестный systemId не подменяется ничем', () => {
    expect(
      resolveCharacterSystemId({ systemId: 'missing-plugin' }),
    ).toBeUndefined();
    expect(getCharacterModule({ systemId: 'missing-plugin' })).toBeUndefined();
  });

  it('старые поля gameSystem/edition не участвуют в разрешении', () => {
    const legacy = {
      gameSystem: 'Unknown',
      edition: '1st',
    } as unknown as CharacterSystemSource;
    expect(resolveCharacterSystemId(legacy)).toBeUndefined();
    expect(getCharacterModule(legacy)).toBeUndefined();
  });

  it('пустой источник не разрешается', () => {
    expect(resolveCharacterSystemId({})).toBeUndefined();
    expect(getCharacterModule({})).toBeUndefined();
    expect(
      resolveCharacterSystemId({
        id: 'x',
        name: 'X',
      } as unknown as CharacterSystemSource),
    ).toBeUndefined();
  });

  it('манифесты не объявляют legacy-алиасов', () => {
    for (const plugin of listGamePlugins()) {
      expect(
        (plugin.manifest as unknown as Record<string, unknown>).aliases,
        plugin.manifest.id,
      ).toBeUndefined();
    }
  });
});

describe('режим листа «только чтение»', () => {
  it('обычный лист — редактируемый', () => {
    for (const gameModule of listGameModules()) {
      expect(resolveSheetReadOnly({ systemId: gameModule.id }, [])).toEqual({
        readOnly: false,
        reason: null,
      });
    }
  });

  it('отключённый админом плагин — read-only c причиной disabled', () => {
    const detected = listGameModules();
    for (const gameModule of detected) {
      expect(
        resolveSheetReadOnly({ systemId: gameModule.id }, [gameModule.id]),
      ).toEqual({ readOnly: true, reason: 'disabled' });
    }
    // Выключение одной редакции не задевает другую.
    for (const disabled of detected) {
      for (const other of detected) {
        if (other.id === disabled.id) continue;
        expect(
          resolveSheetReadOnly({ systemId: other.id }, [disabled.id]).readOnly,
          `${disabled.id} → ${other.id}`,
        ).toBe(false);
      }
    }
  });

  it('плагин не установлен — read-only c причиной plugin_missing', () => {
    expect(resolveSheetReadOnly({ systemId: 'missing-plugin' }, [])).toEqual({
      readOnly: true,
      reason: 'plugin_missing',
    });
    expect(resolveSheetReadOnly({}, [])).toEqual({
      readOnly: true,
      reason: 'plugin_missing',
    });
  });
});
