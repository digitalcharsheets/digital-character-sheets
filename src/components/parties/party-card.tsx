// src/components/parties/party-card.tsx
'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';

import { Crown, UserRound } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { useTranslation } from '@/context/language-context';
import { getGameDefinition } from '@/games/games';
import { getGameModule } from '@/games/registry';
import type { SystemId } from '@/games/types';
import type { PartyView } from '@/lib/parties/types';
import { tablePath } from '@/lib/routes';
import { cn } from '@/lib/utils';

import { formatPartySessionDate } from './format';

/**
 * ─── LANDMARK: PARTY CARD ───────────────────────────────────────────────────
 * Карточка стола на дашборде и в `/tables`: роль спрашивающего, редакция,
 * состав и дата последней сессии. Роль — свойство членства, а не аккаунта,
 * поэтому один и тот же пользователь видит «Мастер» на одном столе и «Игрок»
 * на другом.
 *
 * Ссылка растянута на карточку отдельным слоем (`absolute inset-0`), а не
 * оборачивает содержимое: у стола есть свои действия (приглашение, меню), и
 * вложенная кнопка внутри ссылки ломала бы фокус и Enter. Содержимое остаётся
 * `pointer-events-none`, чтобы клик по нему попадал в ссылку, а действия
 * возвращают себе `pointer-events-auto`.
 */
export function PartyCard({
  party,
  actions,
}: {
  party: PartyView;
  /** Действия карточки (кнопка приглашения); на дашборде не нужны. */
  actions?: ReactNode;
}) {
  const { t, tUnsafe, tPlural, language } = useTranslation();
  const gameModule = getGameModule(party.systemId as SystemId);
  const gameDefinition = gameModule
    ? getGameDefinition(gameModule.gameId)
    : undefined;
  const gameLabel = gameDefinition
    ? tUnsafe(gameDefinition.nameKey)
    : undefined;
  const editionLabel = gameModule ? tUnsafe(gameModule.nameKey) : undefined;
  const isGm = party.role === 'gm';
  const roleLabel = isGm ? t('parties.roleGm') : t('parties.rolePlayer');
  const RoleIcon = isGm ? Crown : UserRound;
  const sessionLabel = party.lastSessionAt
    ? formatPartySessionDate(party.lastSessionAt, language)
    : t('parties.noSessions');

  return (
    <div
      data-testid="party-card"
      data-party-id={party.id}
      className={cn(
        'bg-card group relative flex h-full min-w-0 flex-col rounded-lg border p-4 transition-colors',
        'hover:border-primary focus-within:ring-ring focus-within:ring-2',
      )}
    >
      <Link
        href={tablePath(party.id)}
        aria-label={`${t('dashboard.openTable')}: ${party.name}`}
        className="absolute inset-0 rounded-lg focus-visible:outline-none"
      />

      <div className="pointer-events-none relative flex flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={isGm ? 'default' : 'secondary'} className="gap-1">
            <RoleIcon aria-hidden className="h-3 w-3" />
            {roleLabel}
          </Badge>
          {party.archivedAt && (
            <Badge variant="secondary">{t('parties.archived')}</Badge>
          )}
        </div>

        <h3 className="mt-3 text-base font-semibold break-words">
          {party.name}
        </h3>

        {(gameLabel || editionLabel) && (
          <div
            data-testid="party-edition"
            className="border-border mt-3 inline-flex w-fit max-w-full flex-col items-start rounded-lg border px-2.5 py-1 leading-tight"
          >
            {gameLabel && (
              <span className="text-11px font-semibold sm:text-xs">
                {gameLabel}
              </span>
            )}
            {editionLabel && (
              <span className="text-10px sm:text-11px font-normal">
                {editionLabel}
              </span>
            )}
          </div>
        )}

        <p className="text-muted-foreground mt-3 text-sm">
          {tPlural('parties.memberCount', party.memberCount)} ·{' '}
          {tPlural('parties.characterCount', party.grantCount)}
        </p>
        <p className="text-muted-foreground mt-1 text-sm">
          {t('parties.lastSession')}: {sessionLabel}
        </p>

        <div className="mt-auto flex items-end justify-between gap-2 pt-3">
          {/* На карточке `text-primary` в тёмной теме не дотягивает до 4.5:1
              (синий на почти чёрном); мягкий primary-foreground читается во
              всех трёх темах и остаётся акцентным. */}
          <span className="text-primary-soft-foreground text-sm font-semibold">
            {t('dashboard.openTable')} →
          </span>
          {actions && <div className="pointer-events-auto">{actions}</div>}
        </div>
      </div>
    </div>
  );
}
