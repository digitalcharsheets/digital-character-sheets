// src/components/characters/character-card.tsx

'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';

import { Archive, FileDown, FileJson } from 'lucide-react';

import { DeleteCharacterDialog } from '@/components/characters/delete-character-dialog';
import { EditionBadge } from '@/components/edition-badge';
import { EntityCard } from '@/components/entity-card';
import { Button } from '@/components/ui/button';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { resolveCharacterSystemId } from '@/games/character-system-meta';
import { getGameDefinition } from '@/games/games';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import type { CardBadgeVariant } from '@/games/types';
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
  const { language, t, tUnsafe } = useTranslation();
  const {
    archiveCharacter,
    deleteCharacter,
    isCompactView,
    isPhoneView,
    toast,
  } = useCharacterContext();
  // Плотный вид на планшете и десктопе — это обычная карточка, но с более
  // тесным низом: пять колонок по 16rem не вмещают прежние 44-пиксельные
  // кнопки, и корзина уезжала за край (карточка режет overflow).
  const isDense = isCompactView && !isPhoneView;

  const systemId = resolveCharacterSystemId(character);
  const manifest = systemId ? getPluginManifest(systemId) : undefined;
  const gameDefinition = manifest
    ? getGameDefinition(manifest.gameId)
    : undefined;
  // Подпись и цвет бейджа — слот плагина (этап 3); у ядра остаётся
  // нейтральный вариант, если слот не загрузился/не задан.
  const uiSlots = useGameUiSlots(systemId);
  const summary = uiSlots?.CardSummary?.(character, tUnsafe);
  const summaryText = summary?.text ?? '';
  const badgeVariant: CardBadgeVariant = summary?.badgeVariant ?? 'secondary';
  // Бейдж «игра / редакция»: две строки, чтобы длинные названия не ломали
  // карточку; названия — из реестра и i18n, не из ядра.
  const gameLabel = gameDefinition
    ? tUnsafe(gameDefinition.nameKey)
    : undefined;
  const editionLabel = manifest
    ? pluginEditionLabel(manifest, language, tUnsafe)
    : undefined;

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

  if (isPhoneView) {
    return (
      <EntityCard
        data-testid="character-card"
        surface="raised"
        accent={accent ? systemId : null}
        dragHandle={dragHandle}
        className={cn(
          'compact-mobile-card overflow-hidden p-2 shadow-sm transition-shadow duration-300',
          'hover:shadow-primary/10 hover:shadow-lg',
        )}
        badgesClassName="contents"
        badges={
          <EditionBadge
            game={gameLabel}
            edition={editionLabel}
            fallback={character.systemId ?? ''}
            accent={accent}
            variant={badgeVariant}
            className="system-badge mt-2 w-fit text-xs"
          />
        }
        title={character.name}
        titleClassName="font-headline line-clamp-1 leading-none tracking-tight text-sm break-words sm:text-md"
        description={summaryText}
        descriptionClassName="mt-0.5 line-clamp-1 text-xs break-words"
        contentClassName="flex min-w-0 flex-1 flex-col justify-center pr-3 pl-10 sm:pr-4"
        footerClassName={cn(
          'actions-wrapper flex-wrap items-center justify-end gap-1 p-2 pt-2',
          dragHandle && 'pl-10',
        )}
        footer={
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
        }
      />
    );
  }

  return (
    <EntityCard
      data-testid="character-card"
      surface="raised"
      accent={accent ? systemId : null}
      dragHandle={dragHandle}
      className={cn(
        'overflow-hidden shadow-sm transition-shadow duration-300',
        'hover:shadow-primary/10 hover:shadow-lg',
      )}
      cornerAction={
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
      }
      badgesClassName="contents"
      badges={
        <EditionBadge
          game={gameLabel}
          edition={editionLabel}
          fallback={character.systemId ?? ''}
          accent={accent}
          variant={badgeVariant}
          className="mb-2"
        />
      }
      title={character.name}
      titleClassName="font-headline mb-1 leading-none tracking-tight text-base break-words sm:text-lg"
      description={summaryText}
      descriptionClassName="text-xs break-words sm:text-sm"
      contentClassName="block flex-grow py-4 pr-12 pl-10"
      footerClassName={cn(
        'items-center justify-between gap-2 p-3 pt-0 sm:p-4',
        isDense && 'gap-1 p-2 pt-0',
      )}
      footer={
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
      }
    />
  );
}
