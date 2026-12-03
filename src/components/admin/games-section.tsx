'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

import {
  ExternalLink,
  Loader2,
  Save,
  Settings,
  ShieldAlert,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import type { ModuleStatus } from '@/games/types';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import { cn } from '@/lib/utils';

interface AdminGame {
  id: string;
  gameId: string;
  gameNameKey: string;
  nameKey: string;
  descriptionKey: string;
  defaultStatus: ModuleStatus;
  status: ModuleStatus;
  enabled: boolean;
  useHostTheme: boolean;
  version: string | null;
  schemaVersion: number;
  tags: string[];
  dependencies: { host: string; plugins: Record<string, string> } | null;
  conformance: string | null;
  /** У редакции есть демо-персонаж (манифест). */
  demo: boolean;
  /** Редакция показывается на демо-лендинге (настройка админа). */
  showOnDemo: boolean;
}

interface AdminGamesResponse {
  success: boolean;
  siteTitle?: string | null;
  games?: AdminGame[];
  error?: string;
}

const STATUSES: ModuleStatus[] = ['published', 'test', 'hidden'];

const statusBadgeVariant = (value: ModuleStatus) =>
  value === 'published'
    ? ('success' as const)
    : value === 'test'
      ? ('warning' as const)
      : ('secondary' as const);

const statusTriggerClass = (value: ModuleStatus) =>
  value === 'published'
    ? 'border-success/30 bg-success-soft text-success-soft-foreground'
    : value === 'test'
      ? 'border-warning/30 bg-warning-soft text-warning-soft-foreground'
      : 'border-border bg-secondary text-secondary-foreground';

/**
 * ─── LANDMARK: ADMIN GAMES SECTION ────────────────────────────────────────
 * Управление видимостью редакций (GET/PUT /api/admin/games) и заголовком
 * сайта из game-catalog.json. Скрытие не блокирует открытие существующих
 * листов — это явно написано в подсказке.
 */
export function AdminGamesSection() {
  const { t, tUnsafe } = useTranslation();
  const { isSmallScreen } = useViewportFlags();
  const [games, setGames] = useState<AdminGame[]>([]);
  const [siteTitle, setSiteTitle] = useState('');
  const [savedTitle, setSavedTitle] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [settingsGame, setSettingsGame] = useState<AdminGame | null>(null);

  const apply = (data: AdminGamesResponse) => {
    if (data.games) setGames(data.games);
    const title = data.siteTitle ?? null;
    setSavedTitle(title);
    setSiteTitle(title ?? '');
  };

  const load = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/games', { cache: 'no-store' });
      const data = (await res
        .json()
        .catch(() => null)) as AdminGamesResponse | null;
      if (!res.ok || !data?.success) {
        setError(data?.error || t('admin.gamesLoadFailed'));
        return;
      }
      apply(data);
    } catch {
      setError(t('admin.gamesLoadFailed'));
    } finally {
      setIsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveGames = async (
    patch: Record<string, unknown>,
    after?: (data: AdminGamesResponse) => void,
  ) => {
    setIsSaving(true);
    setStatus('');
    setError('');
    try {
      const res = await fetch('/api/admin/games', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res
        .json()
        .catch(() => null)) as AdminGamesResponse | null;
      if (!res.ok || !data?.success) {
        setError(data?.error || t('admin.gamesSaveFailed'));
        return;
      }
      apply(data);
      after?.(data);
      setStatus(t('admin.gamesSaved'));
    } catch {
      setError(t('admin.gamesSaveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const updateStatus = (systemId: string, next: ModuleStatus) =>
    saveGames({ systemId, status: next });

  const updateEnabled = (systemId: string, enabled: boolean) =>
    saveGames({ systemId, enabled });

  const saveHostTheme = (systemId: string, useHostTheme: boolean) =>
    saveGames({ systemId, useHostTheme }, (data) => {
      setSettingsGame(
        (current) =>
          data.games?.find((game) => game.id === current?.id) ?? null,
      );
    });

  const saveShowOnDemo = (systemId: string, showOnDemo: boolean) =>
    saveGames({ systemId, showOnDemo }, (data) => {
      setSettingsGame(
        (current) =>
          data.games?.find((game) => game.id === current?.id) ?? null,
      );
    });

  const saveTitle = (value: string | null) => saveGames({ siteTitle: value });

  const statusLabel = (value: ModuleStatus) =>
    t(
      value === 'published'
        ? 'admin.statusPublished'
        : value === 'test'
          ? 'admin.statusTest'
          : 'admin.statusHidden',
    );

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t('common.loading')}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5" />
            {t('admin.gamesTitle')}
          </CardTitle>
          <CardDescription>{t('admin.gamesDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <p className="bg-destructive/15 text-destructive rounded-md p-3 text-sm">
              {error}
            </p>
          )}
          {/*
            Телефон: карточка на игру. Таблица в 820 px на 412 px показывала
            левую половину, а переключатели статуса и видимости уезжали за
            экран; с md карточки прячутся, таблица возвращается.
          */}
          {isSmallScreen && (
            <div className="space-y-3">
              {games.map((game) => (
                <div
                  key={game.id}
                  className="space-y-3 rounded-lg border p-3"
                  data-testid={`admin-game-card-${game.id}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {tUnsafe(game.gameNameKey)}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {tUnsafe(game.nameKey)}
                      </p>
                    </div>
                    <Badge variant="outline">
                      {game.version ? `v${game.version}` : '—'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground text-11px">
                    {t('admin.schemaColumn')} {game.schemaVersion}
                    {game.conformance ? ` · ${game.conformance}` : ''}
                    {game.dependencies
                      ? ` · ${t('admin.hostApiLabel')} ${game.dependencies.host}`
                      : ''}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusBadgeVariant(game.defaultStatus)}>
                      {statusLabel(game.defaultStatus)}
                    </Badge>
                    <Select
                      value={game.status}
                      disabled={isSaving}
                      onValueChange={(value) =>
                        void updateStatus(game.id, value as ModuleStatus)
                      }
                    >
                      <SelectTrigger
                        className={cn(
                          'h-9 flex-1 rounded-full border px-3 text-xs font-semibold',
                          statusTriggerClass(game.status),
                        )}
                        aria-label={`${t('admin.currentStatusColumn')}: ${tUnsafe(game.nameKey)}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUSES.map((value) => (
                          <SelectItem key={value} value={value}>
                            {statusLabel(value)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm">
                      <Switch
                        checked={game.enabled}
                        disabled={isSaving}
                        onCheckedChange={(checked) =>
                          void updateEnabled(game.id, checked)
                        }
                        aria-label={`${t('admin.enabledColumn')}: ${tUnsafe(game.nameKey)}`}
                      />
                      {t('admin.enabledColumn')}
                    </label>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`${t('admin.gameSettings')}: ${tUnsafe(game.nameKey)}`}
                      onClick={() => setSettingsGame(game)}
                      disabled={isSaving}
                    >
                      <Settings className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isSmallScreen && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="text-muted-foreground border-b text-left text-xs">
                    <th className="py-2 pr-3 font-semibold">
                      {t('admin.gameColumn')}
                    </th>
                    <th className="py-2 pr-3 font-semibold">
                      {t('admin.editionColumn')}
                    </th>
                    <th className="py-2 pr-3 font-semibold">
                      {t('admin.versionColumn')}
                    </th>
                    <th className="py-2 pr-3 font-semibold">
                      {t('admin.defaultStatusColumn')}
                    </th>
                    <th className="py-2 pr-3 font-semibold">
                      {t('admin.currentStatusColumn')}
                    </th>
                    <th className="py-2 pr-3 font-semibold">
                      {t('admin.enabledColumn')}
                    </th>
                    <th className="py-2 pr-3 font-semibold">
                      {t('admin.settingsColumn')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {games.map((game) => (
                    <tr key={game.id} className="border-b last:border-0">
                      <td className="py-2 pr-3">{tUnsafe(game.gameNameKey)}</td>
                      <td className="py-2 pr-3">{tUnsafe(game.nameKey)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <Badge variant="outline">
                          {game.version ? `v${game.version}` : '—'}
                        </Badge>
                        <span className="text-muted-foreground text-11px mt-1 block">
                          {t('admin.schemaColumn')} {game.schemaVersion}
                          {game.conformance ? ` · ${game.conformance}` : ''}
                          {game.dependencies
                            ? ` · ${t('admin.hostApiLabel')} ${game.dependencies.host}`
                            : ''}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        <Badge variant={statusBadgeVariant(game.defaultStatus)}>
                          {statusLabel(game.defaultStatus)}
                        </Badge>
                      </td>
                      <td className="py-2 pr-3">
                        <Select
                          value={game.status}
                          disabled={isSaving}
                          onValueChange={(value) =>
                            void updateStatus(game.id, value as ModuleStatus)
                          }
                        >
                          <SelectTrigger
                            className={cn(
                              'h-8 w-[150px] rounded-full border px-3 text-xs font-semibold',
                              statusTriggerClass(game.status),
                            )}
                            aria-label={t('admin.currentStatusColumn')}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {STATUSES.map((value) => (
                              <SelectItem key={value} value={value}>
                                {statusLabel(value)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      <td className="py-2 pr-3">
                        <Switch
                          checked={game.enabled}
                          disabled={isSaving}
                          onCheckedChange={(checked) =>
                            void updateEnabled(game.id, checked)
                          }
                          aria-label={`${t('admin.enabledColumn')}: ${tUnsafe(game.nameKey)}`}
                        />
                      </td>
                      <td className="py-2 pr-3">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`${t('admin.gameSettings')}: ${tUnsafe(game.nameKey)}`}
                          onClick={() => setSettingsGame(game)}
                          disabled={isSaving}
                        >
                          <Settings className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-muted-foreground text-xs">
            {t('admin.gamesVisibilityNote')}
          </p>
          <p className="text-muted-foreground text-xs">
            {t('admin.gamesEnabledNote')}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('admin.siteTitle')}</CardTitle>
          <CardDescription>{t('admin.siteTitleDescription')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            value={siteTitle}
            onChange={(event) => setSiteTitle(event.target.value)}
            placeholder={t('admin.siteTitlePlaceholder')}
            className="sm:max-w-md"
            disabled={isSaving}
          />
          <Button
            onClick={() => void saveTitle(siteTitle)}
            disabled={isSaving || siteTitle === (savedTitle ?? '')}
          >
            <Save className="mr-2 h-4 w-4" />
            {t('common.save')}
          </Button>
          <Button
            variant="outline"
            onClick={() => void saveTitle(null)}
            disabled={isSaving || savedTitle === null}
          >
            {t('admin.siteTitleReset')}
          </Button>
        </CardContent>
      </Card>

      {status && (
        <p className="text-muted-foreground text-sm" role="status">
          {status}
        </p>
      )}

      <Dialog
        open={Boolean(settingsGame)}
        onOpenChange={(open) => {
          if (!open) setSettingsGame(null);
        }}
      >
        {settingsGame && (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{t('admin.gameSettingsTitle')}</DialogTitle>
              <DialogDescription>
                {tUnsafe(settingsGame.gameNameKey)} ·{' '}
                {tUnsafe(settingsGame.nameKey)}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4 rounded-md border p-3">
                <div className="space-y-1">
                  <Label htmlFor={`show-on-demo-${settingsGame.id}`}>
                    {t('admin.showOnDemo')}
                  </Label>
                  <p className="text-muted-foreground text-xs">
                    {t('admin.showOnDemoHint')}
                  </p>
                </div>
                <Switch
                  id={`show-on-demo-${settingsGame.id}`}
                  checked={settingsGame.showOnDemo}
                  disabled={isSaving}
                  onCheckedChange={(checked) =>
                    void saveShowOnDemo(settingsGame.id, checked)
                  }
                  aria-label={t('admin.showOnDemo')}
                />
              </div>

              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {t('admin.appearanceSection')}
                </p>
                <div className="flex items-start justify-between gap-4 rounded-md border p-3">
                  <div className="space-y-1">
                    <Label htmlFor={`use-plugin-theme-${settingsGame.id}`}>
                      {t('admin.usePluginTheme')}
                    </Label>
                    <p className="text-muted-foreground text-xs">
                      {t('admin.usePluginThemeHint')}
                    </p>
                  </div>
                  <Switch
                    id={`use-plugin-theme-${settingsGame.id}`}
                    checked={!settingsGame.useHostTheme}
                    disabled={isSaving}
                    onCheckedChange={(checked) =>
                      void saveHostTheme(settingsGame.id, !checked)
                    }
                    aria-label={t('admin.usePluginTheme')}
                  />
                </div>
                {settingsGame.useHostTheme && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void saveHostTheme(settingsGame.id, false)}
                    disabled={isSaving}
                  >
                    {t('admin.resetTheme')}
                  </Button>
                )}
              </div>

              {settingsGame.demo && (
                <Button variant="outline" asChild>
                  <Link href="/demo">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    {t('admin.openDemo')}
                  </Link>
                </Button>
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
