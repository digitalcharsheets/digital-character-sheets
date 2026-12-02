'use client';

import { Mail } from 'lucide-react';

import { LegalDocument } from '@/components/legal/legal-document';
import { NarrativeMarkdown } from '@/components/sheets/narrative-markdown';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: TERMS PAGE (/terms) ─────────────────────────────────────────
 * Публичное пользовательское соглашение: без логина, в текущей локали, в том
 * же каркасе, что политика. Версия печатается страницей из константы — она же
 * пишется в журнал согласий, поэтому расходиться не должна.
 */
export function TermsView({
  version,
  contactEmail,
  terms,
}: {
  version: string;
  contactEmail: string;
  terms: Record<'en' | 'ru', string>;
}) {
  const { language, t } = useTranslation();

  return (
    <LegalDocument
      title={t('terms.title')}
      version={version}
      versionTestId="terms-version"
    >
      <article data-testid="terms-document">
        <NarrativeMarkdown variant="document" value={terms[language]} />
      </article>

      <Card data-testid="terms-contact">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail aria-hidden className="h-4 w-4" />
            {t('privacy.contactTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-muted-foreground space-y-2 text-sm leading-relaxed">
          <p>{t('terms.contactBody')}</p>
          <a
            className="text-primary inline-flex min-h-8 items-center underline underline-offset-2"
            href={`mailto:${contactEmail}`}
          >
            {contactEmail}
          </a>
        </CardContent>
      </Card>
    </LegalDocument>
  );
}
