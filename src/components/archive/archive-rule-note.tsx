'use client';

import { Info } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { useTranslation } from '@/context/language-context';

/**
 * Пояснение к архиву: он не корзина. Один и тот же текст показывается и для
 * листов, и для столов — различается только предмет, чтобы не называть лист
 * столом. Срок и способ очистки здесь совпадают для обеих систем.
 */
export function ArchiveRuleNote({ subject }: { subject: 'sheet' | 'table' }) {
  const { t } = useTranslation();

  return (
    <Alert variant="info" data-testid="archive-rule-note">
      <Info aria-hidden className="h-4 w-4" />
      <AlertDescription>
        <span className="font-semibold">{t('common.archiveNoteLead')}</span>{' '}
        {t('common.archiveNoteText', {
          subject: t(
            subject === 'table'
              ? 'common.archiveNoteSubjectTable'
              : 'common.archiveNoteSubjectSheet',
          ),
        })}
      </AlertDescription>
    </Alert>
  );
}
