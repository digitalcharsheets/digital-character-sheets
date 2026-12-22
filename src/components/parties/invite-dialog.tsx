// src/components/parties/invite-dialog.tsx
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';

import { Copy, QrCode, RefreshCw } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChoiceTile } from '@/components/ui/choice-tile';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { copyTextToClipboard } from '@/lib/clipboard';
import { buildInviteLink } from '@/lib/links/origin';
import {
  formatInviteCode,
  GRANT_PRESETS,
  matchGrantPreset,
  type GrantPresetId,
  type PartyMemberView,
  type PartyView,
} from '@/lib/parties/shared';
import { qrSvgDataUrl } from '@/lib/qr-svg';

import { InviteConfirmDialog } from './invite-confirm-dialog';
import { NamedInvitesSection } from './named-invites-section';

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
  /** Код восстановлен из записи; `false` — legacy-код, показать нельзя. */
  displayable?: boolean;
  code?: string;
}

const ACCESS_ROWS = [
  ['notes', 'share.permissionNotes'],
  ['sheetNotes', 'share.permissionSheetNotes'],
  ['backstory', 'share.permissionBackstory'],
  ['quests', 'share.permissionQuests'],
] as const;

const PRESET_ROWS: {
  id: GrantPresetId;
  title:
    | 'parties.presetFull'
    | 'parties.presetNoPersonal'
    | 'parties.presetVisiting';
  description:
    | 'tables.accessSheet'
    | 'parties.presetNoPersonalDesc'
    | 'tables.accessSummary';
}[] = [
  {
    id: 'full',
    title: 'parties.presetFull',
    description: 'tables.accessSheet',
  },
  {
    id: 'noPersonal',
    title: 'parties.presetNoPersonal',
    description: 'parties.presetNoPersonalDesc',
  },
  {
    id: 'visitingCard',
    title: 'parties.presetVisiting',
    description: 'tables.accessSummary',
  },
];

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
  members,
  onSettingsChanged,
  onIssue,
  onRevoke,
  onReissue,
}: {
  party: PartyView;
  invite: InviteInfo | null;
  /** `undefined` — статус ещё грузится; `active: false` — кода нет. */
  status: InviteStatus | undefined;
  busy: boolean;
  error: boolean;
  /**
   * Участники и обновление настроек включают пресеты доступа: экран создания
   * стола их не показывает, потому что настройка ещё не про кого.
   */
  members?: PartyMemberView[];
  onSettingsChanged?: (party: PartyView) => void;
  onIssue: () => void;
  /** Отзыв активного кода; `undefined` — режим экрана создания стола. */
  onRevoke?: () => void;
  /** Перевыпуск с подтверждением; `undefined` — режим создания стола. */
  onReissue?: () => void;
}) {
  const { t, tPlural } = useTranslation();
  const { toast } = useToast();
  const instance = useInstanceConfig();
  const [copied, setCopied] = useState(false);
  const [presetBusy, setPresetBusy] = useState<GrantPresetId | null>(null);
  const [presetFailed, setPresetFailed] = useState(false);
  const linkRef = useRef<HTMLInputElement>(null);

  const joinUrl = useMemo(() => {
    if (!invite) return '';
    return buildInviteLink(instance.links.origin, invite.code);
  }, [invite, instance.links.origin]);

  const qr = useMemo(() => (joinUrl ? qrSvgDataUrl(joinUrl) : ''), [joinUrl]);

  const copyLink = async () => {
    if (await copyTextToClipboard(joinUrl)) {
      setCopied(true);
      toast({ title: t('tables.inviteCopied') });
      return;
    }
    // Копирование не удалось: выделяем ссылку, чтобы её можно было забрать
    // вручную, и объясняем это тостом.
    linkRef.current?.focus();
    linkRef.current?.select();
    toast({
      title: t('common.error'),
      description: t('tables.inviteCopyFailed'),
      variant: 'destructive',
    });
  };

  const access = party.settings.defaultGrant;

  /**
   * Пресет меняет только `defaultGrant` через PATCH: уже выданные гранты
   * сохраняют свои режим и разделы, как и обещает подсказка.
   */
  const applyPreset = async (id: GrantPresetId) => {
    if (presetBusy) return;
    setPresetBusy(id);
    setPresetFailed(false);
    try {
      const response = await fetch(`/api/parties/${party.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          settings: { ...party.settings, defaultGrant: GRANT_PRESETS[id] },
        }),
      });
      if (!response.ok) throw new Error(`preset_${response.status}`);
      const body = (await response.json()) as { party: PartyView };
      onSettingsChanged?.(body.party);
      toast({ title: t('parties.presetApplied') });
    } catch {
      setPresetFailed(true);
      toast({
        title: t('common.error'),
        description: t('parties.presetFailed'),
        variant: 'destructive',
      });
    } finally {
      setPresetBusy(null);
    }
  };

  const currentPreset = members === undefined ? null : matchGrantPreset(access);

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
              value={formatInviteCode(invite.code)}
              className="font-mono text-lg tracking-[0.2em]"
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="invite-link">{t('tables.inviteLinkLabel')}</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                ref={linkRef}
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

      {members !== undefined && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t('parties.presetTitle')}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {PRESET_ROWS.map((preset) => (
              <ChoiceTile
                key={preset.id}
                title={t(preset.title)}
                description={t(preset.description)}
                selected={currentPreset === preset.id}
                disabled={presetBusy !== null}
                testId={`invite-preset-${preset.id}`}
                onClick={() => void applyPreset(preset.id)}
              />
            ))}
          </div>
          <p className="text-muted-foreground text-xs">
            {t('parties.presetHint')}
          </p>
          {presetFailed && (
            <p
              className="text-destructive-soft-foreground text-sm"
              role="alert"
            >
              {t('parties.presetFailed')}
            </p>
          )}

          <NamedInvitesSection partyId={party.id} />

          <div className="rounded-lg border p-3">
            <p className="text-sm font-medium">{t('parties.joinedTitle')}</p>
            {members.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {t('parties.noPlayersYet')}
              </p>
            ) : (
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {members.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center gap-1.5 text-sm"
                  >
                    <span>{member.displayName}</span>
                    <Badge
                      variant={member.role === 'gm' ? 'default' : 'secondary'}
                    >
                      {member.role === 'gm'
                        ? t('parties.roleGm')
                        : t('parties.rolePlayer')}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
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

      {invite && onRevoke && onReissue ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onReissue}
            disabled={busy}
            data-testid="invite-reissue"
          >
            <RefreshCw aria-hidden className="mr-2 h-4 w-4" />
            {t('tables.inviteReissue')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={onRevoke}
            disabled={busy}
            data-testid="invite-revoke"
          >
            {t('tables.inviteRevoke')}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          // На экране создания стола главное действие — «Открыть стол», поэтому
          // выпуск нового кода там вторичный; в диалоге стола он остаётся primary.
          variant={onRevoke && onReissue ? 'default' : 'outline'}
          onClick={onIssue}
          disabled={busy}
          data-testid="invite-issue"
        >
          <RefreshCw aria-hidden className="mr-2 h-4 w-4" />
          {busy ? t('tables.creating') : t('tables.inviteNewCode')}
        </Button>
      )}
    </div>
  );
}

/**
 * Диалог приглашения на странице стола/списка. Статус без кода читается при
 * открытии; сам код появляется только после выпуска.
 */
export function InviteDialog({
  party,
  members,
  open,
  onOpenChange,
  onSettingsChanged,
}: {
  party: PartyView;
  /** Передан — диалог показывает пресеты доступа и уже вступивших. */
  members?: PartyMemberView[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSettingsChanged?: (party: PartyView) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [status, setStatus] = useState<InviteStatus | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState<'revoke' | 'reissue' | null>(null);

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
          ...(typeof body.displayable === 'boolean'
            ? { displayable: body.displayable }
            : {}),
          ...(typeof body.code === 'string' ? { code: body.code } : {}),
        });
        // Код восстановлен из записи: показываем его сразу, не заставляя
        // мастера перевыпускать рабочий код, чтобы просто увидеть ссылку.
        if (body.active && body.displayable && body.code && body.expiresAt) {
          setInvite(
            toInviteInfo({
              code: body.code,
              expiresAt: body.expiresAt,
              maxUses: body.maxUses ?? 1,
              uses: body.uses,
            }),
          );
        }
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
      setConfirm(null);
    }
    onOpenChange(next);
  };

  const issue = async () => {
    setBusy(true);
    setError(false);
    try {
      setInvite(await requestInviteCode(party.id));
      setStatus({ active: true, displayable: true });
      toast({ title: t('tables.inviteReissued') });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const revoke = async () => {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/parties/${encodeURIComponent(party.id)}/invite`,
        { method: 'DELETE' },
      );
      if (!response.ok) throw new Error(`invite_${response.status}`);
      setInvite(null);
      setStatus({ active: false });
      toast({ title: t('tables.inviteRevoked') });
    } catch {
      setError(true);
      toast({
        title: t('common.error'),
        description: t('tables.inviteActionFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-lg"
        data-testid="invite-dialog"
      >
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
          members={members}
          onSettingsChanged={onSettingsChanged}
          onIssue={() => void issue()}
          onRevoke={() => setConfirm('revoke')}
          onReissue={() => setConfirm('reissue')}
        />
        <InviteConfirmDialog
          kind={confirm}
          onOpenChange={(open) => !open && setConfirm(null)}
          onConfirm={() => {
            if (confirm === 'revoke') void revoke();
            else if (confirm === 'reissue') void issue();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
