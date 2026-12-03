'use client';

import { useSearchParams } from 'next/navigation';

import { LocalTabs } from '@/components/layout/local-tabs';
import { useTranslation } from '@/context/language-context';

export const SETTINGS_TABS = [
  'account',
  'security',
  'interface',
  'danger',
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function isSettingsTab(value: string | null): value is SettingsTab {
  return SETTINGS_TABS.includes(value as SettingsTab);
}

/**
 * ─── LANDMARK: SETTINGS TABS ────────────────────────────────────────────────
 * Локальные разделы кабинета — тот же AdminTabs-паттерн, что в `/admin`:
 * Button size="sm", без иконок, flex-wrap; настоящие Link с `?tab=...` и
 * `aria-current`. На 390 кнопки переносятся на вторую строку, а не
 * скроллятся (D13).
 */
export function SettingsTabs({ active }: { active: SettingsTab }) {
  const { t } = useTranslation();
  const searchParams = useSearchParams();

  const hrefFor = (tab: SettingsTab) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set('tab', tab);
    return `/settings?${next.toString()}`;
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'account', label: t('settings.tabAccount') },
    { id: 'security', label: t('settings.tabSecurity') },
    { id: 'interface', label: t('settings.tabInterface') },
    { id: 'danger', label: t('settings.tabDanger') },
  ];

  return (
    <LocalTabs
      active={active}
      tabs={tabs.map((tab) => ({
        ...tab,
        href: hrefFor(tab.id),
      }))}
      label={t('settings.profileSettings')}
    />
  );
}
