import { describe, expect, it } from 'vitest';

import {
  createDefaults,
  createDemo,
  exampleModule,
  migrateV1toV2,
} from '../../index';
import manifest from '../../plugin.json';
import { exampleCharacterSchema } from '../../schema';
import { uiSlots } from '../../ui';

/**
 * Минимальный собственный тест эталонной фикстуры. Он нужен не хосту, а
 * контракту `npm run test:plugin -- example`: команда обязана находить тесты
 * у плагина, а не падать на «не найден каталог». Копия фикстуры через
 * `plugins:scaffold` каталог `tests/` не переносит — у нового плагина свои
 * тесты в `src/games/<id>/tests/`.
 */
describe('фикстура-плагин: манифест и модуль', () => {
  it('манифест и модуль называют один id и gameId', () => {
    expect(exampleModule.id).toBe(manifest.id);
    expect(exampleModule.gameId).toBe(manifest.gameId);
  });

  it('дефолты проходят собственную схему', () => {
    const draft = createDefaults();
    expect(draft.rank).toBe('Novice');
    expect(draft.stats).toEqual({ might: 10, wits: 10 });
    expect(
      exampleCharacterSchema.safeParse({ ...draft, id: 'sheet-1' }).success,
    ).toBe(true);
  });

  it('демо отличается от дефолтов и тоже валидно', () => {
    const demo = createDemo();
    expect(demo.name).toBe('Example Hero');
    expect(demo.rank).toBe('Veteran');
    expect(
      exampleCharacterSchema.safeParse({ ...demo, id: 'sheet-2' }).success,
    ).toBe(true);
  });

  it('схема не пропускает характеристику вне 1..99', () => {
    const draft = createDefaults();
    expect(
      exampleCharacterSchema.safeParse({
        ...draft,
        id: 'sheet-3',
        stats: { ...draft.stats, might: 0 },
      }).success,
    ).toBe(false);
    expect(
      exampleCharacterSchema.safeParse({
        ...draft,
        id: 'sheet-3',
        stats: { ...draft.stats, might: 100 },
      }).success,
    ).toBe(false);
  });

  it('слоты модуля совпадают с манифестом', () => {
    expect(Object.keys(uiSlots).sort()).toEqual([...manifest.ui.slots].sort());
  });

  it('миграция 1 → 2 убирает дискриминант редакции', () => {
    const migrated = migrateV1toV2({ edition: 'example', name: 'Old' });
    expect(migrated).not.toHaveProperty('edition');
    expect(migrated.name).toBe('Old');
  });
});
