'use client';

import {
  ArchiveCardActions,
  ArchiveDangerButton,
  ArchiveRestoreButton,
} from '@/components/archive/archive-card-actions';
import { CharacterCardView } from '@/components/characters/character-card-view';
import { DeleteCharacterDialog } from '@/components/characters/delete-character-dialog';
import { Badge } from '@/components/ui/badge';
import { useTranslation } from '@/context/language-context';
import { formatDateMedium } from '@/lib/utils';

import { type ArchiveEntry, type CharacterTab } from './archive-model';

/**
 * Карточка листа в архиве или корзине. Визуал — тот же `CharacterCardView`,
 * что на главной: бейдж редакции, название, подпись из `CardSummary` и
 * нижний ряд действий. Состояние добавляет бейдж «В архиве»/«В корзине» и
 * строку с датами; действия заменяются на восстановление и удаление.
 */
export function ArchiveCharacterItem({
  entry,
  tab,
  busy,
  accent,
  onRestore,
  onTrash,
  onPurge,
}: {
  entry: ArchiveEntry;
  tab: CharacterTab;
  /** Идёт запрос по этому листу — кнопки блокируются. */
  busy: boolean;
  /** Акцент редакции: тот же флаг, что у карточек на главной. */
  accent?: boolean;
  onRestore: (entry: ArchiveEntry) => Promise<void>;
  onTrash: (entry: ArchiveEntry) => Promise<void>;
  onPurge: (entry: ArchiveEntry) => Promise<void>;
}) {
  const { t, language } = useTranslation();

  const actions = (
    <ArchiveCardActions>
      <ArchiveRestoreButton
        kind={tab === 'archive' ? 'archive' : 'trash'}
        label={t('common.restore')}
        onClick={() => void onRestore(entry)}
        disabled={busy}
        testId={`restore-${entry.id}`}
      />
      {tab === 'trash' ? (
        <ArchiveDangerButton
          title={t('common.deleteForever')}
          onClick={() => void onPurge(entry)}
          disabled={busy}
          testId={`purge-${entry.id}`}
        />
      ) : (
        <DeleteCharacterDialog
          name={entry.name}
          onDelete={() => void onTrash(entry)}
          size="touch-icon"
          triggerTitle={t('common.moveToTrash')}
        />
      )}
    </ArchiveCardActions>
  );

  return (
    <CharacterCardView
      testId={`archive-item-${entry.id}`}
      name={entry.name}
      systemId={entry.systemId}
      summaryText={entry.cardSummary?.text}
      badgeVariant={entry.cardSummary?.badgeVariant}
      accent={accent}
      surface="muted"
      actions={actions}
      extraBadge={
        <Badge variant="secondary">
          {tab === 'archive'
            ? t('common.archiveBadge')
            : t('common.trashBadge')}
        </Badge>
      }
      metaLine={
        <>
          <span>
            {tab === 'archive' ? t('common.archivedAt') : t('common.deletedAt')}
            : {formatDateMedium(entry.archivedAt ?? entry.deletedAt, language)}
          </span>
          {tab === 'trash' && entry.expiresAt && (
            <span>
              {t('common.expiresAt')}:{' '}
              {formatDateMedium(entry.expiresAt, language)}
            </span>
          )}
        </>
      }
    />
  );
}
