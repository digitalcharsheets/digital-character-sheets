/**
 * Клиентская свежесть: заголовки условных запросов и правило «не откатывать
 * показанную версию листа более старым ответом».
 */

import { describe, expect, it } from 'vitest';

import {
  ifMatchHeaders,
  ifNoneMatchHeaders,
  mergeServerCharacters,
  shouldApplyServerCharacter,
} from '@/lib/character-freshness';
import type { Character } from '@/lib/types';

function sheet(id: string, rev: number | undefined, name = id): Character {
  return { id, name, ...(rev === undefined ? {} : { rev }) } as Character;
}

describe('ifNoneMatchHeaders', () => {
  it('без ETag заголовка нет, с ETag — есть', () => {
    expect(ifNoneMatchHeaders(null)).toEqual({});
    expect(ifNoneMatchHeaders(undefined)).toEqual({});
    expect(ifNoneMatchHeaders('"abc"')).toEqual({ 'If-None-Match': '"abc"' });
  });
});

describe('ifMatchHeaders', () => {
  it('ставит целую неотрицательную версию в кавычках', () => {
    expect(ifMatchHeaders(0)).toEqual({ 'If-Match': '"0"' });
    expect(ifMatchHeaders(7)).toEqual({ 'If-Match': '"7"' });
    expect(ifMatchHeaders(7.9)).toEqual({ 'If-Match': '"7"' });
    expect(ifMatchHeaders(-2)).toEqual({ 'If-Match': '"0"' });
  });

  it('без версии ставит `*`, но не оставляет запрос без заголовка', () => {
    expect(ifMatchHeaders(undefined)).toEqual({ 'If-Match': '*' });
    expect(ifMatchHeaders(Number.NaN)).toEqual({ 'If-Match': '*' });
  });
});

describe('shouldApplyServerCharacter', () => {
  it('применяет равную и более новую версию, отвергает старую', () => {
    expect(shouldApplyServerCharacter(sheet('a', 3), undefined)).toBe(true);
    expect(shouldApplyServerCharacter(sheet('a', 3), sheet('a', 3))).toBe(true);
    expect(shouldApplyServerCharacter(sheet('a', 4), sheet('a', 3))).toBe(true);
    expect(shouldApplyServerCharacter(sheet('a', 2), sheet('a', 3))).toBe(
      false,
    );
  });

  it('legacy-лист без rev (0) не откатывает версию 1', () => {
    expect(
      shouldApplyServerCharacter(sheet('a', undefined), sheet('a', 1)),
    ).toBe(false);
  });
});

describe('mergeServerCharacters', () => {
  it('оставляет локальную версию, если сервер прислал старую', () => {
    const local = [sheet('a', 3, 'Локальное имя'), sheet('b', 1)];
    const incoming = [sheet('a', 2, 'Старое имя'), sheet('b', 1)];

    const merged = mergeServerCharacters(incoming, local);

    expect(merged.map((item) => item.name)).toEqual(['Локальное имя', 'b']);
  });

  it('берёт новую версию и убирает удалённый на сервере лист', () => {
    const local = [sheet('a', 2, 'Старое'), sheet('gone', 1)];
    const incoming = [sheet('a', 3, 'Новое')];

    const merged = mergeServerCharacters(incoming, local);

    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe('Новое');
    expect(merged[0].rev).toBe(3);
  });
});
