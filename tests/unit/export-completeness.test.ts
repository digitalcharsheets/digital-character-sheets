import { describe, expect, it } from 'vitest';

import { generatedPlugins } from '@/games/registry.sync.generated';
import { LEGACY_EXPORT_FIELDS } from '@/lib/export-legacy';
import { buildBackupEnvelope } from '@/lib/export-shared';
import {
  buildCharacterExport,
  DEFAULT_EXPORT_CONFIG,
  filterCharacterForExport,
} from '@/lib/export-utils';
import {
  EXPORT_EXCLUSIONS,
  EXPORT_FORMAT_VERSION,
  EXPORT_MANIFEST,
  manifestShapes,
  type ExportShape,
} from '@/lib/transfer/export-manifest';

import { makeCharacter } from '@tests/support/fixtures';
import {
  makePortablePortal,
  makePortableTable,
} from '@tests/support/table-fixtures';

/**
 * ─── LANDMARK: EXPORT COMPLETENESS ────────────────────────────────────────
 * Parity-гейт экспорта 5.9: манифест (`src/lib/transfer/export-manifest.ts`)
 * перечисляет сущности/поля, которые обязаны быть в файле, и явные исключения
 * (uid, участники, инвайты, токены, секреты, поля прежних версий). Тест
 * собирает реалистичный бэкап и проверяет:
 *
 *   • обязательные ключи конверта/стола/сцены на месте;
 *   • новых ключей нет — иначе сущность попала в экспорт без записи в манифест
 *     (храповик полноты);
 *   • запрещённые ключи не встречаются нигде, даже рекурсивно;
 *   • формат остаётся 5.9, а legacy-поля (включая папку сцены) вырезаются из
 *     любого экспорта, включая fallback удалённого плагина.
 *
 * Отдельно проверяются импорт/архив/сцены: существующие тесты
 * `tests/unit/export/*` и `portable-table-scenes` не заменяются этим файлом.
 */

// Лист берём через реальный экспорт 5.9: манифест проверяет то, что уходит
// в файл, вместе со служебными и legacy-ключами.
const CHARACTER = buildCharacterExport(
  makeCharacter('dnd5e') as never,
  DEFAULT_EXPORT_CONFIG,
).character;

const SCENE = {
  name: 'Мост',
  grid: { cols: 24, rows: 16, unit: 'ft' as const, size: 5 },
  background: 'stone-dark' as const,
  texture: 'off' as const,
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
      groupId: 'grp_0000000009',
    },
  ],
  visibleToPlayers: true,
  chapterRef: 'chapter1',
};

const CHAPTER = { ref: 'chapter1', name: 'Акт 1', order: 0 };

const LOCATION = {
  ref: 'location1',
  chapterRef: CHAPTER.ref,
  name: 'Замок',
  order: 0,
  cols: 72,
  rows: 48,
  grid: { unit: 'ft' as const, size: 5 },
  background: 'stone-dark' as const,
  visibleToPlayers: false,
  scenes: [
    { sceneIndex: 1, x: 2, y: 3 },
    { sceneIndex: 2, x: 26, y: 3 },
  ],
};

/** Сцена в локации с переходом на соседнюю сцену той же локации (5.2). */
const PORTAL_SCENE = {
  ...SCENE,
  name: 'Зал 2',
  chapterRef: undefined,
  portals: [makePortablePortal({ x: 1.5 })],
};

const TABLE = makePortableTable({
  notes: [{ title: 'Заметка', body: 'текст', kind: 'note' as const }],
  shared: [{ title: 'Раздатка', body: 'текст', visibility: 'all' as const }],
  journal: [
    { title: 'Сессия 1', date: '2026-12-01', recap: 'итог', attended: true },
  ],
  chapters: [CHAPTER],
  locations: [LOCATION],
  scenes: [
    SCENE,
    { ...SCENE, name: 'Зал', chapterRef: undefined },
    PORTAL_SCENE,
  ],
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

describe('export 5.10: манифест и конверт', () => {
  it('формат 5.10', () => {
    expect(EXPORT_FORMAT_VERSION).toBe('5.10');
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

describe('export 5.9: стол, заметки, журнал и сцены', () => {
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
    expect(table.chapters).toHaveLength(1);
    for (const chapter of table.chapters) {
      assertKeysCovered(keysOf(chapter), shapeFor('table.chapter'), 'chapter');
    }
    expect(table.locations).toHaveLength(1);
    for (const location of table.locations) {
      assertKeysCovered(
        keysOf(location),
        shapeFor('table.location'),
        'location',
      );
      assertKeysCovered(
        keysOf(location.grid),
        shapeFor('table.locationGrid'),
        'location grid',
      );
      for (const placement of location.scenes) {
        assertKeysCovered(
          keysOf(placement),
          shapeFor('table.locationScene'),
          'location scene',
        );
      }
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
    expect(scene!.chapterRef).toBe('chapter1');
    expect(scene!.texture).toBe('off');
    expect(scene!.tokens[0].groupId).toBe('grp_0000000009');
    expect(JSON.stringify(scene)).toContain('"texture":"off"');
    expect(JSON.stringify(scene)).toContain('"groupId":"grp_0000000009"');
    // Папка сцены — legacy-поле 5.0; новая иерархия живёт в chapters/locations.
    expect(JSON.stringify(BACKUP)).not.toContain('"folder"');
  });

  it('переходы сцены покрыты манифестом: цель — индекс, без po_/sc_', () => {
    const table = BACKUP.tables[0]!;
    const withPortals = (table.scenes ?? []).filter(
      (scene) => scene.portals !== undefined,
    );
    expect(withPortals).toHaveLength(1);
    for (const scene of (table.scenes ?? []).filter(
      (item) => item.name === 'Зал 2',
    )) {
      for (const portal of scene.portals ?? []) {
        assertKeysCovered(keysOf(portal), shapeFor('table.portal'), 'portal');
      }
    }
    expect(withPortals[0]!.portals).toEqual([
      { targetSceneIndex: 1, x: 1.5, y: 2, label: 'Выход' },
    ]);
    const json = JSON.stringify(BACKUP);
    expect(json).not.toMatch(/"po_[0-9A-HJKMNP-TV-Z]{10}"/);
  });
});

describe('export 5.9: исключения и храповик', () => {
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

  it('манифест запрещает все legacy-поля экспорта', () => {
    const forbidden = new Set(
      EXPORT_EXCLUSIONS.flatMap((exclusion) => exclusion.forbiddenKeys),
    );
    for (const field of LEGACY_EXPORT_FIELDS) {
      expect(forbidden.has(field), `legacy-поле ${field}`).toBe(true);
    }
  });

  it('legacy-поля вырезаются из листа установленной редакции', () => {
    const legacy = {
      ...makeCharacter(generatedPlugins[0].manifest.id, {
        name: 'Наследие',
      }),
      gameSystem: 'Old System',
      advancedPath: 'A',
      alternatePath: 'B',
      migratedFrom: 'firestore',
      migratedAt: '2026-11-08T19:42:47Z',
      migratedFromUid: 'fb-user',
      originalFirebaseId: 'fb-1',
      'Document ID': 'users/x/characterSheets/y',
      _key: 'old',
      email: 'legacy@example.test',
    };
    const filtered = filterCharacterForExport(
      legacy as never,
      DEFAULT_EXPORT_CONFIG,
    );
    const keys = collectKeys(filtered);
    for (const field of LEGACY_EXPORT_FIELDS) {
      expect(keys.has(field), `legacy-поле ${field}`).toBe(false);
    }
    expect(filtered.name).toBe('Наследие');
    expect(filtered.systemId).toBe(generatedPlugins[0].manifest.id);
  });

  it('legacy-поля вырезаются и в fallback удалённого плагина', () => {
    const legacy = {
      systemId: 'removed-game',
      name: 'Осиротевший лист',
      notes: 'данные',
      gameSystem: 'Old System',
      advancedPath: 'A',
      alternatePath: 'B',
      migratedFrom: 'firestore',
      migratedFromUid: 'fb-user',
      originalFirebaseId: 'fb-1',
      'Document ID': 'doc',
      _key: 'old',
      email: 'legacy@example.test',
    };
    const filtered = filterCharacterForExport(legacy as never, {
      ...DEFAULT_EXPORT_CONFIG,
    });
    expect(filtered).toMatchObject({
      systemId: 'removed-game',
      name: 'Осиротевший лист',
      notes: 'данные',
    });
    for (const field of LEGACY_EXPORT_FIELDS) {
      expect(
        Object.prototype.hasOwnProperty.call(filtered, field),
        `legacy-поле ${field}`,
      ).toBe(false);
    }
  });

  it('храповик: у каждого документа манифеста есть хотя бы одна сущность', () => {
    for (const document of ['backup', 'table', 'character'] as const) {
      expect(manifestShapes(document).length, document).toBeGreaterThan(0);
    }
  });
});
