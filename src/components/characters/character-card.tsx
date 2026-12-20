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
import type { CharacterSummary } from '@/lib/characters/shared';
import { logConsole } from '@/lib/log';
import { characterPath } from '@/lib/routes';
import { type Character } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Полный лист по id для экспорта с карточки-сводки. `summaryMode`-карточка
 * несёт только карточные поля, поэтому перед выгрузкой читаем
 * `GET /api/characters/:id`; ошибка/404 — `null`, и карточка показывает тост,
 * а не выгружает обрезок.
 */
async function fetchFullCharacter(id: string): Promise<Character | null> {
  try {
    const res = await fetch(`/api/characters/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Character;
    if (!data || typeof data !== 'object' || typeof data.id !== 'string') {
      return null;
    }
    return data;
  } catch (error) {
    logConsole(
      'error',
      'client.character.export_load.failed',
      'Failed to load character for export:',
      error,
    );
    return null;
  }
}

type CharacterCardProps = {
  character: Character | CharacterSummary;
  /**
   * Карточка на дашборде получает summary-запись (`?view=summary`): подпись
   * `CardSummary` уже пришла с сервера с учётом языка, а полный лист нужен
   * только для экспорта — его карточка лениво догружает по id.
   */
  summaryMode?: boolean;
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
  summaryMode = false,
  dragHandle,
  accent = false,
}: CharacterCardProps) {
  const { t, tUnsafe } = useTranslation();
  const { archiveCharacter, deleteCharacter, toast } = useCharacterContext();

  const systemId = resolveCharacterSystemId({
    systemId: character.systemId ?? undefined,
  });
  // Подпись и цвет бейджа — слот плагина; у ядра остаётся нейтральный
  // вариант, если слот не загрузился/не задан. В summary-режиме готовая
  // подпись приходит с сервера (локализована языком запроса); если её нет
  // (например, в состоянии оказался полный лист), считаем слот на клиенте.
  const uiSlots = useGameUiSlots(systemId);
  const providedSummary = summaryMode
    ? (character as CharacterSummary).cardSummary
    : undefined;
  const summary =
    providedSummary !== undefined
      ? providedSummary
      : uiSlots?.CardSummary?.(character as Character, tUnsafe);

  const handleDelete = () => {
    deleteCharacter(character.id);
  };

  /**
   * Полный лист для экспорта. На дашборде в состоянии summary-запись, поэтому
   * перед выгрузкой лениво читаем `GET /api/characters/:id`; ошибка чтения —
   * тост, а не экспорт обрезка.
   */
  const characterForExport = async (): Promise<Character | null> => {
    if (!summaryMode) return character as Character;
    return fetchFullCharacter(character.id);
  };

  const handleExportJSON = async () => {
    const full = await characterForExport();
    if (!full) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('io.exportFailed'),
      });
      return;
    }
    const { DEFAULT_EXPORT_CONFIG, exportCharacterToJSON } =
      await import('@/lib/export-utils');
    const result = exportCharacterToJSON(full, DEFAULT_EXPORT_CONFIG);
    if (!result.success) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: result.error || t('io.exportFailed'),
      });
    }
  };

  const handleExportExcel = async () => {
    const full = await characterForExport();
    if (!full) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: t('io.exportFailed'),
      });
      return;
    }
    const { exportCharacterToExcel } = await import('@/lib/export-utils');
    const result = await exportCharacterToExcel(full, new Date(), tUnsafe);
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
