// src/components/parties/dashboard-tables.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';

import { ArrowRight, Link2 } from 'lucide-react';

import { CreateCardTile } from '@/components/create-card-tile';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import type { PartyView } from '@/lib/parties/shared';
import { newTablePath, tablesPath } from '@/lib/routes';
import { cn } from '@/lib/utils';

import {
  selectDashboardTables,
  type DashboardTableFilter,
} from './dashboard-table-selection';
import { JoinByCodeDialog } from './join-by-code-dialog';
import { PartyCard } from './party-card';

/**
 * Сетка «Моих столов». На телефоне одна колонка и компактные плитки действий
 * (как у персонажей), а карточка стола сохраняет натуральные 234 px. С `md`
 * колонок две, с `lg` — три, и ячейки снова равны: `auto-rows` держит
 * минимум 234 px, чтобы переключение вкладок не меняло высоту секции.
 */
const TABLE_GRID_CLASS =
  'grid gap-3 md:auto-rows-[minmax(234px,auto)] md:grid-cols-2 lg:grid-cols-3';

/**
 * ─── LANDMARK: DASHBOARD TABLES ─────────────────────────────────────────────
 * Секция «Мои столы» над персонажами. Три вкладки задают ровно три ячейки:
 * последний стол и обе плитки действий, два последних своих стола и создание,
 * два последних чужих стола и присоединение. Остальное живёт на `/tables`,
 * куда ведёт «Все столы».
 *
 * Роль — членство в конкретном столе, поэтому вкладка не фиксирует роль
 * аккаунта. Плитки создания и входа по коду — тот же `CreateCardTile`, что и
 * остальные действия дашборда: одинаковая рамка, высота и hover. На телефоне
 * они компактные и без описания, с `md` — одной высоты с карточкой стола.
 */
export function DashboardTables({
  parties,
  isLoading,
  loadFailed,
  onRetry,
  accentedSystems,
}: {
  parties: PartyView[];
  isLoading: boolean;
  loadFailed: boolean;
  onRetry: () => void;
  /**
   * Системы видимых столов, которым страница разрешила акцент редакции
   * (флаги загружены, игрок включил оформление игр, админ не включил «стили
   * ядра»). Решение принимает страница: она же собирает общий `<style>`.
   */
  accentedSystems: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<DashboardTableFilter>('all');
  const [joinOpen, setJoinOpen] = useState(false);

  const gmCount = parties.filter((party) => party.role === 'gm').length;
  const playerCount = parties.length - gmCount;
  const { cards, showCreate, showJoin } = selectDashboardTables(
    parties,
    filter,
  );

  const filters: { id: DashboardTableFilter; label: string; count: number }[] =
    [
      { id: 'all', label: t('dashboard.filterAll'), count: parties.length },
      { id: 'gm', label: t('dashboard.filterGm'), count: gmCount },
      { id: 'player', label: t('dashboard.filterPlayer'), count: playerCount },
    ];

  return (
    <Card data-testid="dashboard-tables">
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle>{t('dashboard.tablesTitle')}</CardTitle>
          <CardDescription>{t('dashboard.tablesDescription')}</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link href={tablesPath()} data-testid="all-tables-link">
              {t('dashboard.allTables')}
              <ArrowRight aria-hidden className="ml-1 h-4 w-4" />
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {loadFailed ? (
          <div
            data-testid="tables-load-error"
            className="flex flex-col items-start gap-3 rounded-lg border p-4"
          >
            <p className="text-sm">{t('dashboard.tablesLoadError')}</p>
            <Button size="sm" variant="outline" onClick={onRetry}>
              {t('common.retry')}
            </Button>
          </div>
        ) : isLoading ? (
          <div className={TABLE_GRID_CLASS}>
            {[0, 1, 2].map((index) => (
              // Без `auto-rows` на телефоне `h-full` схлопывается в ноль:
              // минимум повторяет высоту карточки стола.
              <Skeleton
                key={index}
                className="h-full min-h-[234px] w-full rounded-lg"
              />
            ))}
          </div>
        ) : (
          <>
            <div
              className="mb-4 flex flex-wrap items-center gap-1"
              role="group"
              aria-label={t('dashboard.tablesTitle')}
            >
              {filters.map((item) => (
                // Button, а не голый элемент: высоты и фокус живут в ките, а
                // активное состояние — мягкий primary, как у бейджа роли.
                <Button
                  key={item.id}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                  data-testid={`tables-filter-${item.id}`}
                  className={cn(
                    'rounded-full',
                    filter === item.id
                      ? 'bg-primary-soft text-primary-soft-foreground hover:bg-primary-soft/80'
                      : 'text-muted-foreground',
                  )}
                >
                  {item.label} {item.count}
                </Button>
              ))}
            </div>
            {parties.length === 0 && (
              <div className="mb-4" data-testid="tables-empty">
                <p className="font-medium">{t('dashboard.tablesEmptyTitle')}</p>
                <p className="text-muted-foreground text-sm">
                  {t('dashboard.tablesEmptyDesc')}
                </p>
              </div>
            )}
            <div className={TABLE_GRID_CLASS}>
              {cards.map((party) => (
                <PartyCard
                  key={party.id}
                  party={party}
                  accent={accentedSystems.has(party.systemId)}
                  titleClassName="line-clamp-1"
                />
              ))}
              {showCreate && (
                <CreateCardTile
                  href={newTablePath()}
                  label={t('dashboard.createTableTitle')}
                  description={t('dashboard.createTableDesc')}
                  testId="create-table-tile"
                />
              )}
              {showJoin && (
                <CreateCardTile
                  icon={<Link2 aria-hidden className="h-5 w-5 md:h-8 md:w-8" />}
                  label={t('dashboard.joinTitle')}
                  description={t('dashboard.joinTileDesc')}
                  testId="join-table-tile"
                  onClick={() => setJoinOpen(true)}
                />
              )}
            </div>
          </>
        )}
      </CardContent>
      <JoinByCodeDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </Card>
  );
}
