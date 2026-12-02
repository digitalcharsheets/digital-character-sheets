'use client';

import type { ReactNode } from 'react';

import { AppFrame } from '@/components/layout/app-frame';
import { useTranslation } from '@/context/language-context';

/**
 * Общий каркас правового документа: `/privacy` и `/terms` отличаются только
 * заголовком, версией и телом. Заголовок и версия печатаются здесь, чтобы
 * `data-testid` версии и реквизитов не разъезжались между страницами.
 */
export function LegalDocument({
  title,
  version,
  versionTestId,
  registryNumber,
  registryTestId,
  children,
}: {
  title: string;
  version: string;
  /** `privacy-version` / `terms-version` — на них смотрят тесты. */
  versionTestId: string;
  registryNumber?: string;
  registryTestId?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();

  return (
    <AppFrame
      variant="document"
      width="reading"
      header={{ authAction: 'login' }}
    >
      <div className="mx-auto max-w-3xl space-y-6">
        <header className="space-y-3">
          <h1 className="font-headline text-2xl font-bold tracking-tight text-balance md:text-3xl">
            {title}
          </h1>
          <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span data-testid={versionTestId}>
              {t('privacy.revision')}: {version}
            </span>
            {registryNumber && (
              <>
                <span aria-hidden>·</span>
                <span data-testid={registryTestId}>
                  {t('privacy.registry')}: {registryNumber}
                </span>
              </>
            )}
          </p>
        </header>
        {children}
      </div>
    </AppFrame>
  );
}
