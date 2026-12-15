'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import {
  Activity,
  Ban,
  Loader2,
  RefreshCw,
  ScrollText,
  Server,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { AdminLanAccessCard } from '@/components/connect/lan-access-card';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import type { AdminStatsResponse } from '@/lib/admin-types';
import { currentPathname, loginPath } from '@/lib/routes';

import { formatAdminBytes } from './admin-helpers';

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * ─── LANDMARK: ADMIN OVERVIEW ──────────────────────────────────────────────
 * Счётчики и минимальная картина нагрузки. Активность считается только по
 * существующим полям: последний вход, живые сессии и метрики процесса.
 */
export function AdminOverview() {
  const { t } = useTranslation();
  const router = useRouter();
  const [data, setData] = useState<AdminStatsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');

  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const load = useCallback(
    async (silent = false) => {
      if (silent) setIsRefreshing(true);
      else setIsLoading(true);
      setError('');
      try {
        const response = await fetch('/api/admin/stats', { cache: 'no-store' });
        if (response.status === 401) {
          router.replace(loginPath(currentPathname()));
          return;
        }
        if (response.status === 403) {
          router.replace('/error/403');
          return;
        }
        const body = (await response
          .json()
          .catch(() => null)) as AdminStatsResponse | null;
        if (!response.ok || !body?.success) {
          setError(tRef.current('admin.overviewLoadFailed'));
          return;
        }
        setData(body);
      } catch {
        setError(tRef.current('admin.overviewLoadFailed'));
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [router],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="text-muted-foreground h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (!data) {
    return (
      <p className="bg-destructive-soft text-destructive-soft-foreground rounded-md p-3 text-sm">
        {error || t('admin.overviewLoadFailed')}
      </p>
    );
  }

  const cards: {
    key: string;
    label: string;
    value: number;
    hint?: string;
    icon: LucideIcon;
  }[] = [
    {
      key: 'users',
      label: t('admin.statsTotal'),
      value: data.stats.totalUsers,
      hint: t('admin.statsDeletedUsers', { count: data.stats.deletedUsers }),
      icon: Users,
    },
    {
      key: 'admins',
      label: t('admin.statsAdmins'),
      value: data.stats.admins,
      icon: ShieldCheck,
    },
    {
      key: 'blocked',
      label: t('admin.statsBlocked'),
      value: data.stats.blocked,
      icon: Ban,
    },
    {
      key: 'characters',
      label: t('admin.statsCharacters'),
      value: data.stats.totalCharacters,
      icon: ScrollText,
    },
  ];

  const activityRows = [
    {
      key: 'logins24h',
      label: t('admin.activityLogins24h'),
      value: data.activity.logins24h,
    },
    {
      key: 'logins7d',
      label: t('admin.activityLogins7d'),
      value: data.activity.logins7d,
    },
    {
      key: 'sessions',
      label: t('admin.activitySessions'),
      value: data.activity.sessionsActive,
    },
    {
      key: 'sessionsHour',
      label: t('admin.activitySessionsHour'),
      value: data.activity.sessionsLastHour,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load(true)}
          disabled={isRefreshing}
        >
          <RefreshCw
            className={
              isRefreshing ? 'mr-2 h-4 w-4 animate-spin' : 'mr-2 h-4 w-4'
            }
          />
          {t('admin.refresh')}
        </Button>
      </div>

      {error && (
        <p className="bg-destructive-soft text-destructive-soft-foreground rounded-md p-3 text-sm">
          {error}
        </p>
      )}

      {/* В публичном HTTPS карточка не рендерится (connect.enabled=false):
          внутренние LAN-адреса снаружи бесполезны. */}
      <AdminLanAccessCard />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.key}>
              <CardContent className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-muted-foreground text-xs leading-tight font-medium tracking-wide break-words uppercase">
                    {card.label}
                  </p>
                  <p
                    className="mt-1 text-2xl font-bold tabular-nums"
                    data-testid="admin-stat-value"
                  >
                    {card.value}
                  </p>
                  {card.hint && (
                    <p className="text-muted-foreground mt-1 text-xs">
                      {card.hint}
                    </p>
                  )}
                </div>
                <Icon
                  className="text-muted-foreground h-5 w-5 shrink-0"
                  aria-hidden="true"
                />
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" aria-hidden="true" />
              {t('admin.activityTitle')}
            </CardTitle>
            <CardDescription>{t('admin.activityNote')}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3">
              {activityRows.map((row) => (
                <div key={row.key}>
                  <dt className="text-muted-foreground text-xs">{row.label}</dt>
                  <dd
                    className="text-xl font-semibold tabular-nums"
                    data-testid="admin-activity-value"
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Server className="h-5 w-5" aria-hidden="true" />
              {t('admin.serverTitle')}
            </CardTitle>
            <CardDescription>
              {t('admin.serverCpuLoad', {
                cpu: data.server.cpuCount,
                load1: data.server.load1.toFixed(2),
                load5: data.server.load5.toFixed(2),
                load15: data.server.load15.toFixed(2),
              })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t('admin.serverUptime')}
                </dt>
                <dd className="font-medium tabular-nums">
                  {formatUptime(data.server.uptimeSeconds)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t('admin.serverMemory')}
                </dt>
                <dd className="font-medium tabular-nums">
                  {formatAdminBytes(data.server.memoryRss)}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-muted-foreground text-xs">
                  {t('admin.serverDisk')}
                </dt>
                <dd className="font-medium tabular-nums">
                  {t('admin.serverDiskValue', {
                    free: formatAdminBytes(data.server.diskFree),
                    total: formatAdminBytes(data.server.diskTotal),
                  })}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
