// src/components/parties/dashboard-tables.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';

import { ArrowRight, Link2, PlusCircle } from 'lucide-react';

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
import type { PartyView } from '@/lib/parties/types';
import { newTablePath, tablesPath } from '@/lib/routes';
import { cn } from '@/lib/utils';

import { JoinByCodeDialog } from './join-by-code-dialog';
import { PartyCard } from './party-card';

type RoleFilter = 'all' | 'gm' | 'player';

/** Сколько карточек показывать на дашборде: остальное — в «Все столы». */
const DASHBOARD_TABLES_LIMIT = 3;

/**
 * ─── LANDMARK: DASHBOARD TABLES ─────────────────────────────────────────────
 * Секция «Мои столы» над персонажами. Карточки последних столов, фильтр
 * «Все / Веду / Играю» и две дороги в пустой стол: создать или вступить по
 * коду. Роль — членство в конкретном столе, поэтому фильтр не прячет вторую
 * дорогу и не фиксирует роль аккаунта.
 *
 * Пустое состояние компактное: без карточек-заглушек во всю ширину, иначе
 * дашборд нового игрока состоит из двух огромных пустот.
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
  const [filter, setFilter] = useState<RoleFilter>('all');
  const [joinOpen, setJoinOpen] = useState(false);

  const gmCount = parties.filter((party) => party.role === 'gm').length;
  const playerCount = parties.length - gmCount;
  const visible = parties.filter(
    (party) => filter === 'all' || party.role === filter,
  );
  const cards = visible.slice(0, DASHBOARD_TABLES_LIMIT);
  const isEmpty = !isLoading && !loadFailed && parties.length === 0;

  const filters: { id: RoleFilter; label: string; count: number }[] = [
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
          <Button
            variant="outline"
            size="sm"
            onClick={() => setJoinOpen(true)}
            data-testid="dashboard-join"
          >
            <Link2 aria-hidden className="mr-1.5 h-4 w-4" />
            {t('dashboard.joinTitle')}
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
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-44 w-full rounded-lg" />
            ))}
          </div>
        ) : isEmpty ? (
          <div
            data-testid="tables-empty"
            className="flex flex-col items-start gap-3"
          >
            <div>
              <p className="font-medium">{t('dashboard.tablesEmptyTitle')}</p>
              <p className="text-muted-foreground text-sm">
                {t('dashboard.tablesEmptyDesc')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" asChild>
                <Link href={newTablePath()}>
                  <PlusCircle aria-hidden className="mr-1.5 h-4 w-4" />
                  {t('dashboard.createTableTitle')}
                </Link>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setJoinOpen(true)}
              >
                <Link2 aria-hidden className="mr-1.5 h-4 w-4" />
                {t('dashboard.joinTitle')}
              </Button>
            </div>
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
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {cards.map((party) => (
                <PartyCard
                  key={party.id}
                  party={party}
                  accent={accentedSystems.has(party.systemId)}
                />
              ))}
              <Link
                href={newTablePath()}
                data-testid="create-table-tile"
                className="text-muted-foreground hover:border-primary hover:text-foreground focus-visible:ring-ring flex min-h-[132px] flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed p-4 text-center transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <PlusCircle aria-hidden className="h-5 w-5" />
                <span className="text-sm font-semibold">
                  {t('dashboard.createTableTitle')}
                </span>
                <span className="text-xs">
                  {t('dashboard.createTableDesc')}
                </span>
              </Link>
            </div>
          </>
        )}
      </CardContent>
      <JoinByCodeDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </Card>
  );
}
