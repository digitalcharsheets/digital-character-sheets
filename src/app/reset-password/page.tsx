'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { KeyRound, Lock, Mail, Scroll, User } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { useTranslation } from '@/context/language-context';
import { MIN_PASSWORD_LENGTH } from '@/lib/security/password-policy';
import { retryAfterSeconds } from '@/lib/settings/email-add-error';

/**
 * Машинный `reason` отказа auth-роута. Тело может быть не JSON (500 от
 * прокси), поэтому чтение не должно ронять обработчик ошибки.
 */
async function responseReason(response: Response): Promise<string | undefined> {
  const body = (await response.json().catch(() => null)) as {
    reason?: unknown;
  } | null;
  return typeof body?.reason === 'string' ? body.reason : undefined;
}

/**
 * ─── LANDMARK: RESET PASSWORD PAGE ──────────────────────────────────────────
 * Без токена — форма запроса по логину/подтверждённому email (ответ всегда
 * нейтральный). С токеном во fragment — форма нового пароля; POST меняет
 * пароль, снимает TOTP и не создаёт сессию. GET токен не расходует.
 *
 * Разметка повторяет вход и регистрацию: марка, `PageHeader`, карточка,
 * подписи полей с иконками и `h-10`, сообщения — `Alert`, возврат — ссылка.
 * Форма сброса не должна выглядеть как отдельный, «недоделанный» экран.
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
      // «Письмо отправлено» — только при 2xx: 429/400/5xx иначе выглядят как
      // успех, и пользователь ждёт письмо, которого не будет.
      if (!response.ok) {
        const reason = await responseReason(response);
        if (response.status === 429 || reason === 'rate_limited') {
          setError(
            t('auth.resetEmailRateLimited', {
              seconds: retryAfterSeconds(response.headers.get('Retry-After')),
            }),
          );
        } else if (reason === 'invalid_input') {
          setError(t('common.fillRequiredFields'));
        } else {
          setError(t('auth.resetEmailRequestFailed'));
        }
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
        // 429 — это не «ссылка недействительна»: токен не проверялся, нужно
        // подождать. Истёкшая ссылка остаётся отдельным текстом.
        const reason = await responseReason(response);
        if (response.status === 429 || reason === 'rate_limited') {
          setError(
            t('auth.resetEmailRateLimited', {
              seconds: retryAfterSeconds(response.headers.get('Retry-After')),
            }),
          );
        } else if (reason === 'invalid_token') {
          setError(t('auth.resetEmailInvalid'));
        } else {
          setError(t('auth.resetEmailConfirmFailed'));
        }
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

  const showCard = checking || !unavailable;

  return (
    <AppFrame variant="compact" width="auth" header={{ authAction: 'none' }}>
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-md py-6">
          <div className="mb-6 text-center">
            <div className="border-primary/20 bg-primary/10 mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full border">
              <Scroll className="text-primary-soft-foreground h-8 w-8" />
            </div>
            <div className="font-headline text-2xl font-bold tracking-tight">
              Digital Character Sheets
            </div>
            <p className="text-muted-foreground mt-2">
              {t('auth.brandTagline')}
            </p>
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

          {showCard ? (
            <Card className="border-primary/10 shadow-lg">
              <CardContent className="space-y-4 pt-6">
                {checking && (
                  <p className="text-muted-foreground text-sm">
                    {t('common.loading')}
                  </p>
                )}

                {message && (
                  <Alert role="status" data-testid="reset-message">
                    <AlertDescription>{message}</AlertDescription>
                  </Alert>
                )}
                {error && (
                  <Alert
                    variant="destructive"
                    role="alert"
                    data-testid="reset-error"
                  >
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                {!checking && !unavailable && !token && (
                  <form onSubmit={requestReset} className="space-y-4">
                    <div className="space-y-2">
                      <label
                        htmlFor="reset-identifier"
                        className="flex items-center gap-2 text-sm font-medium"
                      >
                        <User className="text-muted-foreground h-4 w-4" />
                        {t('auth.usernameOrEmail')}
                      </label>
                      <Input
                        id="reset-identifier"
                        value={identifier}
                        onChange={(event) => setIdentifier(event.target.value)}
                        placeholder={t('auth.usernamePlaceholder')}
                        autoComplete="username"
                        className="h-10"
                        required
                      />
                    </div>
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={busy || identifier.trim() === ''}
                    >
                      {busy ? (
                        <span className="flex items-center gap-2">
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          {t('common.saving')}
                        </span>
                      ) : (
                        <span className="flex items-center gap-2">
                          <Mail className="h-4 w-4" />
                          {t('auth.resetEmailRequestButton')}
                        </span>
                      )}
                    </Button>
                  </form>
                )}

                {!checking && !unavailable && token && (
                  <form onSubmit={confirmReset} className="space-y-4">
                    <div className="space-y-2">
                      <label
                        htmlFor="reset-password"
                        className="flex items-center gap-2 text-sm font-medium"
                      >
                        <Lock className="text-muted-foreground h-4 w-4" />
                        {t('auth.resetEmailNewPassword')}
                      </label>
                      <PasswordInput
                        id="reset-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        placeholder={t('auth.passwordPlaceholder')}
                        autoComplete="new-password"
                        className="h-10"
                      />
                    </div>
                    <div className="space-y-2">
                      <label
                        htmlFor="reset-repeat"
                        className="flex items-center gap-2 text-sm font-medium"
                      >
                        <Lock className="text-muted-foreground h-4 w-4" />
                        {t('auth.resetEmailConfirmPassword')}
                      </label>
                      <PasswordInput
                        id="reset-repeat"
                        value={repeat}
                        onChange={(event) => setRepeat(event.target.value)}
                        placeholder={t('auth.passwordPlaceholder')}
                        autoComplete="new-password"
                        className="h-10"
                      />
                    </div>
                    <Button type="submit" className="w-full" disabled={busy}>
                      <span className="flex items-center gap-2">
                        <KeyRound className="h-4 w-4" />
                        {busy ? t('common.saving') : t('auth.resetEmailSubmit')}
                      </span>
                    </Button>
                  </form>
                )}

                <Button asChild variant="link" className="w-full text-sm">
                  <Link href="/login">{t('auth.resetEmailBackToLogin')}</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Button asChild variant="link" className="w-full text-sm">
              <Link href="/login">{t('auth.resetEmailBackToLogin')}</Link>
            </Button>
          )}
        </div>
      </div>
    </AppFrame>
  );
}
