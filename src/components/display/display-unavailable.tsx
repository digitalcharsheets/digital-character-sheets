'use client';

import Link from 'next/link';

import { MonitorOff } from 'lucide-react';

import { LanguageToggle } from '@/components/layout/language-toggle';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { useTranslation } from '@/context/language-context';

/**
 * Экран недоступной ссылки. Один и тот же вид на «неизвестный», «отозванный»,
 * «просроченный» токен и архивный стол: экран не подтверждает, существовала
 * ли ссылка. Переключатели темы и языка остаются рабочими — устройство
 * продолжает жить своей жизнью, даже когда ссылку отозвали.
 */
export function DisplayUnavailable() {
  const { t } = useTranslation();

  return (
    <div
      data-testid="display-unavailable"
      className="bg-background text-foreground flex min-h-dvh flex-col"
    >
      <header className="flex items-center justify-end gap-2 px-6 py-4">
        <LanguageToggle />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center px-6 pb-16">
        <div className="border-border bg-card max-w-xl rounded-xl border p-8 text-center">
          <MonitorOff
            aria-hidden
            className="text-muted-foreground mx-auto mb-4 h-10 w-10"
          />
          <h1 className="text-2xl font-semibold">
            {t('display.unavailableTitle')}
          </h1>
          <p className="text-muted-foreground mt-3 text-base">
            {t('display.unavailableDesc')}
          </p>
          {/* Киоск-экран не имеет шапки приложения; без ссылки недоступная
              ссылка оставляла бы устройство без выхода на главную. */}
          <Link
            href="/"
            data-testid="display-home"
            className="border-border hover:bg-muted mt-6 inline-flex items-center rounded-md border px-4 py-2 text-sm font-medium"
          >
            {t('display.home')}
          </Link>
        </div>
      </main>
    </div>
  );
}
