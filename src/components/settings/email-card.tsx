'use client';

import { useEffect, useState } from 'react';

import { Mail, ShieldAlert, Trash2 } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';

/**
 * ─── LANDMARK: EMAIL CARD (/settings) ───────────────────────────────────────
 * Отдельного поля ввода почты нет: адрес — это email-логин, скопированный в
 * `contactEmail`. Карточка показывает статус и даёт три операции: подтвердить,
 * отправить ещё раз и удалить. Удаление требует пароль и, если включён, код
 * второго фактора; работает и при выключенной почте.
 */
export function EmailVerifyBanner() {
  const { t } = useTranslation();
  const { user } = useLocalAuth();
  if (!user?.mailEnabled || !user.contactEmail || user.contactEmailVerifiedAt) {
    return null;
  }
  return (
    <Alert className="border-amber-300 bg-amber-50 text-amber-950">
      <ShieldAlert className="h-4 w-4" />
      <AlertDescription>
        <p className="font-medium">{t('settings.emailUnverified')}</p>
        <p>{t('settings.emailBanner')}</p>
      </AlertDescription>
    </Alert>
  );
}

export function EmailCard() {
  const { t } = useTranslation();
  const { user, updateUser } = useLocalAuth();
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  if (!user) return null;

  const requestVerification = async () => {
    setError('');
    setSuccess('');
    setSending(true);
    try {
      const response = await fetch('/api/auth/email/verify/request', {
        method: 'POST',
      });
      if (!response.ok) {
        setError(t('settings.emailRequestFailed'));
        return;
      }
      setSuccess(t('settings.emailSent'));
      setCooldown(60);
    } catch {
      setError(t('settings.emailRequestFailed'));
    } finally {
      setSending(false);
    }
  };

  const removeEmail = async () => {
    setError('');
    setSuccess('');
    setRemoving(true);
    try {
      const response = await fetch('/api/auth/email/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: password, code }),
      });
      if (!response.ok) {
        setError(t('settings.emailRemoveFailed'));
        return;
      }
      setRemoveOpen(false);
      setPassword('');
      setCode('');
      setSuccess(t('settings.emailRemoved'));
      updateUser({
        ...user,
        contactEmail: undefined,
        contactEmailVerifiedAt: undefined,
        contactEmailStatus: undefined,
        pendingContactEmail: undefined,
      });
    } catch {
      setError(t('settings.emailRemoveFailed'));
    } finally {
      setRemoving(false);
    }
  };

  const hasEmail = !!user.contactEmail;
  const verified = !!user.contactEmailVerifiedAt;

  return (
    <Card data-testid="settings-email-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mail className="h-5 w-5" />
          {t('settings.email')}
        </CardTitle>
        <CardDescription>{t('settings.emailDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!hasEmail && (
          <div className="space-y-1">
            <p className="font-medium">{t('settings.emailNoAddress')}</p>
            <p className="text-muted-foreground text-sm">
              {t('settings.emailNoAddressHint')}
            </p>
          </div>
        )}

        {hasEmail && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm break-all">
              {user.contactEmail}
            </span>
            {verified ? (
              <Badge variant="secondary">{t('settings.emailVerified')}</Badge>
            ) : (
              <Badge variant="outline">{t('settings.emailUnverified')}</Badge>
            )}
            {user.contactEmailStatus === 'bounced' && (
              <Badge variant="destructive">{t('settings.emailBounced')}</Badge>
            )}
          </div>
        )}

        {user.pendingContactEmail && (
          <p className="text-sm">
            {t('settings.emailPending')}:{' '}
            <span className="font-mono break-all">
              {user.pendingContactEmail}
            </span>
          </p>
        )}

        {!user.mailEnabled && (
          <p className="text-muted-foreground text-sm">
            {t('settings.emailDisabled')}
          </p>
        )}
        {user.mailEnabled && !user.mailAvailable && (
          <p className="text-muted-foreground text-sm">
            {t('settings.emailUnavailable')}
          </p>
        )}

        {user.mailEnabled && user.mailAvailable && hasEmail && !verified && (
          <Button
            onClick={requestVerification}
            disabled={sending || cooldown > 0}
          >
            {cooldown > 0
              ? `${t('settings.emailSent')} (${cooldown})`
              : sending
                ? t('settings.confirmEmail')
                : t('settings.confirmEmail')}
          </Button>
        )}

        {success && (
          <p className="text-sm text-emerald-700" role="status">
            {success}
          </p>
        )}
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}

        {hasEmail && !removeOpen && (
          <div className="space-y-2">
            <Button
              variant="outline"
              onClick={() => {
                setRemoveOpen(true);
                setSuccess('');
                setError('');
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {t('settings.removeEmail')}
            </Button>
            <p className="text-muted-foreground text-xs">
              {t('settings.removeEmailHint')}
            </p>
          </div>
        )}

        {hasEmail && removeOpen && (
          <div className="space-y-3 rounded-md border p-3">
            <p className="text-sm font-medium">
              {t('settings.removeEmailConfirm')}
            </p>
            <div className="space-y-1">
              <Label htmlFor="remove-email-password">
                {t('settings.removeEmailPassword')}
              </Label>
              <PasswordInput
                id="remove-email-password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            {user.totpEnabled && (
              <div className="space-y-1">
                <Label htmlFor="remove-email-code">
                  {t('settings.removeEmailCode')}
                </Label>
                <Input
                  id="remove-email-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="destructive"
                onClick={removeEmail}
                disabled={removing || password.trim() === ''}
              >
                {t('settings.removeEmail')}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setRemoveOpen(false);
                  setPassword('');
                  setCode('');
                }}
                disabled={removing}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
