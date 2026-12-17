'use client';

import type { ReactNode } from 'react';

import { EditionBadge } from '@/components/edition-badge';
import { EntityCard } from '@/components/entity-card';
import { useCharacterContext } from '@/context/character-context';
import { useTranslation } from '@/context/language-context';
import { getGameDefinition } from '@/games/games';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import type { CardBadgeVariant } from '@/games/types';
import { cn } from '@/lib/utils';

export interface CharacterCardLayout {
  isPhoneView: boolean;
  isDense: boolean;
}

type CharacterCardSlot =
  ReactNode | ((layout: CharacterCardLayout) => ReactNode);

/**
 * ─── LANDMARK: CHARACTER CARD VIEW ─────────────────────────────────────────
 * Визуальная часть карточки листа: бейдж редакции, название, подпись и
 * нижний ряд действий. Сюда не входят действия дашборда и слот `CardSummary`:
 * их передаёт оболочка. На главной это `CharacterCard`, в архиве и корзине —
 * та же вью, но с действиями восстановления и удаления.
 *
 * Поэтому макет карточки живёт в одном месте, а архивный лист не становится
 * отдельным упрощённым видом.
 */
export function CharacterCardView({
  testId = 'character-card',
  name,
  systemId,
  summaryText,
  badgeVariant = 'secondary',
  accent = false,
  surface = 'raised',
  dragHandle,
  cornerAction,
  actions,
  extraBadge,
  metaLine,
}: {
  testId?: string;
  name: string;
  systemId?: string | null;
  summaryText?: string;
  badgeVariant?: CardBadgeVariant;
  accent?: boolean;
  surface?: 'raised' | 'muted';
  dragHandle?: ReactNode;
  cornerAction?: CharacterCardSlot;
  actions: CharacterCardSlot;
  extraBadge?: ReactNode;
  metaLine?: ReactNode;
}) {
  const { language, tUnsafe } = useTranslation();
  const { isCompactView, isPhoneView } = useCharacterContext();
  const isDense = isCompactView && !isPhoneView;
  const layout: CharacterCardLayout = { isPhoneView, isDense };

  const resolveSlot = (slot: CharacterCardSlot | undefined): ReactNode =>
    typeof slot === 'function' ? slot(layout) : slot;

  const manifest = systemId ? getPluginManifest(systemId) : undefined;
  const gameDefinition = manifest
    ? getGameDefinition(manifest.gameId)
    : undefined;
  const gameLabel = gameDefinition
    ? tUnsafe(gameDefinition.nameKey)
    : undefined;
  const editionLabel = manifest
    ? pluginEditionLabel(manifest, language, tUnsafe)
    : undefined;
  const resolvedActions = resolveSlot(actions);
  const resolvedCornerAction = resolveSlot(cornerAction);

  const editionBadge = (
    <EditionBadge
      game={gameLabel}
      edition={editionLabel}
      fallback={systemId ?? ''}
      accent={accent}
      variant={badgeVariant}
      className={
        extraBadge
          ? isPhoneView
            ? 'system-badge w-fit text-xs'
            : undefined
          : isPhoneView
            ? 'system-badge mt-2 w-fit text-xs'
            : 'mb-2'
      }
    />
  );
  const badges = extraBadge ? (
    <>
      {editionBadge}
      {extraBadge}
    </>
  ) : (
    editionBadge
  );
  const badgesClassName = extraBadge
    ? isPhoneView
      ? 'mt-2'
      : 'mb-2'
    : 'contents';

  if (isPhoneView) {
    return (
      <EntityCard
        data-testid={testId}
        surface={surface}
        accent={accent ? systemId : null}
        dragHandle={dragHandle}
        className={cn(
          'compact-mobile-card overflow-hidden p-2 shadow-sm transition-shadow duration-300',
          'hover:shadow-primary/10 hover:shadow-lg',
        )}
        badgesClassName={badgesClassName}
        badges={badges}
        title={name}
        titleClassName="font-headline line-clamp-1 leading-none tracking-tight text-sm break-words sm:text-md"
        description={summaryText}
        descriptionClassName="mt-0.5 line-clamp-1 text-xs break-words"
        contentClassName="flex min-w-0 flex-1 flex-col justify-center pr-3 pl-10 sm:pr-4"
        footerClassName={cn(
          'actions-wrapper flex-wrap items-center justify-end gap-1 p-2 pt-2',
          dragHandle && 'pl-10',
        )}
        footer={resolvedActions}
      >
        {metaLine ? (
          <div className="text-muted-foreground mt-1 line-clamp-1 text-xs">
            {metaLine}
          </div>
        ) : null}
      </EntityCard>
    );
  }

  return (
    <EntityCard
      data-testid={testId}
      surface={surface}
      accent={accent ? systemId : null}
      dragHandle={dragHandle}
      className={cn(
        'overflow-hidden shadow-sm transition-shadow duration-300',
        'hover:shadow-primary/10 hover:shadow-lg',
      )}
      cornerAction={resolvedCornerAction}
      badgesClassName={badgesClassName}
      badges={badges}
      title={name}
      titleClassName="font-headline mb-1 leading-none tracking-tight text-base break-words sm:text-lg"
      description={summaryText}
      descriptionClassName="text-xs break-words sm:text-sm"
      contentClassName="block flex-grow py-4 pr-12 pl-10"
      footerClassName={cn(
        'items-center justify-between gap-2 p-3 pt-0 sm:p-4',
        isDense && 'gap-1 p-2 pt-0',
      )}
      footer={resolvedActions}
    >
      {metaLine ? (
        <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs">
          {metaLine}
        </div>
      ) : null}
    </EntityCard>
  );
}
