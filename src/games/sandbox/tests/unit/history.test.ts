import { describe, expect, it } from 'vitest';

import {
  formatHistoryValue,
  resolveHistoryLabel,
} from '@/lib/characters/shared';

import { sandboxHistory } from '../../history';

/**
 * ─── LANDMARK: SANDBOX HISTORY TESTS ─────────────────────────────────────
 * История не должна показывать `purchases.kind = advance` или
 * «items · предмет · поле». Проверяется сборка подписи «коллекция · элемент ·
 * поле» и перевод кодов через `valueLabels` — то же, что видит игрок.
 */
const t = (key: string) => `«${key}»`;

describe('sandbox: история', () => {
  it('собирает подпись элемента коллекции', () => {
    const label = resolveHistoryLabel(
      {
        kind: 'changed',
        path: 'purchases',
        key: 'p1',
        label: 'Advance',
        field: 'cost',
        before: { value: 100 },
        after: { value: 125 },
      },
      sandboxHistory,
      t,
    );
    expect(label).toBe('«sandbox.purchases» · Advance · «sandbox.cost»');
  });

  it('переводит коды покупок и предметов', () => {
    expect(
      formatHistoryValue(
        { value: 'advance' },
        { config: sandboxHistory, path: 'purchases.kind', t },
      ),
    ).toBe('«sandbox.kindAdvance»');
    expect(
      formatHistoryValue(
        { value: 'lost' },
        { config: sandboxHistory, path: 'items.status', t },
      ),
    ).toBe('«sandbox.statusLost»');
  });
});
