'use client';

import { PageHeader } from '@/components/layout/page-header';
import { ShowcaseActions } from '@/components/showcase/showcase-actions';
import { ShowcaseCapabilities } from '@/components/showcase/showcase-capabilities';
import { ShowcaseClosing } from '@/components/showcase/showcase-closing';
import { ShowcaseGallery } from '@/components/showcase/showcase-gallery';
import { useTranslation } from '@/context/language-context';
import { useSiteTitle } from '@/hooks/use-site-title';

/** Содержимое публичной презентации: общая для `/` и `/showcase`. */
export function ShowcaseLanding() {
  const { t } = useTranslation();
  const siteTitle = useSiteTitle();
  return (
    <>
      <section className="mb-12">
        <PageHeader
          center
          eyebrow={t('showcase.eyebrow')}
          title={siteTitle || t('showcase.productName')}
          description={t('showcase.heroSubtitle')}
          actions={<ShowcaseActions />}
        />
      </section>

      <section className="mb-12">
        <h2 className="mb-4 text-lg font-semibold">
          {t('showcase.capabilitiesTitle')}
        </h2>
        <ShowcaseCapabilities />
      </section>

      <section className="mb-12">
        <h2 className="text-lg font-semibold">{t('showcase.galleryTitle')}</h2>
        <p className="text-muted-foreground mt-1 mb-4 text-sm">
          {t('showcase.galleryLead')}
        </p>
        <ShowcaseGallery />
      </section>

      <ShowcaseClosing mode="presentation" />
    </>
  );
}
