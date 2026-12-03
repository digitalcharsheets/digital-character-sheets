'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { KeyRound } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useTranslation } from '@/context/language-context';
import { MIN_PASSWORD_LENGTH } from '@/lib/security/password-policy';

/**
 * ─── LANDMARK: RESET PASSWORD PAGE ──────────────────────────────────────────
 * Без токена — форма запроса по логину/подтверждённому email (ответ всегда
 * нейтральный). С токеном во fragment — форма нового пароля; POST меняет
 * пароль, снимает TOTP и не создаёт сессию. GET токен не расходует.
 */
export default function ResetPasswordPage() {
  const { t } = useTranslation();
  const [token, setToken] = useState('');
  const [checking, setChecking] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    setToken(params.get('token') ?? '');
    fetch('/api/auth/email/status')
      .then((response) => response.json())
      .then((data: { enabled?: boolean; available?: boolean }) => {
        setUnavailable(!data.enabled || !data.available);
      })
      .catch(() => setUnavailable(true))
      .finally(() => setChecking(false));
  }, []);

  const requestReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/recover/email/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier }),
      });
      if (response.status === 503) {
        setUnavailable(true);
        return;
      }
      setMessage(t('auth.resetEmailSent'));
      setIdentifier('');
    } catch {
      setError(t('common.serverConnectionFailed'));
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setMessage('');
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t('common.passwordMinLength'));
      return;
    }
    if (password !== repeat) {
      setError(t('auth.resetEmailMismatch'));
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/recover/email/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (response.status === 503) {
        setUnavailable(true);
        return;
      }
      if (!response.ok) {
        setError(t('auth.resetEmailInvalid'));
        return;
      }
      setMessage(t('auth.resetEmailDone'));
      setPassword('');
      setRepeat('');
    } catch {
      setError(t('common.serverConnectionFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppFrame variant="compact" width="auth" header={{ authAction: 'none' }}>
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-md py-6">
          <div className="mb-4 flex justify-center">
            <div className="border-primary/20 bg-primary/10 inline-flex h-12 w-12 items-center justify-center rounded-full border">
              <KeyRound className="text-primary h-6 w-6" />
            </div>
          </div>
          <PageHeader
            center
            title={t('auth.resetEmailTitle')}
            description={
              unavailable
                ? t('auth.resetEmailUnavailable')
                : token
                  ? t('auth.resetEmailNewPassword')
                  : t('auth.resetEmailRequestDesc')
            }
          />
          <Card className="border-primary/10 shadow-lg">
            <CardContent className="space-y-4">
              {checking && (
                <p className="text-muted-foreground text-sm">
                  {t('common.loading')}
                </p>
              )}

              {!checking && !unavailable && !token && (
                <form onSubmit={requestReset} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="reset-identifier">
                      {t('auth.resetEmailIdentifier')}
                    </Label>
                    <Input
                      id="reset-identifier"
                      value={identifier}
                      onChange={(event) => setIdentifier(event.target.value)}
                      autoComplete="username"
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={busy || identifier.trim() === ''}
                  >
                    {t('auth.resetEmailRequestButton')}
                  </Button>
                </form>
              )}

              {!checking && !unavailable && token && (
                <form onSubmit={confirmReset} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="reset-password">
                      {t('auth.resetEmailNewPassword')}
                    </Label>
                    <PasswordInput
                      id="reset-password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="reset-repeat">
                      {t('auth.resetEmailConfirmPassword')}
                    </Label>
                    <PasswordInput
                      id="reset-repeat"
                      value={repeat}
                      onChange={(event) => setRepeat(event.target.value)}
                      autoComplete="new-password"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={busy}>
                    {t('auth.resetEmailSubmit')}
                  </Button>
                </form>
              )}

              {message && (
                <p className="text-success text-sm" role="status">
                  {message}
                </p>
              )}
              {error && (
                <p
                  className="text-destructive-soft-foreground text-sm"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <Button asChild variant="outline" className="w-full">
                <Link href="/login">{t('auth.resetEmailBackToLogin')}</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppFrame>
  );
}
