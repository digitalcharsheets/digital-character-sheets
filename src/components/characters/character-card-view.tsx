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
 * Визуальная часть карточки листа: название, плашка редакции, подпись и
 * нижний ряд действий. Сюда не входят действия дашборда и слот `CardSummary`:
 * их передаёт оболочка. На главной это `CharacterCard`, в архиве и корзине —
 * та же вью, но с действиями восстановления и удаления.
 *
 * Карточка повторяет общий порядок `EntityCard`: верхние бейджи (архив/корзина),
 * название, редакция в `subtitle`, игровой статус в `description` и действия.
 * На главной ссылка-оверлей делает карточку целиком переходом к листу, поэтому
 * отдельной кнопки «Просмотр листа» нет; в архиве ссылки нет.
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
  overlay,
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
  /** Ссылка-оверлей на всю карточку; в архиве не передаётся. */
  overlay?: ReactNode;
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

  const editionBadge = (
    <EditionBadge
      game={gameLabel}
      edition={editionLabel}
      fallback={systemId ?? ''}
      accent={accent}
      variant={badgeVariant}
      className={isPhoneView ? 'system-badge w-fit text-xs' : undefined}
    />
  );
  const badges = extraBadge;
  const badgesClassName = extraBadge ? 'mb-3' : undefined;

  if (isPhoneView) {
    return (
      <EntityCard
        data-testid={testId}
        surface={surface}
        accent={accent ? systemId : null}
        dragHandle={dragHandle}
        overlay={overlay}
        className="compact-mobile-card min-h-[218px] overflow-hidden p-2"
        badgesClassName={badgesClassName}
        badges={badges}
        title={name}
        titleClassName="font-headline line-clamp-1 leading-none tracking-tight text-sm break-words sm:text-md"
        subtitle={editionBadge}
        description={summaryText}
        descriptionClassName="line-clamp-1 break-words"
        contentClassName="flex min-w-0 flex-1 flex-col justify-center pr-3 pl-10 sm:pr-4"
        footerClassName={cn(
          'actions-wrapper flex-wrap items-center justify-end gap-1 p-2 pt-2',
          dragHandle && 'pl-10',
        )}
        footer={resolvedActions}
      >
        {metaLine ? (
          <div className="text-muted-foreground mt-1 line-clamp-1 text-xs sm:text-sm">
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
      overlay={overlay}
      className="overflow-hidden"
      badgesClassName={badgesClassName}
      badges={badges}
      title={name}
      titleClassName="font-headline leading-none tracking-tight text-base break-words sm:text-lg"
      subtitle={editionBadge}
      description={summaryText}
      descriptionClassName="break-words"
      contentClassName="block flex-grow py-4 pr-4 pl-10"
      footerClassName={cn(
        'items-center justify-end gap-2 p-3 pt-0 sm:p-4',
        isDense && 'gap-1 p-2 pt-0',
      )}
      footer={resolvedActions}
    >
      {metaLine ? (
        <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs sm:text-sm">
          {metaLine}
        </div>
      ) : null}
    </EntityCard>
  );
}
