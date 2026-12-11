import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TABLE_TAB,
  parseTableTab,
  resolveTableTab,
} from '@/lib/parties/table-tab';

/**
 * Разбор вкладки стола. Deep link с опечаткой не должен показывать пустой
 * экран: неизвестное значение — обзор. Игрок не получает вкладку заметок
 * мастера даже прямой ссылкой.
 */
const ALL_TABS = [
  'overview',
  'characters',
  'notes',
  'handouts',
  'journal',
  'scenes',
  'members',
  'settings',
] as const;

describe('parseTableTab', () => {
  it('знает все вкладки', () => {
    for (const tab of ALL_TABS) expect(parseTableTab(tab)).toBe(tab);
  });

  it('неизвестное, пустое и не-строки — обзор', () => {
    expect(parseTableTab(undefined)).toBe(DEFAULT_TABLE_TAB);
    expect(parseTableTab(null)).toBe(DEFAULT_TABLE_TAB);
    expect(parseTableTab('')).toBe(DEFAULT_TABLE_TAB);
    expect(parseTableTab('journal ')).toBe(DEFAULT_TABLE_TAB);
    expect(parseTableTab('Journal')).toBe(DEFAULT_TABLE_TAB);
    expect(parseTableTab('__proto__')).toBe(DEFAULT_TABLE_TAB);
    expect(DEFAULT_TABLE_TAB).toBe('overview');
  });
});

describe('resolveTableTab', () => {
  it('мастеру доступны все вкладки', () => {
    for (const tab of ALL_TABS) expect(resolveTableTab(tab, true)).toBe(tab);
  });

  it('игроку — все, кроме заметок, сцен и настроек', () => {
    expect(resolveTableTab('notes', false)).toBe('overview');
    expect(resolveTableTab('scenes', false)).toBe('overview');
    expect(resolveTableTab('settings', false)).toBe('overview');
    for (const tab of ALL_TABS.filter(
      (tab) => tab !== 'notes' && tab !== 'scenes' && tab !== 'settings',
    )) {
      expect(resolveTableTab(tab, false)).toBe(tab);
    }
  });

  it('неизвестное значение откатывается на обзор в обеих ролях', () => {
    expect(resolveTableTab('nope', true)).toBe('overview');
    expect(resolveTableTab('nope', false)).toBe('overview');
    expect(resolveTableTab(undefined, false)).toBe('overview');
  });
});
