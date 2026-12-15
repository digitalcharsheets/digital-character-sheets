import { describe, expect, it } from 'vitest';

import { diffCharacterRecords } from '@/lib/characters';

/**
 * Подпись keyed-элемента коллекции: плагин объявляет поля в
 * `history.itemLabelFields` (`GameHistoryConfig`), а `diffCharacterRecords`
 * получает их для конкретного листа. Общие случаи diff — в
 * `history-diff.test.ts`, сценарий журнала конкретной редакции — в
 * `src/games/<id>/tests/unit/history-recording.test.ts`.
 */
describe('diffCharacterRecords: itemLabelFields', () => {
  it('берёт подпись элемента из полей, объявленных плагином', () => {
    const before = { experienceLog: [] as unknown[] };
    const after = {
      experienceLog: [
        {
          id: 'award:1797275266372',
          kind: 'award',
          ref: 'Конец партии',
          cost: 100,
          createdAt: '2026-12-14T19:07:46.000Z',
        },
      ],
    };

    const diff = diffCharacterRecords(before, after, {
      itemLabelFields: ['name', 'title', 'description', 'ref'],
    });

    expect(diff?.changes).toMatchObject([
      {
        kind: 'added',
        path: 'experienceLog',
        key: 'award:1797275266372',
        label: 'Конец партии',
      },
    ]);
  });

  it('без itemLabelFields сохраняет общий набор полей подписи', () => {
    const before = { experienceLog: [] as unknown[] };
    const after = {
      experienceLog: [
        {
          id: 'award:1797275266372',
          kind: 'award',
          label: 'Конец партии',
          cost: 100,
          createdAt: '2026-12-14T19:07:46.000Z',
        },
      ],
    };

    const diff = diffCharacterRecords(before, after);

    expect(diff?.changes).toMatchObject([
      {
        kind: 'added',
        path: 'experienceLog',
        key: 'award:1797275266372',
        label: 'Конец партии',
      },
    ]);
  });
});
