'use client';

import { useEffect, useRef, useState } from 'react';

import { Check, Copy, Share2 } from 'lucide-react';

import { ShareActions } from '@/components/share/share-actions';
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
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { copyTextToClipboard } from '@/lib/clipboard';
import { buildShareLink } from '@/lib/links/origin';
import { sharePath } from '@/lib/routes';
import {
  DEFAULT_SHARE_PERMISSIONS,
  sharePermissionsEqual,
  type SharePermissionKey,
  type SharePermissions,
} from '@/lib/share-permissions';

/**
 * ─── LANDMARK: SHARE DIALOG ─────────────────────────────────────────────────
 * Управление гостевой ссылкой на лист. Токен показывается только в ответе
 * POST: на диске лежит SHA-256, поэтому после закрытия диалога ссылку нельзя
 * «посмотреть» — только перевыпустить. Это осознанный компромисс.
 *
 * Права на необязательные разделы (заметки, заметки на листе, предыстория,
 * журнал заданий) сохраняются отдельным PATCH: так владелец может закрыть
 * лишнее, не ломая уже отправленный URL. Перевыпуск ссылки по-прежнему
 * заменяет старую запись целиком.
 *
 * Перед созданием вызывается `onBeforeCreate`: страница сбрасывает активное
 * поле и ждёт очередь сохранений, иначе ссылка показала бы версию до последней
 * правки.
 */
interface ShareDialogProps {
  characterId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBeforeCreate?: () => Promise<void> | void;
}

interface ShareStatusResponse {
  active: boolean;
  createdAt?: string;
  expiresAt?: string | null;
  includeHistory?: boolean;
  permissions?: SharePermissions;
}

interface ShareCreatedResponse {
  token: string;
  path: string;
  createdAt: string;
  expiresAt: string | null;
  includeHistory?: boolean;
  permissions?: SharePermissions;
}

type ExpiryValue = '7' | '30' | '90' | 'never';
type ConfirmAction = 'revoke' | 'regenerate';

function PermissionOption({
  id,
  checked,
  onChange,
  label,
  hint,
  disabled,
  testId,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint: string;
  disabled: boolean;
  testId: string;
}) {
  return (
    <div className="flex items-start gap-2 rounded-md border p-3">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onChange(value === true)}
        disabled={disabled}
        data-testid={testId}
      />
      <div className="space-y-1">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <p className="text-muted-foreground text-xs">{hint}</p>
      </div>
    </div>
  );
}

export function ShareDialog({
  characterId,
  open,
  onOpenChange,
  onBeforeCreate,
}: ShareDialogProps) {
  const { t, language } = useTranslation();
  const instance = useInstanceConfig();
  const [status, setStatus] = useState<ShareStatusResponse | null>(null);
  const [created, setCreated] = useState<
    (ShareCreatedResponse & { url: string }) | null
  >(null);
  const [expiry, setExpiry] = useState<ExpiryValue>('30');
  const [permissions, setPermissions] = useState<SharePermissions>({
    ...DEFAULT_SHARE_PERMISSIONS,
  });
  const [savedPermissions, setSavedPermissions] = useState<SharePermissions>({
    ...DEFAULT_SHARE_PERMISSIONS,
  });
  const [includeHistory, setIncludeHistory] = useState(false);
  const [savedIncludeHistory, setSavedIncludeHistory] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(
    null,
  );
  const linkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;

    let active = true;
    void fetch(`/api/characters/${encodeURIComponent(characterId)}/share`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        const body = (await res
          .json()
          .catch(() => null)) as ShareStatusResponse | null;
        if (!res.ok || !body) throw new Error('share_status_failed');
        if (!active) return;
        const loadedPermissions = body.permissions ?? DEFAULT_SHARE_PERMISSIONS;
        setStatus(body);
        setPermissions({ ...loadedPermissions });
        setSavedPermissions({ ...loadedPermissions });
        const loadedHistory = body.includeHistory === true;
        setIncludeHistory(loadedHistory);
        setSavedIncludeHistory(loadedHistory);
      })
      .catch(() => {
        if (active) setError(t('share.loadError'));
      });

    return () => {
      active = false;
    };
  }, [open, characterId, t]);

  const loading = status === null && error === null;

  /**
   * Закрытие сбрасывает и статус, и показанный токен: на диске его нет, а
   * держать его в состоянии закрытого диалога бессмысленно и небезопасно.
   */
  const handleOpenChange = (isOpen: boolean): void => {
    if (!isOpen) {
      setStatus(null);
      setCreated(null);
      setCopied(false);
      setError(null);
      setSettingsSaved(false);
      setPermissions({ ...DEFAULT_SHARE_PERMISSIONS });
      setSavedPermissions({ ...DEFAULT_SHARE_PERMISSIONS });
      setIncludeHistory(false);
      setSavedIncludeHistory(false);
      setConfirmAction(null);
    }
    onOpenChange(isOpen);
  };

  const formatDate = (iso: string | null | undefined): string => {
    if (!iso) return t('share.expiresNever');
    return new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  };

  const expiresInDays = (): number | null =>
    expiry === 'never' ? null : Number(expiry);

  const settingsDirty =
    !sharePermissionsEqual(permissions, savedPermissions) ||
    includeHistory !== savedIncludeHistory;

  const setPermission = (key: SharePermissionKey, value: boolean) => {
    setSettingsSaved(false);
    setPermissions((previous) => ({ ...previous, [key]: value }));
  };

  const createLink = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    setSettingsSaved(false);
    try {
      await onBeforeCreate?.();
      const res = await fetch(
        `/api/characters/${encodeURIComponent(characterId)}/share`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            expiresInDays: expiresInDays(),
            includeHistory,
            permissions,
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as
        (Partial<ShareCreatedResponse> & { reason?: string }) | null;
      if (!res.ok || !body?.token) {
        setError(
          body?.reason === 'invalid_expiry'
            ? t('share.expiryError')
            : body?.reason === 'invalid_permissions'
              ? t('share.permissionsError')
              : t('share.createError'),
        );
        return;
      }

      const createdPermissions = body.permissions ?? permissions;
      const result: ShareCreatedResponse & { url: string } = {
        token: body.token,
        path: body.path ?? sharePath(body.token),
        createdAt: body.createdAt ?? new Date().toISOString(),
        expiresAt: body.expiresAt ?? null,
        includeHistory: body.includeHistory === true,
        permissions: createdPermissions,
        url: '',
      };
      result.url = buildShareLink(instance.links.origin, result.path);
      setCreated(result);
      setPermissions({ ...createdPermissions });
      setSavedPermissions({ ...createdPermissions });
      setIncludeHistory(result.includeHistory === true);
      setSavedIncludeHistory(result.includeHistory === true);
      setStatus({
        active: true,
        createdAt: result.createdAt,
        expiresAt: result.expiresAt,
        includeHistory: result.includeHistory === true,
        permissions: createdPermissions,
      });

      if (await copyTextToClipboard(result.url)) {
        setCopied(true);
      } else {
        // Буфер обмена недоступен даже через fallback: ссылка остаётся в
        // input, а ошибка подсказывает выделить её вручную.
        setError(t('share.copyFailed'));
      }
    } catch {
      setError(t('share.createError'));
    } finally {
      setBusy(false);
    }
  };

  const saveSettings = async (): Promise<void> => {
    if (busy || !settingsDirty) return;
    setBusy(true);
    setError(null);
    setSettingsSaved(false);
    try {
      const res = await fetch(
        `/api/characters/${encodeURIComponent(characterId)}/share`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ permissions, includeHistory }),
        },
      );
      const body = (await res.json().catch(() => null)) as
        (Partial<ShareStatusResponse> & { reason?: string }) | null;
      if (!res.ok || !body) {
        setError(
          body?.reason === 'invalid_permissions'
            ? t('share.permissionsError')
            : body?.reason === 'share_not_found'
              ? t('share.notActiveError')
              : t('share.updateError'),
        );
        return;
      }

      const nextPermissions = body.permissions ?? permissions;
      const nextHistory = body.includeHistory === true;
      setPermissions({ ...nextPermissions });
      setSavedPermissions({ ...nextPermissions });
      setIncludeHistory(nextHistory);
      setSavedIncludeHistory(nextHistory);
      setStatus((previous) =>
        previous
          ? {
              ...previous,
              permissions: nextPermissions,
              includeHistory: nextHistory,
            }
          : previous,
      );
      setCreated((previous) =>
        previous
          ? {
              ...previous,
              permissions: nextPermissions,
              includeHistory: nextHistory,
            }
          : previous,
      );
      setSettingsSaved(true);
    } catch {
      setError(t('share.updateError'));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async (): Promise<void> => {
    if (!created) return;
    if (await copyTextToClipboard(created.url)) {
      setCopied(true);
      setError(null);
      return;
    }
    setError(t('share.copyFailed'));
    linkRef.current?.focus();
    linkRef.current?.select();
  };

  const revokeLink = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/characters/${encodeURIComponent(characterId)}/share`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        setError(t('share.revokeError'));
        return;
      }
      setCreated(null);
      setStatus({ active: false });
      setSettingsSaved(false);
      setPermissions({ ...DEFAULT_SHARE_PERMISSIONS });
      setSavedPermissions({ ...DEFAULT_SHARE_PERMISSIONS });
      setIncludeHistory(false);
      setSavedIncludeHistory(false);
    } catch {
      setError(t('share.revokeError'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (): Promise<void> => {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'revoke') await revokeLink();
    else if (action === 'regenerate') await createLink();
  };

  const linkUrl = created?.url;
  const active = status?.active === true;

  const settingsPanel = (
    <div className="space-y-3" data-testid="share-permissions">
      <div className="space-y-1">
        <p className="text-sm font-medium">{t('share.permissionsTitle')}</p>
        <p className="text-muted-foreground text-xs">
          {t('share.permissionsHint')}
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <PermissionOption
          id="share-permission-notes"
          checked={permissions.notes}
          onChange={(value) => setPermission('notes', value)}
          label={t('share.permissionNotes')}
          hint={t('share.permissionNotesHint')}
          disabled={busy}
          testId="share-permission-notes"
        />
        <PermissionOption
          id="share-permission-sheet-notes"
          checked={permissions.sheetNotes}
          onChange={(value) => setPermission('sheetNotes', value)}
          label={t('share.permissionSheetNotes')}
          hint={t('share.permissionSheetNotesHint')}
          disabled={busy}
          testId="share-permission-sheet-notes"
        />
        <PermissionOption
          id="share-permission-backstory"
          checked={permissions.backstory}
          onChange={(value) => setPermission('backstory', value)}
          label={t('share.permissionBackstory')}
          hint={t('share.permissionBackstoryHint')}
          disabled={busy}
          testId="share-permission-backstory"
        />
        <PermissionOption
          id="share-permission-quests"
          checked={permissions.quests}
          onChange={(value) => setPermission('quests', value)}
          label={t('share.permissionQuests')}
          hint={t('share.permissionQuestsHint')}
          disabled={busy}
          testId="share-permission-quests"
        />
      </div>

      <div className="flex items-start gap-2 rounded-md border p-3">
        <Checkbox
          id="share-include-history"
          checked={includeHistory}
          onCheckedChange={(value) => {
            setSettingsSaved(false);
            setIncludeHistory(value === true);
          }}
          disabled={busy}
          data-testid="share-include-history"
        />
        <div className="space-y-1">
          <label
            htmlFor="share-include-history"
            className="text-sm font-medium"
          >
            {t('share.includeHistory')}
          </label>
          <p className="text-muted-foreground text-xs">
            {t('share.includeHistoryHint')}
          </p>
        </div>
      </div>

      {active && (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void saveSettings()}
            disabled={busy || !settingsDirty}
            data-testid="share-save-permissions"
          >
            {t('share.savePermissions')}
          </Button>
          {settingsSaved && (
            <span
              className="text-muted-foreground text-xs"
              data-testid="share-permissions-saved"
            >
              {t('share.permissionsSaved')}
            </span>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-[560px]" data-testid="share-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-center gap-2 sm:justify-start">
              <Share2 className="h-5 w-5" />
              {t('share.dialogTitle')}
            </DialogTitle>
            <DialogDescription>
              {t('share.dialogDescription')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <p className="text-muted-foreground text-sm">
              {t('share.warning')}
            </p>

            {error && (
              <p
                className="text-destructive-soft-foreground text-sm"
                role="alert"
              >
                {error}
              </p>
            )}

            {loading ? (
              <p className="text-muted-foreground text-sm">
                {t('common.loading')}
              </p>
            ) : (
              <div className="space-y-4">
                {linkUrl ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium">{t('share.active')}</p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        ref={linkRef}
                        readOnly
                        value={linkUrl}
                        aria-label={t('share.copy')}
                        data-testid="share-link"
                        className="font-mono text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => void copyLink()}
                        data-testid="share-copy"
                      >
                        {copied ? (
                          <Check className="mr-2 h-4 w-4" />
                        ) : (
                          <Copy className="mr-2 h-4 w-4" />
                        )}
                        {copied ? t('share.copied') : t('share.copy')}
                      </Button>
                    </div>
                    <p className="text-muted-foreground text-xs">
                      {t('share.linkOnce')}
                    </p>
                    {created?.expiresAt && (
                      <p className="text-muted-foreground text-xs">
                        {t('share.expiresAt')}: {formatDate(created.expiresAt)}
                      </p>
                    )}
                    <ShareActions
                      busy={busy}
                      onRegenerate={() => setConfirmAction('regenerate')}
                      onRevoke={() => setConfirmAction('revoke')}
                    />
                  </div>
                ) : active && status ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium">
                      {t('share.statusActive')}
                    </p>
                    {status.createdAt && (
                      <p className="text-muted-foreground text-sm">
                        {t('share.createdAt')}: {formatDate(status.createdAt)}
                      </p>
                    )}
                    <p className="text-muted-foreground text-sm">
                      {t('share.expiresAt')}: {formatDate(status.expiresAt)}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {t('share.linkOnce')}
                    </p>
                    <ShareActions
                      busy={busy}
                      onRegenerate={() => setConfirmAction('regenerate')}
                      onRevoke={() => setConfirmAction('revoke')}
                    />
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-muted-foreground text-sm">
                      {t('share.noActive')}
                    </p>
                    <div className="space-y-2">
                      <label
                        className="text-sm font-medium"
                        htmlFor="share-expiry"
                      >
                        {t('share.expiryLabel')}
                      </label>
                      <Select
                        value={expiry}
                        onValueChange={(value) =>
                          setExpiry(value as ExpiryValue)
                        }
                        disabled={busy}
                      >
                        <SelectTrigger id="share-expiry">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="7">
                            {t('share.expires7')}
                          </SelectItem>
                          <SelectItem value="30">
                            {t('share.expires30')}
                          </SelectItem>
                          <SelectItem value="90">
                            {t('share.expires90')}
                          </SelectItem>
                          <SelectItem value="never">
                            {t('share.expiresNever')}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                {settingsPanel}

                {!active && (
                  <Button
                    type="button"
                    onClick={() => void createLink()}
                    disabled={busy}
                    data-testid="share-create"
                  >
                    <Share2 className="mr-2 h-4 w-4" />
                    {t('share.create')}
                  </Button>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              {t('common.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={confirmAction !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setConfirmAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction === 'revoke'
                ? t('share.revokeConfirmTitle')
                : t('share.regenerateConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction === 'revoke'
                ? t('share.revokeConfirmDesc')
                : t('share.regenerateConfirmDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirm()}>
              {confirmAction === 'revoke'
                ? t('share.revoke')
                : t('share.regenerate')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
