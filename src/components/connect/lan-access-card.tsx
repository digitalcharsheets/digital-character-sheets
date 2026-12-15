'use client';

import Link from 'next/link';

import { QrCode } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';

/**
 * ─── LANDMARK: ADMIN_LAN_ACCESS ────────────────────────────────────────────
 * Карточка «Доступ по локальной сети» в обзоре `/admin`: ссылка на `/connect`
 * с QR-иконкой и кратким пояснением для мастера.
 *
 * Показывается только при LAN-режиме или приватном пресете. Признак приходит
 * из layout через `PublicInstanceConfig.connect.enabled`; в публичном HTTPS
 * карточка возвращает `null`, поэтому разметка и эталоны админки не меняются.
 */
export function AdminLanAccessCard() {
  const { t } = useTranslation();
  const instance = useInstanceConfig();

  if (!instance.connect.enabled) return null;

  return (
    <Card data-testid="admin-lan-access">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <QrCode className="h-5 w-5" aria-hidden="true" />
          {t('admin.lanAccessTitle')}
        </CardTitle>
        <CardDescription>{t('admin.lanAccessDescription')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild variant="outline" size="touch">
          <Link href="/connect" data-testid="admin-lan-access-link">
            {t('admin.lanAccessAction')}
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
