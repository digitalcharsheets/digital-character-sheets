/**
 * Сообщения мультиокна: контракт `{ type, id?, rev? }` и отбрасывание мусора
 * из чужих/старых вкладок.
 */

import { describe, expect, it } from 'vitest';

import { parseCharacterChannelMessage } from '@/lib/freshness-channel';

describe('parseCharacterChannelMessage', () => {
  it('принимает список и лист с версией', () => {
    expect(parseCharacterChannelMessage({ type: 'list' })).toEqual({
      type: 'list',
    });
    expect(
      parseCharacterChannelMessage({ type: 'character', id: 'abc-1', rev: 4 }),
    ).toEqual({ type: 'character', id: 'abc-1', rev: 4 });
    expect(
      parseCharacterChannelMessage({ type: 'character', id: 'abc-1' }),
    ).toEqual({ type: 'character', id: 'abc-1' });
  });

  it('отбрасывает неизвестный тип, небезопасный id и мусор', () => {
    expect(parseCharacterChannelMessage(null)).toBeNull();
    expect(parseCharacterChannelMessage('list')).toBeNull();
    expect(parseCharacterChannelMessage({ type: 'other' })).toBeNull();
    expect(
      parseCharacterChannelMessage({ type: 'character', id: '../user' }),
    ).toBeNull();
    expect(
      parseCharacterChannelMessage({ type: 'character', id: '' }),
    ).toBeNull();
    expect(
      parseCharacterChannelMessage({ type: 'character', id: 'x'.repeat(65) }),
    ).toBeNull();
    expect(
      parseCharacterChannelMessage({ type: 'character', id: 7 }),
    ).toBeNull();
  });

  it('нечисловая версия просто опускается, а не портит сообщение', () => {
    expect(
      parseCharacterChannelMessage({
        type: 'character',
        id: 'abc',
        rev: '4',
      }),
    ).toEqual({ type: 'character', id: 'abc' });
    expect(
      parseCharacterChannelMessage({
        type: 'character',
        id: 'abc',
        rev: Number.POSITIVE_INFINITY,
      }),
    ).toEqual({ type: 'character', id: 'abc' });
  });
});
