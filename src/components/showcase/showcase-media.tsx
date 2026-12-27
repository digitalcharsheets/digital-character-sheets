'use client';

import Image from 'next/image';

import { Card, CardContent } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

/** Анимированный DEMO-ролик (GIF) на демо-странице. */
export function ShowcaseMedia() {
  const { t } = useTranslation();
  return (
    <section>
      <h2 className="text-lg font-semibold">{t('showcase.mediaTitle')}</h2>
      <p className="text-muted-foreground mt-1 mb-4 text-sm">
        {t('showcase.mediaCaption')}
      </p>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <Image
            src="/showcase/demo-hero.gif"
            alt={t('showcase.mediaAlt')}
            width={960}
            height={540}
            unoptimized
            loading="lazy"
            className="h-auto w-full"
          />
        </CardContent>
      </Card>
    </section>
  );
}
