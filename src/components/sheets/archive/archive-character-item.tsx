'use client';

import { Trash2 } from 'lucide-react';

import {
  CharacterCardView,
  type CharacterCardLayout,
} from '@/components/characters/character-card-view';
import { DeleteCharacterDialog } from '@/components/characters/delete-character-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn, formatDateMedium } from '@/lib/utils';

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

  const renderActions = ({ isPhoneView, isDense }: CharacterCardLayout) => {
    const primarySize = isPhoneView ? 'touch' : isDense ? 'dense' : 'default';
    const iconSize = isPhoneView
      ? 'touch-icon'
      : isDense
        ? 'dense-icon'
        : 'icon';

    return (
      <>
        <Button
          type="button"
          size={primarySize}
          className={
            isPhoneView
              ? 'min-w-0 flex-1 px-3'
              : cn('w-full text-xs sm:text-sm', isDense && 'px-2')
          }
          onClick={() => void onRestore(entry)}
          disabled={busy}
          data-testid={`restore-${entry.id}`}
        >
          {t('common.restore')}
        </Button>
        {tab === 'trash' ? (
          <Button
            type="button"
            variant="destructive"
            size={iconSize}
            className="shrink-0"
            onClick={() => void onPurge(entry)}
            disabled={busy}
            title={t('common.deleteForever')}
            aria-label={t('common.deleteForever')}
            data-testid={`purge-${entry.id}`}
          >
            <Trash2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </Button>
        ) : (
          <DeleteCharacterDialog
            name={entry.name}
            onDelete={() => void onTrash(entry)}
            size={iconSize}
          />
        )}
      </>
    );
  };

  return (
    <CharacterCardView
      testId={`archive-item-${entry.id}`}
      name={entry.name}
      systemId={entry.systemId}
      summaryText={entry.cardSummary?.text}
      badgeVariant={entry.cardSummary?.badgeVariant}
      accent={accent}
      surface="muted"
      actions={renderActions}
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
