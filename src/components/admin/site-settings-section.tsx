'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import { Loader2, RefreshCw, SlidersHorizontal } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { useSudo } from '@/context/sudo-context';
import { useToast } from '@/hooks/use-toast';
import { currentPathname, loginPath } from '@/lib/routes';
import type { SiteSettings } from '@/lib/site-settings';

/**
 * ─── LANDMARK: ADMIN SITE SETTINGS ─────────────────────────────────────────
 * Переключатели инстанса в админке: публичная регистрация, вход только для
 * админов и тестеров, режим обслуживания.
 *
 * Изменения применяются сразу тумблером: отдельной кнопки «Сохранить» нет.
 * На время запроса тумблер блокируется; при ошибке состояние откатывается,
 * чтобы интерфейс не показывал несохранённый режим.
 */
export function SiteSettingsSection() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { sudoFetch } = useSudo();
  const router = useRouter();

  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Ошибку загрузки нельзя оставлять пустой карточкой: без настроек тумблеров
  // нет, и пользователь не поймёт, что запрос не удался. 401/403 уводят туда
  // же, куда и bootstrap/админка, остальное — повтор.
  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError('');
    try {
      const response = await fetch('/api/admin/settings', {
        cache: 'no-store',
      });
      if (response.status === 401) {
        router.replace(loginPath(currentPathname()));
        return;
      }
      if (response.status === 403) {
        router.replace('/error/403');
        return;
      }
      const data = (await response.json().catch(() => null)) as {
        settings?: SiteSettings;
      } | null;
      if (!response.ok || !data?.settings) {
        setLoadError(t('admin.settingsLoadFailed'));
        return;
      }
      setSettings(data.settings);
    } catch {
      setLoadError(t('admin.settingsLoadFailed'));
    } finally {
      setIsLoading(false);
    }
  }, [router, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const apply = useCallback(
    async (key: string, next: SiteSettings) => {
      if (!settings || savingKey) return;
      const previous = settings;
      setSettings(next);
      setSavingKey(key);
      try {
        const response = await sudoFetch('/api/admin/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data?.settings) {
          setSettings(previous);
          toast({
            variant: 'destructive',
            title: t('admin.settingsSaveFailed'),
          });
          return;
        }
        setSettings(data.settings);
        toast({ title: t('admin.settingsSaved') });
      } catch {
        setSettings(previous);
        toast({ variant: 'destructive', title: t('admin.settingsSaveFailed') });
      } finally {
        setSavingKey(null);
      }
    },
    [savingKey, settings, sudoFetch, t, toast],
  );

  const rows: Array<{
    key: string;
    checked: boolean;
    label: string;
    hint: string;
    onChange: (value: boolean) => void;
    testId: string;
  }> = settings
    ? [
        {
          key: 'registration',
          checked: settings.registration.open,
          label: t('admin.settingsRegistration'),
          hint: t('admin.settingsRegistrationHint'),
          onChange: (value) =>
            void apply('registration', {
              ...settings,
              registration: { open: value },
            }),
          testId: 'settings-registration',
        },
        {
          key: 'loginRestricted',
          checked: settings.access.loginRestrictedToStaff,
          label: t('admin.settingsLoginRestricted'),
          hint: t('admin.settingsLoginRestrictedHint'),
          onChange: (value) =>
            void apply('loginRestricted', {
              ...settings,
              access: { ...settings.access, loginRestrictedToStaff: value },
            }),
          testId: 'settings-login-restricted',
        },
        {
          key: 'maintenance',
          checked: settings.access.maintenance,
          label: t('admin.settingsMaintenance'),
          hint: t('admin.settingsMaintenanceHint'),
          onChange: (value) =>
            void apply('maintenance', {
              ...settings,
              access: { ...settings.access, maintenance: value },
            }),
          testId: 'settings-maintenance',
        },
      ]
    : [];

  return (
    <Card data-testid="admin-site-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5" />
          {t('admin.settingsTitle')}
        </CardTitle>
        <CardDescription>{t('admin.settingsDescription')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('admin.settingsLoading')}
          </p>
        )}

        {loadError && (
          <Alert variant="destructive" data-testid="admin-settings-load-error">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{loadError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void load()}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                {t('common.retry')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {rows.map((row) => (
          <div
            key={row.key}
            className="flex items-start justify-between gap-4 border-b py-3 last:border-b-0 last:pb-0"
          >
            <div className="min-w-0 space-y-1">
              <label
                htmlFor={`site-settings-${row.key}`}
                className="text-sm leading-snug font-medium"
              >
                {row.label}
              </label>
              <p className="text-muted-foreground text-xs leading-snug">
                {row.hint}
              </p>
            </div>
            <Switch
              id={`site-settings-${row.key}`}
              checked={row.checked}
              onCheckedChange={row.onChange}
              disabled={savingKey !== null}
              aria-label={row.label}
              data-testid={row.testId}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
