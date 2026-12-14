import { describe, expect, it } from 'vitest';

import { ifMatchHeaders } from '@/lib/character-freshness';
import { parseIfMatchHeader } from '@/lib/characters';
import { sceneIfMatch } from '@/lib/scene/save-body';
import {
  formatIfMatch,
  matchesIfMatch,
  parseIfMatch,
  readRevisionField,
  stampRevision,
  type IfMatch,
} from '@/lib/storage/shared';

/**
 * Один парсер и формат `If-Match` для листа, стола, грантов, документа и
 * сцены. Домены держат свои поля (`rev`, `grantsRev`), а заголовок разбирают
 * одинаково: сильный валидатор в кавычках, `*` и список через запятую.
 */

describe('parseIfMatch', () => {
  it('принимает сильный валидатор и список', () => {
    expect(parseIfMatch('"7"')).toEqual({ revs: [7] });
    expect(parseIfMatch('"7", "8"')).toEqual({ revs: [7, 8] });
    expect(parseIfMatch('  "0"  ')).toEqual({ revs: [0] });
  });

  it('принимает `*` только отдельным значением', () => {
    expect(parseIfMatch('*')).toEqual({ any: true });
    expect(parseIfMatch('*, "7"')).toBeNull();
  });

  it('отклоняет слабый валидатор, пустой и битый заголовок', () => {
    expect(parseIfMatch('W/"7"')).toBeNull();
    expect(parseIfMatch('')).toBeNull();
    expect(parseIfMatch('7')).toBeNull();
    expect(parseIfMatch('"-1"')).toBeNull();
    expect(parseIfMatch('"7" , garbage')).toBeNull();
  });
});

describe('formatIfMatch', () => {
  it('окружает версию кавычками и отдаёт `*` без версии', () => {
    expect(formatIfMatch(7)).toBe('"7"');
    expect(formatIfMatch(0)).toBe('"0"');
    expect(formatIfMatch(undefined)).toBe('*');
    expect(formatIfMatch(Number.NaN)).toBe('*');
    expect(formatIfMatch(7.9)).toBe('"7"');
    expect(formatIfMatch(-3)).toBe('"0"');
  });

  it('совпадает с прежними доменными форматтерами', () => {
    expect(sceneIfMatch(5)).toBe(formatIfMatch(5));
    expect(ifMatchHeaders(5)).toEqual({ 'If-Match': '"5"' });
    expect(ifMatchHeaders(undefined)).toEqual({ 'If-Match': '*' });
  });
});

describe('matchesIfMatch', () => {
  it('сверяет версию по `*` и по списку', () => {
    const any: IfMatch = { any: true };
    expect(matchesIfMatch(any, 3)).toBe(true);
    expect(matchesIfMatch({ revs: [3, 4] }, 4)).toBe(true);
    expect(matchesIfMatch({ revs: [3, 4] }, 5)).toBe(false);
  });
});

describe('readRevisionField и stampRevision', () => {
  it('читает только конечное неотрицательное целое', () => {
    expect(readRevisionField({ rev: 5 }, 'rev')).toBe(5);
    expect(readRevisionField({ rev: 0 }, 'rev')).toBe(0);
    expect(readRevisionField(null, 'rev')).toBe(0);
    expect(readRevisionField({ rev: '5' }, 'rev')).toBe(0);
    expect(readRevisionField({ rev: -2 }, 'rev')).toBe(0);
    expect(readRevisionField({ rev: 5.9 }, 'rev')).toBe(5);
    expect(readRevisionField({ grantsRev: 2 }, 'grantsRev')).toBe(2);
  });

  it('штампует +1, не меняя исходный объект', () => {
    const source = { id: 'p_1', rev: 4 };
    const stamped = stampRevision(source, 'rev');
    expect(stamped).toEqual({ id: 'p_1', rev: 5 });
    expect(source.rev).toBe(4);
    expect(stampRevision({ id: 'x', rev: 0 }, 'rev').rev).toBe(1);
  });

  it('старые имена из characters — тот же парсер', () => {
    expect(parseIfMatchHeader).toBe(parseIfMatch);
  });
});
