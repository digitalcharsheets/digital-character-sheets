'use client';

import { useRef, useState } from 'react';

import { ShieldCheck } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';

interface ReauthResponse {
  success?: boolean;
  active?: boolean;
  expiresAt?: string;
  error?: string;
  reason?: string;
}

const REASON_KEYS = {
  invalid_password: 'settings.reauthInvalidPassword',
  totp_invalid: 'settings.reauthTotpInvalid',
  totp_unavailable: 'settings.reauthTotpUnavailable',
} as const;

/**
 * ─── LANDMARK: REAUTH DIALOG ────────────────────────────────────────────────
 * Явное подтверждение личности перед защищёнными действиями: пароль и, если
 * включён TOTP, код. Успех открывает окно на 10 минут на сервере; диалог не
 * держит пароль в состоянии после закрытия.
 */
export function ReauthDialog({
  open,
  onOpenChange,
  onSuccess,
  scope = 'settings',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (expiresAt: string) => void;
  scope?: 'settings' | 'admin';
}) {
  const { t } = useTranslation();
  const { user } = useLocalAuth();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setPassword('');
    setCode('');
    setError('');
    setBusy(false);
  };

  const change = (next: boolean) => {
    if (busy) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!password.trim()) {
      setError(t('settings.reauthInvalidPassword'));
      passwordRef.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/re-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: password,
          ...(code.trim() ? { code: code.trim() } : {}),
        }),
      });
      const data = (await response
        .json()
        .catch(() => null)) as ReauthResponse | null;
      if (!response.ok || !data?.success || !data.active || !data.expiresAt) {
        if (data?.reason === 'rate_limited') {
          const seconds = Number(response.headers.get('Retry-After')) || 0;
          setError(t('settings.reauthRateLimited', { seconds }));
        } else if (data?.reason && data.reason in REASON_KEYS) {
          setError(t(REASON_KEYS[data.reason as keyof typeof REASON_KEYS]));
        } else {
          setError(data?.error || t('settings.reauthFailed'));
        }
        return;
      }
      onSuccess(data.expiresAt);
      reset();
      onOpenChange(false);
    } catch {
      setError(t('common.serverConnectionFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        data-testid="reauth-dialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          passwordRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 sm:justify-start">
            <ShieldCheck className="h-5 w-5" />
            {t('settings.reauthTitle')}
          </DialogTitle>
          <DialogDescription>
            {scope === 'admin'
              ? t('admin.reauthDescription')
              : t('settings.reauthDescription')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reauth-password">
              {t('settings.reauthPassword')}
            </Label>
            <PasswordInput
              ref={passwordRef}
              id="reauth-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          {user?.totpEnabled && (
            <div className="space-y-2">
              <Label htmlFor="reauth-code">{t('settings.reauthCode')}</Label>
              <Input
                id="reauth-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                required
              />
              <p className="text-muted-foreground text-xs">
                {t('settings.reauthCodeHint')}
              </p>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="text-destructive-soft-foreground text-sm"
            >
              {error}
            </p>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => change(false)}
              disabled={busy}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={
                busy ||
                !password.trim() ||
                (!!user?.totpEnabled && !code.trim())
              }
            >
              {busy ? t('common.saving') : t('settings.reauthSubmit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
