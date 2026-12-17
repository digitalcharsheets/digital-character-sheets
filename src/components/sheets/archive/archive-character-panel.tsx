'use client';

import { ArchiveRuleNote } from '@/components/archive/archive-rule-note';
import { ArchiveSection } from '@/components/archive/archive-section';
import { useTranslation } from '@/context/language-context';

import { ArchiveCharacterItem } from './archive-character-item';
import type { ArchiveEntry, CharacterTab } from './archive-model';

/**
 * Список листов выбранной вкладки. Рамка с заголовком и пояснением общая с
 * вкладкой столов; подсказка о сроке хранения — часть этой рамки, а не
 * отдельная строка над карточками.
 */
export function ArchiveCharacterPanel({
  tab,
  items,
  busyId,
  accentedSystems,
  onRestore,
  onTrash,
  onPurge,
}: {
  tab: CharacterTab;
  items: ArchiveEntry[];
  busyId: string | null;
  /** Системы листов, которым разрешён акцент редакции. */
  accentedSystems: ReadonlySet<string>;
  onRestore: (entry: ArchiveEntry) => Promise<void>;
  onTrash: (entry: ArchiveEntry) => Promise<void>;
  onPurge: (entry: ArchiveEntry) => Promise<void>;
}) {
  const { t } = useTranslation();

  return (
    <ArchiveSection
      testId={tab === 'archive' ? 'archive-characters' : 'trash-characters'}
      title={
        tab === 'archive'
          ? t('common.archiveCharactersTitle')
          : t('common.trashCharactersTitle')
      }
      description={
        tab === 'archive'
          ? t('common.archiveCharactersDesc')
          : t('common.trashCharactersDesc')
      }
      note={tab === 'archive' ? <ArchiveRuleNote subject="sheet" /> : undefined}
    >
      {items.length === 0 ? (
        <div data-testid="archive-empty">
          <p className="font-medium">
            {tab === 'archive'
              ? t('common.archiveEmpty')
              : t('common.trashEmpty')}
          </p>
          <p className="text-muted-foreground text-sm">
            {tab === 'archive'
              ? t('common.archiveEmptyDesc')
              : t('common.trashEmptyDesc')}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((entry) => (
            <ArchiveCharacterItem
              key={entry.id}
              entry={entry}
              tab={tab}
              busy={busyId === entry.id}
              accent={
                entry.systemId ? accentedSystems.has(entry.systemId) : false
              }
              onRestore={onRestore}
              onTrash={onTrash}
              onPurge={onPurge}
            />
          ))}
        </div>
      )}
    </ArchiveSection>
  );
}
