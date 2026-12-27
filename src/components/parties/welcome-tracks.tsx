// src/components/parties/welcome-tracks.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';

import { Crown, Info, Link2, UserRound } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { newTablePath } from '@/lib/routes';

import { JoinByCodeDialog } from './join-by-code-dialog';

/**
 * ─── LANDMARK: WELCOME TRACKS ───────────────────────────────────────────────
 * Первый вход в пустой аккаунт: две дороги, «веду» и «играю». Это не выбор
 * роли — роль живёт в членстве стола, поэтому обе дороги остаются доступны
 * и после закрытия экрана.
 *
 * Экран — состояние главной, а не отдельный маршрут: так после создания стола
 * или листа он исчезает сам, и ссылке `?welcome=1` не нужен второй рендер.
 */
export function WelcomeTracks({
  onDismiss,
}: {
  /** Закрыть экран: запоминается в localStorage. */
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const instance = useInstanceConfig();
  const [joinOpen, setJoinOpen] = useState(false);

  return (
    <Card data-testid="welcome-tracks">
      <CardContent className="p-6 sm:p-8">
        <div className="grid gap-4 md:grid-cols-2">
          <article className="bg-primary-soft border-primary/25 flex flex-col rounded-lg border p-5">
            <span className="bg-background text-primary-soft-foreground flex h-10 w-10 items-center justify-center rounded-lg">
              <Crown aria-hidden className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-lg font-semibold">
              {t('dashboard.welcomeGmTitle')}
            </h2>
            <p className="text-muted-foreground mt-1 flex-1 text-sm">
              {t('dashboard.welcomeGmDesc')}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild onClick={onDismiss}>
                <Link href={newTablePath()} data-testid="welcome-gm-create">
                  {t('dashboard.welcomeGmCreate')}
                </Link>
              </Button>
              {instance.showcase.demo && (
                <Button variant="outline" asChild onClick={onDismiss}>
                  <Link href="/demo" data-testid="welcome-gm-example">
                    {t('dashboard.welcomeGmExample')}
                  </Link>
                </Button>
              )}
            </div>
          </article>

          <article className="bg-card border-border flex flex-col rounded-lg border p-5">
            <span className="bg-secondary text-secondary-foreground flex h-10 w-10 items-center justify-center rounded-lg">
              <UserRound aria-hidden className="h-5 w-5" />
            </span>
            <h2 className="mt-4 text-lg font-semibold">
              {t('dashboard.welcomePlayerTitle')}
            </h2>
            <p className="text-muted-foreground mt-1 flex-1 text-sm">
              {t('dashboard.welcomePlayerDesc')}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild onClick={onDismiss}>
                <Link href="/new" data-testid="welcome-player-create">
                  {t('dashboard.welcomePlayerCreate')}
                </Link>
              </Button>
              <Button
                variant="outline"
                onClick={() => setJoinOpen(true)}
                data-testid="welcome-player-join"
              >
                <Link2 aria-hidden className="mr-1.5 h-4 w-4" />
                {t('dashboard.welcomePlayerJoin')}
              </Button>
            </div>
          </article>
        </div>

        <div className="text-muted-foreground mt-5 flex flex-wrap items-center gap-2 text-xs">
          <Info aria-hidden className="h-4 w-4 shrink-0" />
          <p className="min-w-[16rem] flex-1">{t('dashboard.welcomeNote')}</p>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            data-testid="welcome-dismiss"
          >
            {t('dashboard.welcomeDismiss')}
          </Button>
        </div>
      </CardContent>
      <JoinByCodeDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </Card>
  );
}
