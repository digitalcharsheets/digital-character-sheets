/**
 * Фикстура переносимого стола: один валидный объект для round-trip и
 * импортных тестов. Общая, чтобы `format`, `import` и `portable-table` не
 * расходились в форме.
 */

import type { PortableTable } from '@/lib/portable-table';
import {
  DEFAULT_SHARE_PERMISSIONS,
  type SharePermissions,
} from '@/lib/share-permissions';

export const TEST_PERMISSIONS: SharePermissions = {
  ...DEFAULT_SHARE_PERMISSIONS,
};

export function makePortableTable(
  overrides: Partial<PortableTable> = {},
): PortableTable {
  return {
    name: 'Стол мастера',
    description: 'Кампания',
    systemId: 'test-system',
    settings: {
      playersSeeRoster: true,
      playersSeeOtherCharacters: false,
      playersSeeHandouts: true,
      playersSeeJournal: true,
      defaultGrant: {
        mode: 'sheet',
        permissions: { ...TEST_PERMISSIONS },
      },
    },
    grants: [
      {
        characterRef: 'char-a',
        mode: 'sheet',
        permissions: { ...TEST_PERMISSIONS },
        kind: 'pc',
        active: true,
        visibleToPlayers: false,
      },
    ],
    notes: [{ title: 'Подготовка', body: 'Секрет', kind: 'note', tag: 'prep' }],
    shared: [
      {
        title: 'Раздатка',
        body: 'Игрокам',
        kind: 'handout',
        visibility: 'all',
      },
    ],
    journal: [
      {
        title: 'Сессия 1',
        date: '2026-11-01',
        recap: 'Играли',
        attended: true,
        xp: 100,
      },
    ],
    // 5.1 пишет главы и локации всегда; пустые массивы — «структуры нет».
    chapters: [],
    locations: [],
    ...overrides,
  };
}
