import { describe, expect, it } from 'vitest';

import { toPortableCharacter } from '@/lib/character-portable';
import { buildBackupEnvelope } from '@/lib/export-shared';
import {
  EXPORT_EXCLUSIONS,
  EXPORT_FORMAT_VERSION,
  EXPORT_MANIFEST,
  manifestShapes,
  type ExportShape,
} from '@/lib/transfer/export-manifest';

import { makeCharacter } from '@tests/support/fixtures';
import { makePortableTable } from '@tests/support/table-fixtures';

/**
 * ─── LANDMARK: EXPORT COMPLETENESS ────────────────────────────────────────
 * Parity-гейт экспорта 4.1: манифест (`src/lib/transfer/export-manifest.ts`)
 * перечисляет сущности/поля, которые обязаны быть в файле, и явные исключения
 * (uid, участники, инвайты, токены, секреты). Тест собирает реалистичный
 * бэкап из фикстур и проверяет:
 *
 *   • обязательные ключи конверта/стола/сцены на месте;
 *   • новых ключей нет — иначе сущность попала в экспорт без записи в манифест
 *     (храповик полноты);
 *   • запрещённые ключи не встречаются нигде, даже рекурсивно;
 *   • формат остаётся 4.1.
 *
 * Отдельно проверяются импорт/архив/сцены: существующие тесты
 * `tests/unit/export/*` и `portable-table-scenes` не заменяются этим файлом.
 */

const CHARACTER = toPortableCharacter(
  makeCharacter('dnd5e') as Record<string, unknown>,
);

const SCENE = {
  name: 'Мост',
  grid: { cols: 24, rows: 16, unit: 'ft' as const, size: 5 },
  background: 'stone-dark' as const,
  primitives: [],
  tokens: [
    {
      id: 'tk_0123456789',
      kind: 'npc' as const,
      label: 'Страж',
      x: 1,
      y: 1,
      size: 1 as const,
      visible: true,
      showHp: false,
    },
  ],
  visibleToPlayers: true,
  folder: 'Акт 1',
};

const TABLE = makePortableTable({
  notes: [{ title: 'Заметка', body: 'текст', kind: 'note' as const }],
  shared: [{ title: 'Раздатка', body: 'текст', visibility: 'all' as const }],
  journal: [
    { title: 'Сессия 1', date: '2026-12-01', recap: 'итог', attended: true },
  ],
  scenes: [SCENE],
  activeSceneIndex: 0,
});

const BACKUP = buildBackupEnvelope({
  characters: [CHARACTER],
  archivedCharacters: [CHARACTER],
  tables: [TABLE],
});

function keysOf(value: unknown): string[] {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.keys(value as Record<string, unknown>)
    : [];
}

function shapeFor(id: string): ExportShape {
  const entry = EXPORT_MANIFEST.find((item) => item.id === id);
  if (!entry) throw new Error(`нет записи манифеста ${id}`);
  return entry.shape;
}

function assertKeysCovered(
  actual: readonly string[],
  shape: ExportShape,
  label: string,
) {
  const allowed = new Set([...shape.required, ...shape.optional]);
  const extra = actual.filter((key) => !allowed.has(key));
  expect(extra, `${label}: ключи вне манифеста`).toEqual([]);
  const missing = shape.required.filter((key) => !actual.includes(key));
  expect(missing, `${label}: обязательные ключи манифеста потеряны`).toEqual(
    [],
  );
}

function collectKeys(
  value: unknown,
  out: Set<string> = new Set(),
): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, out);
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(
      value as Record<string, unknown>,
    )) {
      out.add(key);
      collectKeys(item, out);
    }
  }
  return out;
}

describe('export 4.1: манифест и конверт', () => {
  it('формат не изменился', () => {
    expect(EXPORT_FORMAT_VERSION).toBe('4.1');
    expect(BACKUP.metadata.version).toBe(EXPORT_FORMAT_VERSION);
  });

  it('конверт бэкапа покрыт манифестом', () => {
    assertKeysCovered(keysOf(BACKUP), shapeFor('backup'), 'backup');
    assertKeysCovered(
      keysOf(BACKUP.metadata),
      shapeFor('backup.metadata'),
      'backup.metadata',
    );
    expect(BACKUP.characters).toHaveLength(1);
    expect(BACKUP.archivedCharacters).toHaveLength(1);
    expect(BACKUP.tables).toHaveLength(1);
  });

  it('лист содержит обязательные поля и не содержит служебных ключей', () => {
    assertKeysCovered(
      Object.keys(CHARACTER).filter((key) =>
        ['name', 'systemId', 'schemaVersion'].includes(key),
      ),
      shapeFor('character'),
      'character',
    );
    const keys = collectKeys(CHARACTER);
    for (const exclusion of EXPORT_EXCLUSIONS) {
      for (const forbidden of exclusion.forbiddenKeys) {
        expect(keys.has(forbidden), `${exclusion.id}: ${forbidden}`).toBe(
          false,
        );
      }
    }
  });
});

describe('export 4.1: стол, заметки, журнал и сцены', () => {
  it('переносимый стол покрыт манифестом', () => {
    const table = BACKUP.tables[0]!;
    assertKeysCovered(keysOf(table), shapeFor('table'), 'table');
    assertKeysCovered(
      keysOf(table.settings),
      shapeFor('table.settings'),
      'settings',
    );
    for (const grant of table.grants) {
      assertKeysCovered(keysOf(grant), shapeFor('table.grant'), 'grant');
    }
    for (const doc of table.notes ?? []) {
      assertKeysCovered(keysOf(doc), shapeFor('table.doc'), 'note');
    }
    for (const doc of table.shared ?? []) {
      assertKeysCovered(keysOf(doc), shapeFor('table.doc'), 'handout');
    }
    for (const session of table.journal ?? []) {
      assertKeysCovered(keysOf(session), shapeFor('table.session'), 'session');
    }
  });

  it('сцены и токены покрыты манифестом, memberId вырезан', () => {
    const scene = BACKUP.tables[0]!.scenes?.[0];
    expect(scene, 'в фикстуре есть сцена').toBeDefined();
    assertKeysCovered(keysOf(scene), shapeFor('table.scene'), 'scene');
    for (const token of scene!.tokens) {
      assertKeysCovered(
        keysOf(token),
        shapeFor('table.sceneToken'),
        'scene token',
      );
      expect(Object.keys(token)).not.toContain('memberId');
    }
    expect(BACKUP.tables[0]!.activeSceneIndex).toBe(0);
  });
});

describe('export 4.1: исключения и храповик', () => {
  it('запрещённые ключи не встречаются нигде в экспорте', () => {
    const keys = collectKeys(BACKUP);
    for (const exclusion of EXPORT_EXCLUSIONS) {
      for (const forbidden of exclusion.forbiddenKeys) {
        expect(
          keys.has(forbidden),
          `${exclusion.id}: ключ ${forbidden} попал в экспорт`,
        ).toBe(false);
      }
      expect(exclusion.reason.trim(), exclusion.id).toBeTruthy();
      expect(exclusion.policyRef.trim(), exclusion.id).toBeTruthy();
    }
  });

  it('храповик: у каждого документа манифеста есть хотя бы одна сущность', () => {
    for (const document of ['backup', 'table', 'character'] as const) {
      expect(manifestShapes(document).length, document).toBeGreaterThan(0);
    }
  });
});
