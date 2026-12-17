// src/components/characters/character-card.tsx

'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';

import { Archive, FileDown, FileJson } from 'lucide-react';

import {
  CharacterCardView,
  type CharacterCardLayout,
} from '@/components/characters/character-card-view';
import { DeleteCharacterDialog } from '@/components/characters/delete-character-dialog';
import { Button } from '@/components/ui/button';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { resolveCharacterSystemId } from '@/games/character-system-meta';
import { useGameUiSlots } from '@/hooks/use-game-ui-slots';
import { characterPath } from '@/lib/routes';
import { type Character } from '@/lib/types';
import { cn } from '@/lib/utils';

type CharacterCardProps = {
  character: Character;
  /**
   * Ручка перетаскивания (drag-and-drop из дашборда). Карточка сама её не
   * создаёт: порядок и сенсоры живут в дашборде, а карточка только отводит
   * место слева, чтобы ручка не перекрывала бейдж и заголовок.
   */
  dragHandle?: ReactNode;
  /**
   * Красить карточку акцентом редакции: тонкая полоса слева и фон бейджа в
   * `--card-accent` (его объявляет `gameAccentCss` на `data-card-accent`).
   * `false` — админ включил «стили ядра» или у редакции нет темы.
   */
  accent?: boolean;
};

export function CharacterCard({
  character,
  dragHandle,
  accent = false,
}: CharacterCardProps) {
  const { t, tUnsafe } = useTranslation();
  const { archiveCharacter, deleteCharacter, toast } = useCharacterContext();

  const systemId = resolveCharacterSystemId(character);
  // Подпись и цвет бейджа — слот плагина; у ядра остаётся нейтральный
  // вариант, если слот не загрузился/не задан.
  const uiSlots = useGameUiSlots(systemId);
  const summary = uiSlots?.CardSummary?.(character, tUnsafe);

  const handleDelete = () => {
    deleteCharacter(character.id);
  };

  const handleExportJSON = async () => {
    const { DEFAULT_EXPORT_CONFIG, exportCharacterToJSON } =
      await import('@/lib/export-utils');
    const result = exportCharacterToJSON(character, DEFAULT_EXPORT_CONFIG);
    if (!result.success) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: result.error || t('io.exportFailed'),
      });
    }
  };

  const handleExportExcel = async () => {
    const { exportCharacterToExcel } = await import('@/lib/export-utils');
    const result = await exportCharacterToExcel(character, new Date(), tUnsafe);
    if (!result.success) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: result.error || t('io.exportFailed'),
      });
    }
  };

  const renderActions = ({ isPhoneView, isDense }: CharacterCardLayout) => {
    if (isPhoneView) {
      return (
        <>
          <Button asChild size="touch" className="min-w-0 basis-full px-3">
            <Link
              href={characterPath(character.id)}
              className="block w-full truncate text-center"
            >
              {t('common.viewSheet')}
            </Link>
          </Button>
          {/* Как на десктопе (ручка/архив в углу): архив — вторичное
              действие, поэтому ghost, а не такая же обводка, как у экспорта. */}
          <Button
            variant="ghost"
            size="touch-icon"
            className="shrink-0"
            onClick={() => archiveCharacter(character.id)}
            title={t('common.archiveCharacter')}
            aria-label={t('common.archiveCharacter')}
            data-testid="archive-character"
          >
            <Archive className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </Button>
          <Button
            variant="outline"
            size="touch-icon"
            className="shrink-0"
            onClick={handleExportJSON}
            title={t('io.exportJSON')}
            aria-label={t('io.exportJSON')}
            data-testid="export-json"
          >
            <FileJson className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </Button>
          <Button
            variant="outline"
            size="touch-icon"
            className="shrink-0"
            onClick={handleExportExcel}
            title={t('io.exportSheet')}
            aria-label={t('io.exportSheet')}
            data-testid="export-excel"
          >
            <FileDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </Button>
          <DeleteCharacterDialog
            name={character.name}
            onDelete={handleDelete}
            size="touch-icon"
          />
        </>
      );
    }

    return (
      <>
        <Button
          asChild
          size={isDense ? 'dense' : 'default'}
          className={cn('w-full text-xs sm:text-sm', isDense && 'px-2')}
        >
          <Link href={characterPath(character.id)}>
            {t('common.viewSheet')}
          </Link>
        </Button>
        <Button
          variant="outline"
          size={isDense ? 'dense-icon' : 'icon'}
          className="shrink-0"
          onClick={handleExportJSON}
          title={t('io.exportJSON')}
          aria-label={t('io.exportJSON')}
          data-testid="export-json"
        >
          <FileJson className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        </Button>
        <Button
          variant="outline"
          size={isDense ? 'dense-icon' : 'icon'}
          className="shrink-0"
          onClick={handleExportExcel}
          title={t('io.exportSheet')}
          aria-label={t('io.exportSheet')}
          data-testid="export-excel"
        >
          <FileDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        </Button>
        <DeleteCharacterDialog
          name={character.name}
          onDelete={handleDelete}
          size={isDense ? 'dense-icon' : 'icon'}
        />
      </>
    );
  };

  return (
    <CharacterCardView
      name={character.name}
      systemId={systemId}
      summaryText={summary?.text}
      badgeVariant={summary?.badgeVariant}
      accent={accent}
      dragHandle={dragHandle}
      cornerAction={({ isDense }) => (
        <Button
          variant="ghost"
          size={isDense ? 'dense-icon' : 'icon'}
          className="absolute top-2 right-2 z-10"
          onClick={() => archiveCharacter(character.id)}
          title={t('common.archiveCharacter')}
          aria-label={t('common.archiveCharacter')}
          data-testid="archive-character"
        >
          <Archive className="h-4 w-4" />
        </Button>
      )}
      actions={renderActions}
    />
  );
}
