'use client';

import { useTranslation } from '@/context/language-context';

import { ArchiveCharacterItem } from './archive-character-item';
import type { ArchiveEntry, CharacterTab } from './archive-model';

/**
 * Список листов выбранной вкладки. Подсказка о сроке хранения стоит над
 * списком: она объясняет, почему у карточек есть дата удаления, до того как
 * пользователь начнёт читать сами карточки. Столы в корзине рисует страница
 * отдельным блоком — это другая система.
 */
export function ArchiveCharacterPanel({
  tab,
  items,
  busyId,
  onRestore,
  onTrash,
  onPurge,
}: {
  tab: CharacterTab;
  items: ArchiveEntry[];
  busyId: string | null;
  onRestore: (entry: ArchiveEntry) => Promise<void>;
  onTrash: (entry: ArchiveEntry) => Promise<void>;
  onPurge: (entry: ArchiveEntry) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-2">
      {tab === 'trash' && (
        <p className="text-muted-foreground text-xs">{t('common.trashHint')}</p>
      )}
      {items.map((entry) => (
        <ArchiveCharacterItem
          key={entry.id}
          entry={entry}
          tab={tab}
          busy={busyId === entry.id}
          onRestore={onRestore}
          onTrash={onTrash}
          onPurge={onPurge}
        />
      ))}
    </div>
  );
}
