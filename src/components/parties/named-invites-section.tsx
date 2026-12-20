// src/components/parties/named-invites-section.tsx
'use client';

import { useRef, useState } from 'react';

import { Copy, Plus } from 'lucide-react';

import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { copyTextToClipboard } from '@/lib/clipboard';
import { buildInviteLink } from '@/lib/links/origin';
import {
  formatInviteCode,
  type NamedInviteStatus,
  type NamedInviteView,
} from '@/lib/parties/shared';

const STATUS_VARIANT: Record<
  NamedInviteStatus,
  'warning' | 'success' | 'secondary'
> = {
  pending: 'warning',
  accepted: 'success',
  expired: 'secondary',
  revoked: 'secondary',
};

const STATUS_LABEL = {
  pending: 'parties.invitePending',
  accepted: 'parties.inviteAccepted',
  expired: 'parties.inviteExpired',
  revoked: 'parties.inviteRevokedStatus',
} as const;

/**
 * ─── LANDMARK: NAMED INVITES ─────────────────────────────────────────────
 * Именные одноразовые приглашения: выпуск на конкретного игрока, список
 * активных и отзыв. Код показывается один раз — сразу после выпуска — и
 * копируется ссылкой; в списке его нет, на диске только HMAC.
 *
 * API по-прежнему отдаёт записи со статусами (revoked/accepted/expired
 * хранятся 7 дней для аудита и авточистки), но UI показывает только
 * `pending`: терминальное приглашение исчезает из списка сразу, а вступившие
 * участники видны в отдельном блоке «Уже вступили».
 *
 * Раздел живёт в диалоге приглашения и грузится только там (создание стола
 * показывает общий код без списка).
 */
export function NamedInvitesSection({ partyId }: { partyId: string }) {
  const { t, tUnsafe } = useTranslation();
  const { toast } = useToast();
  const instance = useInstanceConfig();
  const invites = useTableResource<{
    invites: NamedInviteView[];
    limit: number;
  }>(`/api/parties/${partyId}/invites`, true, 4_000);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [issued, setIssued] = useState<{ code: string; label: string } | null>(
    null,
  );
  const codeRef = useRef<HTMLInputElement>(null);

  const items = (invites.data?.invites ?? []).filter(
    (invite) => invite.status === 'pending',
  );

  const create = async () => {
    const trimmed = label.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/parties/${partyId}/invites`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ label: trimmed }),
      });
      if (!response.ok) throw new Error(`named_invite_${response.status}`);
      const body = (await response.json()) as {
        code: string;
        invite: NamedInviteView;
      };
      setIssued({ code: body.code, label: body.invite.label });
      setLabel('');
      invites.reload();
      toast({ title: t('parties.namedInviteCreated') });
    } catch {
      setFailed(true);
      toast({
        title: t('common.error'),
        description: t('parties.namedInviteFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (invite: NamedInviteView) => {
    const response = await fetch(
      `/api/parties/${partyId}/invites/${encodeURIComponent(invite.id)}`,
      { method: 'DELETE' },
    ).catch(() => null);
    if (!response?.ok) {
      toast({
        title: t('common.error'),
        description: t('parties.namedInviteRevokeFailed'),
        variant: 'destructive',
      });
      return;
    }
    if (issued && invites.data) {
      // Отозвали только что выпущенный код — убираем и подсказку с ссылкой.
      const stillPending = invites.data.invites.some(
        (item) => item.id === invite.id && item.status === 'pending',
      );
      if (stillPending) setIssued(null);
    }
    invites.reload();
    toast({ title: t('parties.namedInviteRevoked') });
  };

  const copyIssued = async () => {
    if (!issued) return;
    const link = buildInviteLink(instance.links.origin, issued.code);
    if (await copyTextToClipboard(link)) {
      toast({ title: t('tables.inviteCopied') });
      return;
    }
    // Ссылку собрать вручную нельзя, поэтому выделяем показанный код —
    // его можно переслать или открыть вручную.
    codeRef.current?.focus();
    codeRef.current?.select();
    toast({
      title: t('common.error'),
      description: t('tables.inviteCopyFailed'),
      variant: 'destructive',
    });
  };

  return (
    <div
      className="space-y-3 rounded-lg border p-3"
      data-testid="named-invites"
    >
      <div>
        <p className="text-sm font-medium">{t('parties.namedInvitesTitle')}</p>
        <p className="text-muted-foreground text-xs">
          {t('parties.namedInvitesHint')}
        </p>
      </div>

      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <div className="flex-1 space-y-1">
          <Label htmlFor="named-invite-label">
            {t('parties.namedInviteLabel')}
          </Label>
          <Input
            id="named-invite-label"
            data-testid="named-invite-label"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            maxLength={40}
            placeholder={t('parties.namedInviteLabelPlaceholder')}
          />
        </div>
        <Button
          type="submit"
          size="sm"
          disabled={!label.trim() || busy}
          data-testid="named-invite-create"
        >
          <Plus aria-hidden className="mr-2 h-4 w-4" />
          {t('parties.namedInviteCreate')}
        </Button>
      </form>

      {failed && (
        <p className="text-destructive-soft-foreground text-sm" role="alert">
          {t('parties.namedInviteFailed')}
        </p>
      )}

      {issued && (
        <div className="bg-muted/50 space-y-2 rounded-md border p-2">
          <p className="text-xs font-medium">
            {t('parties.namedInviteCodeTitle', { label: issued.label })}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              ref={codeRef}
              readOnly
              value={formatInviteCode(issued.code)}
              data-testid="named-invite-code"
              className="font-mono text-sm tracking-[0.2em]"
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void copyIssued()}
              data-testid="named-invite-copy"
            >
              <Copy aria-hidden className="mr-2 h-4 w-4" />
              {t('tables.inviteCopy')}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            {t('parties.namedInviteShownOnce')}
          </p>
        </div>
      )}

      <div>
        {invites.loading ? (
          <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t('parties.namedInviteEmpty')}
          </p>
        ) : (
          <ul
            className="divide-border divide-y"
            data-testid="named-invite-list"
          >
            {items.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-2 py-1.5 first:pt-0 last:pb-0"
                data-testid="named-invite-row"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">{invite.label}</span>
                  <Badge variant={STATUS_VARIANT[invite.status]}>
                    {tUnsafe(STATUS_LABEL[invite.status])}
                  </Badge>
                </div>
                {invite.status === 'pending' && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="text-destructive-soft-foreground"
                    onClick={() => void revoke(invite)}
                    data-testid="named-invite-revoke"
                  >
                    {t('parties.namedInviteRevoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {invites.data && invites.data.limit > 0 && (
        <p className="text-muted-foreground text-xs">
          {t('parties.namedInviteLimit', { limit: invites.data.limit })}
        </p>
      )}
    </div>
  );
}
