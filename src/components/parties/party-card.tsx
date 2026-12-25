// src/components/parties/party-card.tsx
'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';

import { Crown, UserRound } from 'lucide-react';

import { EditionBadge } from '@/components/edition-badge';
import { EntityCard } from '@/components/entity-card';
import { Badge } from '@/components/ui/badge';
import { useTranslation } from '@/context/language-context';
import { getGameDefinition } from '@/games/games';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import type { PartyRole } from '@/lib/parties/shared';
import { tablePath } from '@/lib/routes';
import { cn } from '@/lib/utils';

import { formatPartyArchivedDate, formatPartySessionDate } from './format';

/** Поля стола, которых достаточно карточке; полный `PartyView` ей не нужен. */
export interface PartyCardData {
  id: string;
  name: string;
  systemId: string;
  role: PartyRole;
  archivedAt: string | null;
  memberCount: number;
  grantCount: number;
  lastSessionAt: string | null;
}

/**
 * ─── LANDMARK: PARTY CARD ───────────────────────────────────────────────────
 * Карточка стола на дашборде и в `/tables`: роль спрашивающего, редакция,
 * состав и дата последней сессии. Рамка и слоты — общий `EntityCard`, поэтому
 * карточка стола и листа не расходятся по оболочке. Роль — свойство членства,
 * а не аккаунта, поэтому один и тот же пользователь видит «Мастер» на одном
 * столе и «Игрок» на другом.
 *
 * Ссылка растянута на карточку отдельным слоем (`absolute inset-0`), а не
 * оборачивает содержимое: у стола есть свои действия (приглашение, меню), и
 * вложенная кнопка внутри ссылки ломала бы фокус и Enter. Содержимое остаётся
 * `pointer-events-none`, чтобы клик по нему попадал в ссылку, а действия
 * возвращают себе `pointer-events-auto`. Отдельной подписи «Открыть стол»
 * нет: вся карточка уже ведёт на стол.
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
 * В корзине карточка та же, но `showLink` выключен (стола по адресу нет), а
 * `extraBadge`/`statusLine` показывают состояние и даты хранения.
 */
export function PartyCard({
  party,
  actions,
  accent = false,
  surface = 'raised',
  extraBadge,
  statusLine,
  showLink = true,
  titleClassName,
}: {
  party: PartyCardData;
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
  /** Дополнительный бейдж состояния (например, «В корзине»). */
  extraBadge?: ReactNode;
  /** Заменяет строку «архив/последняя сессия» (даты корзины). */
  statusLine?: ReactNode;
  /** Ссылка на стол; в корзине выключается — стола по адресу уже нет. */
  showLink?: boolean;
  /**
   * Доп. классы заголовка. На дашборде он ограничен одной строкой, чтобы
   * длинное название не меняло высоту ячейки и вкладки не «прыгали».
   */
  titleClassName?: string;
}) {
  const { t, tUnsafe, tPlural, language } = useTranslation();
  const manifest = getPluginManifest(party.systemId);
  const gameDefinition = manifest
    ? getGameDefinition(manifest.gameId)
    : undefined;
  const gameLabel = gameDefinition
    ? tUnsafe(gameDefinition.nameKey)
    : undefined;
  const editionLabel = manifest
    ? pluginEditionLabel(manifest, language, tUnsafe)
    : undefined;
  const isGm = party.role === 'gm';
  const roleLabel = isGm ? t('parties.roleGm') : t('parties.rolePlayer');
  const RoleIcon = isGm ? Crown : UserRound;
  const sessionLabel = party.lastSessionAt
    ? formatPartySessionDate(party.lastSessionAt, language)
    : t('parties.noSessions');
  const editionBadge =
    gameLabel || editionLabel ? (
      <EditionBadge
        game={gameLabel}
        edition={editionLabel}
        fallback={party.systemId}
        accent={accent}
        variant="secondary"
        className="w-fit text-xs"
      />
    ) : undefined;
  const metaClassName = 'text-muted-foreground mt-1 text-xs sm:text-sm';

  return (
    <EntityCard
      data-testid="party-card"
      data-party-id={party.id}
      surface={surface}
      accent={accent ? party.systemId : null}
      className="min-h-[234px] p-4"
      overlay={
        showLink ? (
          <Link
            href={tablePath(party.id)}
            aria-label={`${t('dashboard.openTable')}: ${party.name}`}
            className="absolute inset-0 rounded-lg focus-visible:outline-none"
          />
        ) : undefined
      }
      badges={
        <>
          <Badge variant={isGm ? 'default' : 'secondary'} className="gap-1">
            <RoleIcon aria-hidden className="h-3 w-3" />
            {roleLabel}
          </Badge>
          {party.archivedAt && (
            <Badge variant="secondary">{t('parties.archived')}</Badge>
          )}
          {extraBadge}
        </>
      }
      badgesClassName="mb-3"
      title={party.name}
      titleClassName={titleClassName}
      subtitle={editionBadge}
      description={
        <>
          {tPlural('parties.memberCount', party.memberCount)} ·{' '}
          {tPlural('parties.characterCount', party.grantCount)}
        </>
      }
      footerClassName={cn(
        'items-end justify-end gap-2 pt-3',
        showLink && 'pointer-events-none',
      )}
      footer={
        actions ? (
          <div
            className={cn(
              'pointer-events-auto',
              surface === 'muted' && 'w-full',
            )}
          >
            {actions}
          </div>
        ) : undefined
      }
    >
      {statusLine ? (
        <p className={metaClassName}>{statusLine}</p>
      ) : party.archivedAt ? (
        <p className={metaClassName} data-testid="party-archived-at">
          {t('common.partyArchivedAt', {
            date: formatPartyArchivedDate(party.archivedAt, language),
          })}
        </p>
      ) : (
        <p className={metaClassName}>
          {t('parties.lastSession')}: {sessionLabel}
        </p>
      )}
    </EntityCard>
  );
}
