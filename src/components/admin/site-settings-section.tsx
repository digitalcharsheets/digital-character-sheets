'use client';

import { useCallback, useEffect, useState } from 'react';

import { Loader2, SlidersHorizontal } from 'lucide-react';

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

  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/admin/settings', {
          cache: 'no-store',
        });
        const data = await response.json().catch(() => null);
        if (cancelled) return;
        if (response.ok && data?.settings) {
          setSettings(data.settings);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
