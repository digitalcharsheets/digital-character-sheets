'use client';

import { useState } from 'react';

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
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { usePartyPolling } from '@/hooks/use-party-polling';
import { useToast } from '@/hooks/use-toast';
import { copyTextToClipboard } from '@/lib/clipboard';
import { buildDisplayLink } from '@/lib/links/origin';
import {
  PARTY_TOPICS,
  partyEventsPath,
  type DisplayLinkState,
} from '@/lib/parties/shared';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: DISPLAY LINK BOX ───────────────────────────────────────────
 * Один блок «Экран стола» для мастера и игрока: статус, адрес и действия.
 * Роль меняет только возможности, а не вёрстку: мастер выпускает,
 * перевыпускает и отзывает ссылку, участник — открывает и копирует её.
 * Прятать приходится именно кнопки управления, поэтому разметка одна.
 *
 * Блок живёт на странице стола и виден на всех вкладках, а не только в
 * «Сценах»: ссылка относится к столу целиком. Мастеру он доступен всегда —
 * можно выпустить ссылку с любой вкладки; на архивном столе и телефоне
 * мастера он read-only (управление disabled). Игрок видит блок, только когда
 * ссылка активна, и только с открытием/копированием; без активной ссылки
 * блока нет вовсе.
 *
 * Мастер читает токен из `/display` (ссылка восстанавливается HMAC-ом из
 * секрета и не теряется после перезагрузки), участник — из `/display/visible`,
 * где сервер отдаёт только путь к общему экрану. Пока ссылки нет, игроку
 * показывать нечего: блок не рендерится, чтобы вкладка не пухла от мёртвого
 * контрола.
 *
 * Выпуск/перевыпуск сразу гасит прежний адрес: на ТВ открытый экран
 * перестаёт обновляться и уходит в «недоступно». Статус опрашивается редко
 * (10 с): мастер может отозвать ссылку из другой вкладки, и панель не должна
 * показывать мёртвый адрес до перезагрузки.
 */

interface DisplayStatus {
  active: boolean;
  /** Причина состояния; у участника приходит только из `/display/visible`. */
  state?: DisplayLinkState;
  createdAt?: string;
  expiresAt?: string | null;
  displayable?: boolean;
  token?: string;
  path?: string;
}

type PendingAction = 'rotate' | 'revoke' | null;

export function DisplayLinkBox({
  partyId,
  audience,
  readOnly = false,
  className,
}: {
  partyId: string;
  /** `gm` — панель мастера с управлением ссылкой; `player` — только просмотр. */
  audience: 'gm' | 'player';
  readOnly?: boolean;
  /** Отступы/раскладка места: блок сам по себе без внешних полей. */
  className?: string;
}) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const instance = useInstanceConfig();
  const linkOrigin = instance.links.origin;
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingAction>(null);

  const canManage = audience === 'gm' && !readOnly;
  const endpoint =
    audience === 'gm'
      ? `/api/parties/${partyId}/display`
      : `/api/parties/${partyId}/display/visible`;
  // Тот же опрос, что у остальных панелей стола: пауза в фоне, один запрос,
  // 404/403 останавливают его. Ошибка сети не гасит последний известный
  // статус — ссылка уже показана, и мигать блоком из-за таймаута незачем.
  const statusPoll = usePartyPolling<{ display?: DisplayStatus }>(endpoint, {
    intervalMs: 10_000,
    live: {
      streamUrl: partyEventsPath(partyId),
      topics: [PARTY_TOPICS.display],
    },
  });
  const status = statusPoll.data?.display ?? null;

  const issue = async () => {
    setBusy(true);
    try {
      const response = await fetch(`/api/parties/${partyId}/display`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!response.ok) throw new Error(`display issue ${response.status}`);
      const body = (await response.json()) as {
        token: string;
        path: string;
        createdAt: string;
        expiresAt: string | null;
      };
      statusPoll.setData({
        display: {
          active: true,
          state: 'active',
          displayable: true,
          token: body.token,
          path: body.path,
          createdAt: body.createdAt,
          expiresAt: body.expiresAt,
        },
      });
      toast({ title: t('scenes.screenActive') });
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveFailed') });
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
      statusPoll.setData({ display: { active: false, state: 'none' } });
    } catch {
      toast({ variant: 'destructive', title: t('scenes.saveFailed') });
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const copy = async () => {
    if (!status?.path) return;
    const url = buildDisplayLink(linkOrigin, status.path);
    if (await copyTextToClipboard(url)) {
      toast({ title: t('scenes.screenCopied') });
      return;
    }
    toast({ variant: 'destructive', title: t('scenes.screenCopyFailed') });
  };

  const active = Boolean(status?.active);
  const state: DisplayLinkState = status?.state ?? (active ? 'active' : 'none');
  const displayable = Boolean(status?.displayable && status?.path);
  const showLink = audience === 'gm' || active;

  if (!showLink) return null;

  // Выпустить новую ссылку мастер может, когда её нет или истёк срок. Архив и
  // блокировка владельца гасят экран независимо от ссылки — выпуск запрещён
  // на сервере, поэтому кнопку не показываем.
  const canIssue =
    audience === 'gm' && (state === 'none' || state === 'expired');
  const inactiveHint =
    state === 'expired'
      ? t('scenes.screenExpired')
      : state === 'archived'
        ? t('scenes.screenArchived')
        : state === 'blocked'
          ? t('scenes.screenBlocked')
          : t('scenes.screenIdleHint');

  const url = status?.path ? buildDisplayLink(linkOrigin, status.path) : '';
  const expiry = status?.expiresAt
    ? new Date(status.expiresAt).toLocaleDateString(
        language === 'ru' ? 'ru-RU' : 'en-US',
        { year: 'numeric', month: 'short', day: 'numeric' },
      )
    : null;

  return (
    <section
      data-testid="display-link-box"
      data-audience={audience}
      data-state={state}
      className={cn(
        'border-border bg-background flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg border px-3 py-2',
        className,
      )}
      title={
        active
          ? expiry
            ? t('scenes.screenExpires', { date: expiry })
            : t('scenes.screenUntilRevoked')
          : inactiveHint
      }
    >
      <h3 className="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
        <Link2 className="h-4 w-4" aria-hidden />
        {t('scenes.screen')}
      </h3>
      <Badge variant={active ? 'success' : 'secondary'}>
        {active
          ? t('scenes.screenActive')
          : state === 'none'
            ? t('scenes.screenInactive')
            : t('scenes.screenDead')}
      </Badge>

      {active && displayable ? (
        <code
          data-testid="display-link-url"
          className="bg-muted min-w-0 flex-1 truncate rounded px-2 py-1 text-xs"
        >
          {url}
        </code>
      ) : (
        <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
          {active
            ? audience === 'gm'
              ? t('scenes.screenStale')
              : t('scenes.playerScreenStale')
            : inactiveHint}
        </span>
      )}

      <div className="flex shrink-0 items-center gap-1">
        {active && displayable ? (
          <>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={() => void copy()}
              aria-label={t('scenes.screenCopy')}
              title={t('scenes.screenCopy')}
            >
              <Copy className="h-4 w-4" aria-hidden />
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" asChild>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('scenes.screenOpen')}
                title={t('scenes.screenOpen')}
              >
                <ExternalLink className="h-4 w-4" aria-hidden />
              </a>
            </Button>
          </>
        ) : null}
        {audience === 'gm' ? (
          active ? (
            <>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={busy || !canManage}
                onClick={() => setPending('rotate')}
                aria-label={t('scenes.screenRotate')}
                title={t('scenes.screenRotate')}
              >
                <RefreshCw className="h-4 w-4" aria-hidden />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={busy || !canManage}
                onClick={() => setPending('revoke')}
                aria-label={t('scenes.screenRevoke')}
                title={t('scenes.screenRevoke')}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </>
          ) : canIssue ? (
            <Button
              type="button"
              size="sm"
              disabled={busy || !canManage}
              onClick={() => void issue()}
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden />
              {t('scenes.screenIssue')}
            </Button>
          ) : null
        ) : null}
      </div>

      {audience === 'gm' ? (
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
      ) : null}
    </section>
  );
}
