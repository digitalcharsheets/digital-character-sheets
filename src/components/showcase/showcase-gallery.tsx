'use client';

import Image from 'next/image';

import { useTranslation } from '@/context/language-context';

const SCREENS = [
  {
    src: '/showcase/sheet.webp',
    altKey: 'showcase.gallery.sheetAlt',
    captionKey: 'showcase.gallery.sheetCaption',
  },
  {
    src: '/showcase/roster.webp',
    altKey: 'showcase.gallery.rosterAlt',
    captionKey: 'showcase.gallery.rosterCaption',
  },
  {
    src: '/showcase/run.webp',
    altKey: 'showcase.gallery.runAlt',
    captionKey: 'showcase.gallery.runCaption',
  },
  {
    src: '/showcase/poster.webp',
    altKey: 'showcase.gallery.tvAlt',
    captionKey: 'showcase.gallery.tvCaption',
  },
] as const;

/** Реальные кадры из DEMO-записи; статичная галерея для витрины. */
export function ShowcaseGallery() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {SCREENS.map(({ src, altKey, captionKey }) => (
        <figure key={src} className="bg-card overflow-hidden rounded-xl border">
          <Image
            src={src}
            alt={t(altKey)}
            width={1280}
            height={720}
            unoptimized
            loading="lazy"
            className="h-auto w-full"
          />
          <figcaption className="text-muted-foreground px-3 py-2 text-xs">
            {t(captionKey)}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
