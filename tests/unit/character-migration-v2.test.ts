import { describe, expect, it } from 'vitest';

import { getGamePlugin } from '@/games/registry';
import { normalizeCharacterRecord } from '@/lib/characters';

import { hasPlugin, makeCharacter } from '@tests/support';

/**
 * ─── LANDMARK: CHARACTER BASELINE TESTS ───────────────────────────────────
 * Baseline-правила нормализации листа:
 *   • `systemId` — единственный дискриминант: старые `gameSystem`/`edition` не
 *     угадываются и не переписываются;
 *   • поддерживается только текущая версия схемы: старые и будущие листы
 *     возвращаются как есть с issue;
 *   • текущий лист нормализуется идемпотентно, `schemaVersion` не меняется.
 *
 * Редакционные сценарии помечены `runIf`: если редакцию удалили из сборки,
 * они пропускаются, а не валят host-слой.
 */

function normalize(raw: Record<string, unknown>) {
  return normalizeCharacterRecord(raw);
}

const EXPECTED_BASELINE: Readonly<Record<string, number>> = {
  dnd5e: 4,
  dh1: 11,
  dh2: 9,
};

describe('baseline: версии листов', () => {
  it('текущие версии редакций — новые baseline-минимумы', () => {
    for (const [id, version] of Object.entries(EXPECTED_BASELINE)) {
      if (!hasPlugin(id)) continue;
      expect(getGamePlugin(id)?.manifest.schemaVersion, id).toBe(version);
      expect(getGamePlugin(id)?.manifest.migrations, id).toEqual([]);
    }
  });
});

describe('baseline: текущий лист', () => {
  it.each(Object.keys(EXPECTED_BASELINE).map((id) => [id] as const))(
    '%s: текущая версия нормализуется идемпотентно',
    (id) => {
      if (!hasPlugin(id)) return;
      const raw = makeCharacter(id, { id: `${id}-current` });
      const first = normalize(raw as Record<string, unknown>);
      expect(first.supported).toBe(true);
      expect(first.issues).toEqual([]);

      const second = normalize(
        first.character as unknown as Record<string, unknown>,
      );
      expect(second.changed).toBe(false);
      expect(second.character.schemaVersion).toBe(
        getGamePlugin(id)?.manifest.schemaVersion,
      );
    },
  );
});

describe('baseline: отказ старым и будущим версиям', () => {
  it.each([['dnd5e'], ['dh1'], ['dh2']] as const)(
    '%s: старая версия не нормализуется',
    (id) => {
      if (!hasPlugin(id)) return;
      const current = getGamePlugin(id)?.manifest.schemaVersion ?? 1;
      const old = makeCharacter(id, {
        id: `${id}-old`,
        schemaVersion: current - 1,
      });
      const result = normalize(old as Record<string, unknown>);
      expect(result.supported).toBe(false);
      expect(result.changed).toBe(false);
      expect(result.issues.join(' ')).toContain('ниже минимальной');
      expect(
        (result.character as unknown as Record<string, unknown>).schemaVersion,
      ).toBe(current - 1);
    },
  );

  it('файл новее поддерживаемой версии не трогаем', () => {
    const id = 'dnd5e';
    if (!hasPlugin(id)) return;
    const current = getGamePlugin(id)?.manifest.schemaVersion ?? 1;
    const newer = current + 1;
    const raw = makeCharacter(id, { schemaVersion: newer });
    const result = normalize(raw as Record<string, unknown>);
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('новее поддерживаемой');
    expect(result.character.schemaVersion).toBe(newer);
  });
});

describe('baseline: systemId — единственный дискриминант', () => {
  it('лист без systemId не угадывается по gameSystem/edition', () => {
    const result = normalize({
      id: 'x',
      name: 'X',
      gameSystem: 'Unknown',
      edition: '1st',
      schemaVersion: 4,
    });
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('нет systemId');
    expect(
      (result.character as unknown as Record<string, unknown>).systemId,
    ).toBeUndefined();
  });

  it('неизвестный systemId не подменяется старыми полями', () => {
    const result = normalize({
      id: 'x',
      name: 'X',
      systemId: 'missing-plugin',
      gameSystem: 'Unknown',
      schemaVersion: 4,
    });
    expect(result.supported).toBe(false);
    expect(result.changed).toBe(false);
    expect(result.issues.join(' ')).toContain('не установлен');
  });
});
