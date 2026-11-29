import { describe, expect, it } from 'vitest';

import { addNoteTab, updateNoteTab } from '../../narrative';

/**
 * ─── LANDMARK: SANDBOX NOTE TABS TESTS ────────────────────────────────────
 * Вкладки — часть листа, поэтому операции чистые и проверяются без Sheet:
 * добавление не теряет существующие вкладки и не выдаёт занятый id, правка
 * не подменяет id и не трогает соседей.
 */
describe('sandbox: вкладки заметок', () => {
  it('добавляет вкладку и сохраняет существующие', () => {
    const tabs = addNoteTab(
      [{ id: 'note-2', title: 'Two', body: 'x' }],
      'Three',
    );
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toEqual({ id: 'note-2', title: 'Two', body: 'x' });
    expect(tabs[1]).toMatchObject({ title: 'Three', body: '' });
  });

  it('не переиспользует занятый id', () => {
    const tabs = addNoteTab([{ id: 'note-2', title: 'Two', body: '' }], 'Next');
    expect(tabs[1].id).not.toBe('note-2');
  });

  it('меняет только выбранную вкладку и не подменяет id', () => {
    const tabs = [
      { id: 'note-2', title: 'Two', body: 'a' },
      { id: 'note-3', title: 'Three', body: 'b' },
    ];
    const updated = updateNoteTab(tabs, 'note-3', {
      body: 'next',
      id: 'hacked',
    } as Partial<{ body: string; id: string }>);
    expect(updated[0]).toBe(tabs[0]);
    expect(updated[1]).toEqual({ id: 'note-3', title: 'Three', body: 'next' });
  });

  it('неизвестный id не меняет список', () => {
    const tabs = [{ id: 'note-2', title: 'Two', body: '' }];
    expect(updateNoteTab(tabs, 'missing', { body: 'x' })).toEqual(tabs);
    expect(updateNoteTab(undefined, 'missing', { body: 'x' })).toEqual([]);
  });
});
