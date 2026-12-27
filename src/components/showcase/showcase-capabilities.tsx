'use client';

import { Monitor, ScrollText, Server, Share2, Users } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';

const CAPABILITIES = [
  {
    icon: ScrollText,
    titleKey: 'showcase.capability.sheets.title',
    bodyKey: 'showcase.capability.sheets.body',
  },
  {
    icon: Users,
    titleKey: 'showcase.capability.tables.title',
    bodyKey: 'showcase.capability.tables.body',
  },
  {
    icon: Monitor,
    titleKey: 'showcase.capability.scenes.title',
    bodyKey: 'showcase.capability.scenes.body',
  },
  {
    icon: Share2,
    titleKey: 'showcase.capability.sharing.title',
    bodyKey: 'showcase.capability.sharing.body',
  },
  {
    icon: Server,
    titleKey: 'showcase.capability.selfHosted.title',
    bodyKey: 'showcase.capability.selfHosted.body',
  },
] as const;

/** Общие карточки возможностей для витрины и демо. */
export function ShowcaseCapabilities() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {CAPABILITIES.map(({ icon: Icon, titleKey, bodyKey }) => (
        <Card key={titleKey} className="h-full">
          <CardContent className="flex h-full flex-col p-5">
            <span className="bg-primary-soft text-primary-soft-foreground flex h-10 w-10 items-center justify-center rounded-lg">
              <Icon aria-hidden className="h-5 w-5" />
            </span>
            <h3 className="mt-4 text-base font-semibold">{t(titleKey)}</h3>
            <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
              {t(bodyKey)}
            </p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
