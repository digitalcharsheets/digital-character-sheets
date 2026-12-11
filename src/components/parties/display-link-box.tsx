'use client';

import { useCallback, useEffect, useState } from 'react';

import { Copy, ExternalLink, Link2, RefreshCw, Trash2 } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';

/**
 * ─── LANDMARK: DISPLAY LINK BOX ───────────────────────────────────────────
 * Блок «Экран игроков» в инспекторе сцены: состояние read-only ссылки,
 * выпуск/перевыпуск и отзыв. Токен приходит только в ответ на выпуск,
 * поэтому ссылка живёт в состоянии страницы: после перезагрузки панель
 * честно говорит «ссылка активна», а показать её можно только перевыпуском.
 *
 * Экран получает серверный allowlist, поэтому скрытые токены, заметки и
 * `showHp: false` на него не попадают — об этом и предупреждает подпись.
 */

interface DisplayStatus {
  active: boolean;
  createdAt?: string;
  expiresAt?: string | null;
}

type PendingAction = 'rotate' | 'revoke' | null;

export function DisplayLinkBox({
  partyId,
  readOnly = false,
}: {
  partyId: string;
  readOnly?: boolean;
}) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const [status, setStatus] = useState<DisplayStatus | null>(null);
  const [issued, setIssued] = useState<{ token: string; path: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingAction>(null);

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch(`/api/parties/${partyId}/display`, {
        cache: 'no-store',
      });
      if (!response.ok) return;
      const body = (await response.json()) as { display?: DisplayStatus };
      if (body.display) setStatus(body.display);
    } catch {
      // Состояние ссылки — подсказка: сеть недоступна, экран работает и без неё.
    }
  }, [partyId]);

  useEffect(() => {
    const kickoff = window.setTimeout(() => void loadStatus(), 0);
    return () => window.clearTimeout(kickoff);
  }, [loadStatus]);

  const issue = async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/parties/${partyId}/display`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error(`display issue ${response.status}`);
      const body = (await response.json()) as { token: string; path: string };
      setIssued({ token: body.token, path: body.path });
      setStatus({ active: true });
      toast({ title: t('scenes.screenActive') });
    } catch {
      toast({
        variant: 'destructive',
        title: t('scenes.saveFailed'),
      });
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const revoke = async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/parties/${partyId}/display`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error(`display revoke ${response.status}`);
      setIssued(null);
      setStatus({ active: false });
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveFailed') });
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const copy = async () => {
    if (!issued) return;
    const url = `${window.location.origin}${issued.path}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: t('scenes.screenCopied') });
    } catch {
      toast({ variant: 'destructive', title: t('scenes.screenCopyFailed') });
    }
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return t('scenes.screenUntilRevoked');
    return new Date(iso).toLocaleDateString(
      language === 'ru' ? 'ru-RU' : 'en-US',
      { year: 'numeric', month: 'short', day: 'numeric' },
    );
  };

  const active = Boolean(issued) || Boolean(status?.active);

  return (
    <section
      data-testid="display-link-box"
      className="border-border bg-background rounded-lg border p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Link2 className="h-4 w-4" aria-hidden />
          {t('scenes.screen')}
        </h3>
        {active ? (
          <Badge variant="success">{t('scenes.screenActive')}</Badge>
        ) : (
          <Badge variant="secondary">{t('scenes.screenInactive')}</Badge>
        )}
      </div>

      {issued ? (
        <div className="mt-2 space-y-2">
          <p className="text-sm font-medium">{t('scenes.screenIssuedTitle')}</p>
          <code className="bg-muted block truncate rounded px-2 py-1 text-xs">
            {`${typeof window === 'undefined' ? '' : window.location.origin}${issued.path}`}
          </code>
          <p className="text-muted-foreground text-xs">
            {t('scenes.screenIssuedDesc')}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" onClick={() => void copy()}>
              <Copy className="h-3.5 w-3.5" aria-hidden />
              {t('scenes.screenCopy')}
            </Button>
            <Button type="button" size="sm" variant="outline" asChild>
              <a href={issued.path} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {t('scenes.screenOpen')}
              </a>
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          {active ? (
            <>
              <p className="text-muted-foreground text-xs">
                {status?.expiresAt
                  ? t('scenes.screenExpires', {
                      date: formatDate(status.expiresAt),
                    })
                  : t('scenes.screenUntilRevoked')}
              </p>
              <p className="text-muted-foreground text-xs">
                {t('scenes.screenOnce')}
              </p>
            </>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={active ? 'outline' : 'default'}
              disabled={busy || readOnly}
              onClick={() => {
                if (active) setPending('rotate');
                else void issue();
              }}
            >
              {active ? (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Link2 className="h-3.5 w-3.5" aria-hidden />
              )}
              {active ? t('scenes.screenRotate') : t('scenes.screenIssue')}
            </Button>
            {active ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || readOnly}
                onClick={() => setPending('revoke')}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {t('scenes.screenRevoke')}
              </Button>
            ) : null}
          </div>
        </div>
      )}

      <p className="text-muted-foreground mt-2 text-xs">
        {t('scenes.screenHint')}
      </p>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending === 'revoke'
                ? t('scenes.screenRevokeTitle')
                : t('scenes.screenRotateTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending === 'revoke'
                ? t('scenes.screenRevokeDesc')
                : t('scenes.screenRotateDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending === 'revoke') void revoke();
                else void issue();
              }}
            >
              {pending === 'revoke'
                ? t('scenes.screenRevoke')
                : t('scenes.screenRotate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
