'use client';

import type { ReactNode } from 'react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { NarrativeMarkdown } from '@/components/sheets/narrative-markdown';
import { Badge } from '@/components/ui/badge';
import { useTranslation } from '@/context/language-context';
import { buildLegalToc } from '@/lib/legal/toc';

/**
 * Общий каркас правового документа: `/privacy` и `/terms` отличаются только
 * заголовком, версией и телом. Заголовок, версия и ToC печатаются здесь,
 * чтобы `data-testid` версии/реквизитов и якоря не разъезжались между
 * страницами. Текст документа не меняется: ToC строится по тем же h2.
 */
export function LegalDocument({
  title,
  version,
  versionTestId,
  registryNumber,
  registryTestId,
  documentTestId,
  markdown,
  children,
}: {
  title: string;
  version: string;
  /** `privacy-version` / `terms-version` — на них смотрят тесты. */
  versionTestId: string;
  registryNumber?: string;
  registryTestId?: string;
  /** `privacy-policy` / `terms-document` — контейнер текста. */
  documentTestId: string;
  markdown: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const toc = buildLegalToc(markdown);
  const tocLinks = toc.map((item) => (
    <a
      key={item.id}
      href={`#${item.id}`}
      className="text-muted-foreground hover:text-foreground block py-1 text-sm leading-snug transition-colors"
    >
      {item.label}
    </a>
  ));
  const tocLabel = t('docs.tableOfContents');

  return (
    <AppFrame
      variant="document"
      width="standard"
      header={{ authAction: 'login' }}
    >
      <div className="grid gap-6 lg:grid-cols-[160px_minmax(0,768px)] lg:gap-8">
        <aside className="hidden lg:block">
          <nav
            aria-label={tocLabel}
            className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pr-2"
          >
            <p className="text-muted-foreground mb-2 text-xs font-semibold tracking-[0.08em] uppercase">
              {tocLabel}
            </p>
            {tocLinks}
          </nav>
        </aside>

        <div className="mx-auto w-full max-w-3xl lg:mx-0 lg:max-w-none">
          <details className="bg-card mb-4 rounded-lg border px-4 py-3 lg:hidden">
            <summary className="cursor-pointer text-sm font-medium">
              {tocLabel}
            </summary>
            <nav aria-label={tocLabel} className="mt-2">
              {tocLinks}
            </nav>
          </details>

          <PageHeader
            title={title}
            meta={
              <>
                <Badge variant="outline" data-testid={versionTestId}>
                  {t('privacy.revision')}: {version}
                </Badge>
                {registryNumber && (
                  <Badge variant="secondary" data-testid={registryTestId}>
                    {t('privacy.registry')}: {registryNumber}
                  </Badge>
                )}
              </>
            }
          />

          <div className="space-y-6">
            <article data-testid={documentTestId}>
              <NarrativeMarkdown variant="document" value={markdown} />
            </article>
            {children}
          </div>
        </div>
      </div>
    </AppFrame>
  );
}
