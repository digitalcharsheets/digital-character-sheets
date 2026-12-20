// src/components/layout/site-footer.tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import {
  formatVersionCommit,
  formatVersionLabel,
  formatVersionNumber,
  useAppVersion,
} from '@/lib/use-app-version';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: SITE_FOOTER ──────────────────────────────────────────────────
 * Подвал ядра: версия, короткий commit, ветка (с `md`), репозиторий, лицензия
 * MIT и ссылка на «О проекте». Живёт в потоке в конце `main`, а не в корневом
 * layout: страницы держат `h-dvh` и скроллят свой `main`, поэтому глобальная
 * полоса под `{children}` осталась бы за пределами экрана.
 *
 * Отдельного запроса к API нет: `useAppVersion()` делит кэш с подписью в меню.
 * Пока данных нет, строка версии пустая, а ссылки видны — подвал не прыгает.
 */
const REPOSITORY_URL =
  'https://github.com/digitalcharsheets/digital-character-sheets';
const LICENSE_URL = `${REPOSITORY_URL}/blob/main/LICENSE`;

const linkClass =
  'hover:text-foreground inline-flex min-h-8 items-center whitespace-nowrap underline underline-offset-2';

export function SiteFooter({
  width = 'shell',
}: {
  /** `shell` — общая сетка ядра; `full` — текущий контракт листов/share. */
  width?: 'shell' | 'full';
}) {
  const { t } = useTranslation();
  const instance = useInstanceConfig();
  const info = useAppVersion();
  const pathname = usePathname();

  const details = info
    ? [formatVersionLabel(info), info.branch, info.commit, info.buildDate]
        .filter(Boolean)
        .join(' · ')
    : '';

  const shell = width === 'shell';
  return (
    // Обёртка — flex-элемент страницы: `mt-auto` прижимает футер к низу
    // экрана на короткой странице, а `shrink-0` не даёт ему схлопнуться.
    <div className="mt-auto shrink-0 pt-8">
      <footer
        data-testid="site-footer"
        aria-label={t('footer.label')}
        className={cn(
          'text-muted-foreground text-11px border-t pt-3 pb-4 sm:text-xs',
          shell ? 'px-4 md:px-6 lg:px-8' : 'px-4',
        )}
      >
        <div
          className={cn(
            // Раскладка данных одна для ядра и листов/share: на телефоне
            // центрированная колонка, с `md` — версия слева, ссылки справа.
            // Разной остаётся только ширина контейнера (shell vs full).
            'mx-auto flex flex-wrap items-center gap-x-1.5 gap-y-1 sm:gap-x-3',
            'flex-col text-center md:flex-row md:justify-between md:text-left',
            shell ? 'max-w-[var(--shell-max)]' : 'max-w-3xl',
          )}
        >
          <span className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 sm:gap-x-3 md:justify-start">
            {info && (
              <span
                className="text-11px font-mono tracking-tight tabular-nums"
                title={details}
                data-testid="site-footer-version"
              >
                {formatVersionNumber(info)}
                {/* На телефоне оставляем только номер: с хешем строка ссылок
                    уезжает во вторую строку и «Конфиденциальность» теряется. */}
                {formatVersionCommit(info) && (
                  <span className="hidden sm:inline">
                    {' '}
                    · {formatVersionCommit(info)}
                  </span>
                )}
              </span>
            )}
            {info?.branch && (
              <span
                className="hidden md:inline"
                data-testid="site-footer-branch"
              >
                {info.branch}
              </span>
            )}
          </span>

          {/*
            Ссылки — одной группой: на мобильном она переносится целиком,
            на desktop прижата к правому краю shell, как в макете.
          */}
          <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:gap-x-3 md:justify-end">
            <a
              className={linkClass}
              href={REPOSITORY_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('footer.repository')}
            </a>
            <a
              className={linkClass}
              href={LICENSE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('footer.license')}
            </a>
            {/* Приватный пресет выключает /privacy (404), поэтому и ссылку
                на неё не показываем; в публичном режиме она на месте. */}
            {instance.privacy.enabled && (
              <Link
                className={linkClass}
                href="/privacy"
                aria-current={pathname === '/privacy' ? 'page' : undefined}
              >
                {t('footer.privacy')}
              </Link>
            )}
            {instance.terms.enabled && (
              <Link
                className={linkClass}
                href="/terms"
                aria-current={pathname === '/terms' ? 'page' : undefined}
              >
                {t('footer.terms')}
              </Link>
            )}
            <Link
              className={linkClass}
              href="/about"
              aria-current={pathname === '/about' ? 'page' : undefined}
            >
              {t('footer.about')}
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
