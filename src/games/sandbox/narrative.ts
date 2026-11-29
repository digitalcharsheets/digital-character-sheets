import type { NoteTab } from '@/games/shared/types';

/**
 * ─── LANDMARK: NOTE TABS ──────────────────────────────────────────────────
 * Вкладки заметок — данные листа, а не состояние экрана. Первая вкладка
 * остаётся полем `notes` (её видят экспорт и гостевая ссылка), остальные
 * живут в `noteTabs`, поэтому старые листы не меняют формат.
 *
 * Операции чистые: их вызывает секция, а тест проверяет, что добавление не
 * теряет существующие вкладки и что правка не подменяет id.
 */
function newTabId(existing: readonly NoteTab[]): string {
  let index = existing.length + 1;
  const used = new Set(existing.map((tab) => tab.id));
  while (used.has(`note-${index}`)) index += 1;
  return `note-${index}`;
}

export function addNoteTab(
  tabs: readonly NoteTab[] | undefined,
  title: string,
): NoteTab[] {
  const list = tabs ?? [];
  return [...list, { id: newTabId(list), title, body: '' }];
}

export function updateNoteTab(
  tabs: readonly NoteTab[] | undefined,
  id: string,
  patch: Partial<Omit<NoteTab, 'id'>>,
): NoteTab[] {
  return (tabs ?? []).map((tab) =>
    tab.id === id ? { ...tab, ...patch, id: tab.id } : tab,
  );
}
