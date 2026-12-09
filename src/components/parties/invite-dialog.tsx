// src/components/parties/invite-dialog.tsx
'use client';

import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';

import { Copy, QrCode, RefreshCw } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { PartyView } from '@/lib/parties/types';
import { qrSvgDataUrl } from '@/lib/qr-svg';
import { joinPath } from '@/lib/routes';

/** Код приглашения, показанный один раз (ответ POST /invite). */
export interface InviteInfo {
  code: string;
  expiresAt: string;
  uses: number;
  maxUses: number;
  /**
   * Сколько дней осталось на момент получения кода. Считается в обработчике
   * ответа, а не при рендере: `Date.now()` в рендере делает компонент
   * нечистым и снимок зависимым от момента кадра.
   */
  daysLeft?: number;
}

interface InviteStatus {
  active: boolean;
  expiresAt?: string;
  uses?: number;
  maxUses?: number;
}

const ACCESS_ROWS = [
  ['notes', 'share.permissionNotes'],
  ['sheetNotes', 'share.permissionSheetNotes'],
  ['backstory', 'share.permissionBackstory'],
  ['quests', 'share.permissionQuests'],
] as const;

/**
 * Содержимое приглашения: код, ссылка, QR и краткая сводка доступа.
 *
 * Код существует только в ответе на выпуск: на диске лежит HMAC, поэтому
 * повторно показать старый код нельзя — UI честно предлагает выпустить новый
 * (старый при этом перестаёт работать). Ссылка и QR собираются из текущего
 * origin, а не из конфига: приглашение должно вести на тот же стенд, где
 * мастер его выдал.
 */
/**
 * Привести ответ сервера к состоянию панели. `daysLeft` считается здесь, а не
 * при рендере: `Date.now()` в рендере делает компонент нечистым.
 */
export function toInviteInfo(input: {
  code: string;
  expiresAt: string;
  maxUses: number;
  uses?: number;
}): InviteInfo {
  return {
    code: input.code,
    expiresAt: input.expiresAt,
    uses: input.uses ?? 0,
    maxUses: input.maxUses,
    daysLeft: Math.max(
      1,
      Math.round((Date.parse(input.expiresAt) - Date.now()) / 86_400_000),
    ),
  };
}

/** Выпустить новый код. Общий путь для диалога и экрана создания стола. */
export async function requestInviteCode(partyId: string): Promise<InviteInfo> {
  const response = await fetch(
    `/api/parties/${encodeURIComponent(partyId)}/invite`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    },
  );
  if (!response.ok) throw new Error(`invite_${response.status}`);
  return toInviteInfo(
    (await response.json()) as {
      code: string;
      expiresAt: string;
      maxUses: number;
    },
  );
}

export function InvitePanel({
  party,
  invite,
  status,
  busy,
  error,
  onIssue,
}: {
  party: PartyView;
  invite: InviteInfo | null;
  /** `undefined` — статус ещё грузится; `active: false` — кода нет. */
  status: InviteStatus | undefined;
  busy: boolean;
  error: boolean;
  onIssue: () => void;
}) {
  const { t, tPlural } = useTranslation();
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const joinUrl = useMemo(() => {
    if (!invite || typeof window === 'undefined') return '';
    return `${window.location.origin}${joinPath(invite.code)}`;
  }, [invite]);

  const qr = useMemo(() => (joinUrl ? qrSvgDataUrl(joinUrl) : ''), [joinUrl]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      toast({ title: t('tables.inviteCopied') });
    } catch {
      toast({
        title: t('common.error'),
        description: t('tables.inviteCopyFailed'),
        variant: 'destructive',
      });
    }
  };

  const access = party.settings.defaultGrant;

  return (
    <div className="space-y-4" data-testid="invite-panel">
      {invite ? (
        <>
          <div className="space-y-2">
            <Label htmlFor="invite-code">{t('tables.inviteCodeLabel')}</Label>
            <Input
              id="invite-code"
              data-testid="invite-code"
              readOnly
              value={invite.code}
              className="font-mono text-lg tracking-[0.2em]"
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="invite-link">{t('tables.inviteLinkLabel')}</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="invite-link"
                data-testid="invite-link"
                readOnly
                value={joinUrl}
                className="font-mono text-xs"
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => void copyLink()}
                className="shrink-0"
                data-testid="invite-copy"
              >
                <Copy aria-hidden className="mr-2 h-4 w-4" />
                {copied ? t('tables.inviteCopied') : t('tables.inviteCopy')}
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-4">
            {qr && (
              <Image
                src={qr}
                alt={t('tables.inviteQrAlt')}
                data-testid="invite-qr"
                width={160}
                height={160}
                unoptimized
                className="border-border rounded-md border"
              />
            )}
            <ul className="text-muted-foreground space-y-1 text-sm">
              <li>
                {t('tables.inviteUses', {
                  used: invite.uses,
                  max: invite.maxUses,
                })}
              </li>
              <li>{tPlural('tables.inviteExpiresIn', invite.daysLeft ?? 7)}</li>
            </ul>
          </div>
        </>
      ) : (
        <p
          className="text-muted-foreground text-sm"
          data-testid="invite-status"
        >
          {status === undefined
            ? t('tables.loading')
            : status.active
              ? t('tables.inviteHidden')
              : t('tables.inviteNone')}
        </p>
      )}

      {error && (
        <Alert variant="destructive">
          <QrCode aria-hidden className="h-4 w-4" />
          <AlertDescription>{t('tables.inviteError')}</AlertDescription>
        </Alert>
      )}

      <div className="rounded-lg border p-3">
        <p className="text-sm font-medium">{t('tables.inviteAccessTitle')}</p>
        <p className="text-muted-foreground text-sm">
          {access.mode === 'summary'
            ? t('tables.accessSummary')
            : t('tables.accessSheet')}
        </p>
        {access.mode === 'sheet' && (
          <ul className="text-muted-foreground mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {ACCESS_ROWS.filter(([key]) => access.permissions[key]).map(
              ([key, label]) => (
                <li key={key}>{t(label)}</li>
              ),
            )}
          </ul>
        )}
      </div>

      <Button
        type="button"
        onClick={onIssue}
        disabled={busy}
        data-testid="invite-issue"
      >
        <RefreshCw aria-hidden className="mr-2 h-4 w-4" />
        {busy ? t('tables.creating') : t('tables.inviteNewCode')}
      </Button>
    </div>
  );
}

/**
 * Диалог приглашения на странице стола/списка. Статус без кода читается при
 * открытии; сам код появляется только после выпуска.
 */
export function InviteDialog({
  party,
  open,
  onOpenChange,
}: {
  party: PartyView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [status, setStatus] = useState<InviteStatus | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetch(`/api/parties/${party.id}/invite`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error(`invite_${response.status}`);
        return (await response.json()) as InviteStatus & { success: boolean };
      })
      .then((body) => {
        if (!active) return;
        setStatus({
          active: body.active === true,
          ...(body.expiresAt ? { expiresAt: body.expiresAt } : {}),
          ...(typeof body.uses === 'number' ? { uses: body.uses } : {}),
          ...(typeof body.maxUses === 'number'
            ? { maxUses: body.maxUses }
            : {}),
        });
      })
      .catch(() => {
        if (active) setStatus({ active: false });
      });
    return () => {
      active = false;
    };
  }, [open, party.id]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setInvite(null);
      setStatus(undefined);
      setError(false);
      setBusy(false);
    }
    onOpenChange(next);
  };

  const issue = async () => {
    setBusy(true);
    setError(false);
    try {
      setInvite(await requestInviteCode(party.id));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="invite-dialog">
        <DialogHeader>
          <DialogTitle>{t('tables.inviteTitle')}</DialogTitle>
          <DialogDescription>{t('tables.inviteDescription')}</DialogDescription>
        </DialogHeader>
        <InvitePanel
          party={party}
          invite={invite}
          status={status}
          busy={busy}
          error={error}
          onIssue={() => void issue()}
        />
      </DialogContent>
    </Dialog>
  );
}
