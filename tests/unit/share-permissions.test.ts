import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SHARE_PERMISSIONS,
  isSharePermissions,
  normalizeSharePermissions,
  parseSharePermissions,
  parseSharePermissionsPatch,
  sharePermissionsEqual,
} from '@/lib/share-permissions';

describe('share permissions', () => {
  it('по умолчанию разрешает все необязательные разделы', () => {
    expect(DEFAULT_SHARE_PERMISSIONS).toEqual({
      notes: true,
      sheetNotes: true,
      backstory: true,
      quests: true,
    });
    expect(isSharePermissions(DEFAULT_SHARE_PERMISSIONS)).toBe(true);
  });

  it('parse принимает частичный объект и добивает отсутствующие ключи', () => {
    expect(parseSharePermissions({ notes: false })).toEqual({
      ...DEFAULT_SHARE_PERMISSIONS,
      notes: false,
    });
    expect(parseSharePermissions({})).toEqual(DEFAULT_SHARE_PERMISSIONS);
  });

  it('parse отвергает неизвестные ключи и не-булевы значения', () => {
    expect(parseSharePermissions({ secrets: true })).toBeNull();
    expect(parseSharePermissions({ notes: 'no' })).toBeNull();
    expect(parseSharePermissions(null)).toBeNull();
    expect(parseSharePermissions([])).toBeNull();
  });

  it('patch parse сохраняет только присланные ключи', () => {
    expect(parseSharePermissionsPatch({ notes: false })).toEqual({
      notes: false,
    });
    expect(parseSharePermissionsPatch({})).toEqual({});
    expect(parseSharePermissionsPatch({ secrets: true })).toBeNull();
    expect(parseSharePermissionsPatch({ notes: 1 })).toBeNull();
  });

  it('normalize не ломает ссылку из-за битого поля на диске', () => {
    expect(normalizeSharePermissions(undefined)).toEqual(
      DEFAULT_SHARE_PERMISSIONS,
    );
    expect(
      normalizeSharePermissions({ notes: false, quests: 'broken' }),
    ).toEqual({
      ...DEFAULT_SHARE_PERMISSIONS,
      notes: false,
    });
  });

  it('сравнение учитывает каждый ключ', () => {
    expect(
      sharePermissionsEqual(DEFAULT_SHARE_PERMISSIONS, {
        ...DEFAULT_SHARE_PERMISSIONS,
      }),
    ).toBe(true);
    expect(
      sharePermissionsEqual(DEFAULT_SHARE_PERMISSIONS, {
        ...DEFAULT_SHARE_PERMISSIONS,
        quests: false,
      }),
    ).toBe(false);
  });
});
