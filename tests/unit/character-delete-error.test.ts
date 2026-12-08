import { describe, expect, it } from 'vitest';

import { characterDeleteFailure } from '@/lib/character-delete-error';

describe('characterDeleteFailure', () => {
  it('404 и reason not_found — листа уже нет', () => {
    expect(characterDeleteFailure(404, undefined)).toEqual({ kind: 'gone' });
    expect(characterDeleteFailure(500, 'not_found')).toEqual({ kind: 'gone' });
  });

  it('401 и reason unauthorized — нужен повторный вход', () => {
    expect(characterDeleteFailure(401, undefined)).toEqual({
      kind: 'session',
    });
    expect(characterDeleteFailure(500, 'unauthorized')).toEqual({
      kind: 'session',
    });
  });

  it('остальные отказы дают общий текст про корзину', () => {
    expect(characterDeleteFailure(500, undefined)).toEqual({
      kind: 'error',
      messageKey: 'common.trashFailed',
    });
    expect(characterDeleteFailure(400, 'invalid_id')).toEqual({
      kind: 'error',
      messageKey: 'common.trashFailed',
    });
  });
});
