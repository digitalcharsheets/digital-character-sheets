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

import { formatPartyArchivedDate, formatPartySessionDate } from './format';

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
 *
 * Поверхность — приподнятая (`data-card-surface="raised"`): `--card` на фоне
 * страницы читался как плоская полоса. Акцент редакции включается только
 * флагом, который считает страница (`gameThemeEnabled` + админские
 * `edition.useHostTheme`): без него карточка остаётся нейтральной.
 *
 * В архиве та же карточка приглушена (`data-card-surface="muted"`): стол уже
 * не рабочий, и подсвечивать его как активный нельзя. Признак архива берём из
 * `party.archivedAt` — сервер отдаёт его в `PartyView`; дата архивации
 * заменяет строку последней сессии, которая в архиве ничего не значит.
 */
export function PartyCard({
  party,
  actions,
  accent = false,
  surface = 'raised',
  showOpenHint = true,
}: {
  party: PartyView;
  /** Действия карточки (приглашение, восстановление, удаление). */
  actions?: ReactNode;
  /**
   * Красить карточку акцентом редакции: тонкая полоса слева в
   * `--card-accent` (его объявляет `gameAccentCss` на `data-card-accent`).
   * `false` — админ включил «стили ядра», игрок отказался от оформления игр
   * или флаги редакций ещё не загружены.
   */
  accent?: boolean;
  /**
   * Поверхность карточки: `raised` — рабочий список, `muted` — архив.
   * Режим задаёт страница, цвет берётся из токенов (`--card-raised`/`--muted`).
   */
  surface?: 'raised' | 'muted';
  /**
   * Подсказка «Открыть стол →» внизу карточки. В архиве её убираем: там
   * действие живёт в кнопках роли, а «открыть рабочий стол» вводит в
   * заблуждение — карточка ведёт в режим только для чтения.
   */
  showOpenHint?: boolean;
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
      data-card-surface={surface}
      data-card-accent={accent ? party.systemId : undefined}
      className={cn(
        'bg-card group relative flex h-full min-w-0 flex-col rounded-lg border p-4 transition-colors',
        'hover:border-primary focus-within:ring-ring focus-within:ring-2',
        accent && 'border-l-4 border-l-[hsl(var(--card-accent))]',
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
        {party.archivedAt ? (
          <p
            className="text-muted-foreground mt-1 text-sm"
            data-testid="party-archived-at"
          >
            {t('common.partyArchivedAt', {
              date: formatPartyArchivedDate(party.archivedAt, language),
            })}
          </p>
        ) : (
          <p className="text-muted-foreground mt-1 text-sm">
            {t('parties.lastSession')}: {sessionLabel}
          </p>
        )}

        <div
          className={cn(
            'mt-auto flex items-end gap-2 pt-3',
            showOpenHint ? 'justify-between' : 'justify-end',
          )}
        >
          {showOpenHint && (
            /* На карточке `text-primary` в тёмной теме не дотягивает до 4.5:1
               (синий на почти чёрном); мягкий primary-foreground читается во
               всех трёх темах и остаётся акцентным. */
            <span className="text-primary-soft-foreground text-sm font-semibold">
              {t('dashboard.openTable')} →
            </span>
          )}
          {actions && (
            <div
              className={cn('pointer-events-auto', !showOpenHint && 'w-full')}
            >
              {actions}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
