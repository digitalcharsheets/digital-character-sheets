'use client';

import { ShowcaseActions } from '@/components/showcase/showcase-actions';
import { Card, CardContent } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

/**
 * Финальный призыв витрины и демо. На самой демо-странице ссылка на неё
 * скрыта, а заголовок говорит о сохранении, а не о повторном открытии.
 */
export function ShowcaseClosing({ mode }: { mode: 'presentation' | 'demo' }) {
  const { t } = useTranslation();
  return (
    <Card className="border-primary/20">
      <CardContent className="flex flex-col items-center gap-4 p-6 text-center md:p-8">
        <div>
          <h2 className="text-lg font-semibold">
            {mode === 'demo' ? t('demo.saveTitle') : t('showcase.closingTitle')}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('showcase.closingText')}
          </p>
        </div>
        <ShowcaseActions hideDemo={mode === 'demo'} />
      </CardContent>
    </Card>
  );
}
