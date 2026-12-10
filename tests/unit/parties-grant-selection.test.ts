import { describe, expect, it } from 'vitest';

import { buildMemberGrantsPayload } from '@/lib/parties/grant-selection';
import { DEFAULT_SHARE_PERMISSIONS } from '@/lib/share-permissions';

/**
 * Полный список грантов участника собирает диалог «Добавить персонажа».
 * Ошибка здесь сбрасывала бы `mode`/`permissions`, которые мастер уже выдал,
 * поэтому правило закреплено отдельно от React.
 */

const existing = [
  {
    characterId: 'char-a',
    mode: 'summary' as const,
    permissions: { ...DEFAULT_SHARE_PERMISSIONS, notes: false },
  },
];

describe('buildMemberGrantsPayload', () => {
  it('новый лист уходит без mode/permissions — сервер применит defaultGrant', () => {
    expect(buildMemberGrantsPayload(['char-b'], existing)).toEqual([
      { characterId: 'char-b' },
    ]);
  });

  it('сохраняет настройки уже выданного гранта', () => {
    expect(buildMemberGrantsPayload(['char-a'], existing)).toEqual([
      {
        characterId: 'char-a',
        mode: 'summary',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS, notes: false },
      },
    ]);
  });

  it('смешанный набор сохраняет порядок и не дублирует листы', () => {
    expect(
      buildMemberGrantsPayload(['char-b', 'char-a', 'char-b'], existing),
    ).toEqual([
      { characterId: 'char-b' },
      {
        characterId: 'char-a',
        mode: 'summary',
        permissions: { ...DEFAULT_SHARE_PERMISSIONS, notes: false },
      },
    ]);
  });

  it('пустой выбор даёт пустой список — так снимаются все гранты', () => {
    expect(buildMemberGrantsPayload([], existing)).toEqual([]);
  });
});
