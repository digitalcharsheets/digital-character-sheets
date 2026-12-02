'use client';

import { useState } from 'react';

import { MailCheck, MailX, ShieldCheck } from 'lucide-react';

import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';

import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  PasswordInput,
} from './card-kit';

interface TotpResponse {
  success?: boolean;
  error?: string;
  reason?: string;
  secret?: string;
  otpauthUri?: string;
  qrDataUrl?: string;
  backupCodes?: string[];
}

/**
 * ─── LANDMARK: TOTP SETTINGS ───────────────────────────────────────────────
 * Два способа подтверждения входа в одной карточке: приложение (TOTP) и код
 * на почту. Включение обоих требует текущий пароль, а при включённом TOTP —
 * и действующий код; поэтому поля пароля и кода общие, а действия — разные.
 *
 * Секрет TOTP показывается один раз, backup-коды — тоже. Секрет не попадает в
 * лог и не сохраняется в localStorage: пользователь переносит его в
 * authenticator вручную. Код на почту не хранится нигде, кроме письма: сервер
 * держит только его хэш.
 *
 * Почта — резервный способ, и предупреждение об этом стоит прямо в карточке:
 * если она единственная, потеря ящика оставляет вход только по фразе.
 */
export function TotpCard() {
  const { t } = useTranslation();
  const { user, updateUser } = useLocalAuth();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [pendingSecret, setPendingSecret] = useState<string | null>(null);
  const [pendingQr, setPendingQr] = useState<string | null>(null);
  const [pendingUri, setPendingUri] = useState<string | null>(null);
  const [secretVisible, setSecretVisible] = useState(false);
  const [copied, setCopied] = useState<'secret' | 'uri' | null>(null);
  const [copyError, setCopyError] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Второй способ: свой статус, своё сообщение, та же пара пароль+код.
  const [emailError, setEmailError] = useState('');
  const [emailNotice, setEmailNotice] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  const enabled = !!user?.totpEnabled;
  const emailOtpEnabled = !!user?.emailOtpEnabled;
  const mailEnabled = !!user?.mailEnabled && !!user?.mailAvailable;
  const contactReady =
    !!user?.contactEmail &&
    !!user?.contactEmailVerifiedAt &&
    user.contactEmailStatus !== 'bounced';
  const pendingContact = !!user?.pendingContactEmail;
  const canToggleEmail = mailEnabled && contactReady && !pendingContact;

  const message = (data: TotpResponse): string => {
    if (data.reason === 'totp_unavailable') {
      return t('settings.twoFactorUnavailable');
    }
    if (data.reason === 'totp_invalid') return t('settings.twoFactorInvalid');
    if (data.reason === 'invalid_password') {
      return t('settings.currentPasswordRequired');
    }
    return data.error || t('settings.saveFailed');
  };

  const post = async (
    path: string,
    body: Record<string, unknown>,
  ): Promise<TotpResponse> => {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => null)) as TotpResponse | null;
    return (
      data ?? { success: false, error: t('common.serverConnectionFailed') }
    );
  };

  const run = async (action: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch {
      setError(t('common.serverConnectionFailed'));
    } finally {
      setBusy(false);
    }
  };

  const startSetup = () =>
    run(async () => {
      const data = await post('/api/auth/totp/setup', {
        currentPassword: password,
      });
      if (!data.success || !data.secret) {
        setError(message(data));
        return;
      }
      setPendingSecret(data.secret);
      setPendingQr(data.qrDataUrl ?? null);
      setPendingUri(data.otpauthUri ?? null);
      setSecretVisible(false);
      setCopied(null);
      setCopyError('');
      setBackupCodes(null);
      setCode('');
    });

  const enable = () =>
    run(async () => {
      const data = await post('/api/auth/totp/enable', { code });
      if (!data.success || !data.backupCodes) {
        setError(message(data));
        return;
      }
      setPendingSecret(null);
      setPendingQr(null);
      setPendingUri(null);
      setSecretVisible(false);
      setBackupCodes(data.backupCodes);
      setPassword('');
      setCode('');
      if (user) updateUser({ ...user, totpEnabled: true });
    });

  const disable = () =>
    run(async () => {
      const data = await post('/api/auth/totp/disable', {
        currentPassword: password,
        code,
      });
      if (!data.success) {
        setError(message(data));
        return;
      }
      setPendingSecret(null);
      setPendingQr(null);
      setPendingUri(null);
      setSecretVisible(false);
      setBackupCodes(null);
      setPassword('');
      setCode('');
      if (user) updateUser({ ...user, totpEnabled: false });
    });

  const copyValue = async (value: string, kind: 'secret' | 'uri') => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
    } catch {
      setCopyError(t('settings.twoFactorCopyFailed'));
    }
  };

  const regenerate = () =>
    run(async () => {
      const data = await post('/api/auth/totp/backup-codes', {
        currentPassword: password,
      });
      if (!data.success || !data.backupCodes) {
        setError(message(data));
        return;
      }
      setBackupCodes(data.backupCodes);
    });

  const emailReasonText = (data: TotpResponse): string => {
    if (data.reason === 'mail_unavailable') {
      return t('settings.secondFactorMailOff');
    }
    if (data.reason === 'invalid_password') {
      return t('settings.currentPasswordRequired');
    }
    if (data.reason === 'totp_invalid') return t('settings.twoFactorInvalid');
    if (data.reason === 'totp_unavailable') {
      return t('settings.twoFactorUnavailable');
    }
    if (
      data.reason === 'contact_unverified' ||
      data.reason === 'contact_missing'
    ) {
      return t('settings.secondFactorEmailNeedContact');
    }
    if (data.reason === 'pending_contact_email') {
      return t('settings.secondFactorEmailPending');
    }
    return data.error || t('settings.secondFactorEmailFailed');
  };

  const toggleEmailOtp = async () => {
    setEmailError('');
    setEmailNotice('');
    setEmailBusy(true);
    try {
      const response = await fetch('/api/auth/email-otp', {
        method: emailOtpEnabled ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: password,
          ...(enabled && code.trim() ? { code: code.trim() } : {}),
        }),
      });
      const data = (await response
        .json()
        .catch(() => null)) as TotpResponse | null;
      if (!response.ok || !data?.success) {
        setEmailError(emailReasonText(data ?? {}));
        return;
      }
      setEmailNotice(
        emailOtpEnabled
          ? t('settings.secondFactorEmailOff')
          : t('settings.secondFactorEmailOn'),
      );
      if (user) updateUser({ ...user, emailOtpEnabled: !emailOtpEnabled });
    } catch {
      setEmailError(t('common.serverConnectionFailed'));
    } finally {
      setEmailBusy(false);
    }
  };

  return (
    <Card data-testid="second-factor-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          {t('settings.secondFactorTitle')}
        </CardTitle>
        <CardDescription>{t('settings.secondFactorDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p className="text-destructive text-sm">{error}</p>}

        <div className="flex items-center justify-between gap-2">
          <span className="text-sm">{t('settings.secondFactorAppRow')}</span>
          <Badge variant={enabled ? 'default' : 'secondary'}>
            {enabled
              ? t('settings.secondFactorEnabledStatus')
              : t('settings.secondFactorDisabledStatus')}
          </Badge>
        </div>

        {backupCodes && (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">
              {t('settings.twoFactorBackupCodes')}
            </p>
            <div className="grid grid-cols-2 gap-1 font-mono text-sm">
              {backupCodes.map((value) => (
                <span key={value}>{value}</span>
              ))}
            </div>
            <p className="text-muted-foreground text-xs">
              {t('settings.twoFactorBackupHint')}
            </p>
          </div>
        )}

        {pendingSecret && (
          <div className="space-y-3 rounded-md p-3">
            <p className="text-sm">{t('settings.twoFactorSecretHint')}</p>
            {pendingQr && (
              <div
                className="bg-muted/30 mx-auto w-full max-w-sm rounded-xl p-4"
                data-testid="totp-qr-frame"
              >
                <div className="mx-auto w-fit rounded-lg bg-white p-3 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element -- QR is a local data URL, next/image optimizer is disabled */}
                  <img
                    src={pendingQr}
                    alt={t('settings.twoFactorQrAlt')}
                    data-testid="totp-qr"
                    width={300}
                    height={300}
                    className="h-auto w-[260px] max-w-full sm:w-[300px]"
                  />
                </div>
                <p className="text-muted-foreground mt-3 text-center text-xs">
                  {t('settings.twoFactorQrHint')}
                </p>
              </div>
            )}

            <div className="mx-auto max-w-sm space-y-2 text-center">
              {!secretVisible ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSecretVisible(true)}
                >
                  {t('settings.twoFactorShowSecret')}
                </Button>
              ) : (
                <>
                  <p className="text-muted-foreground text-xs">
                    {t('settings.twoFactorCopyHint')}
                  </p>
                  <button
                    type="button"
                    onClick={() => copyValue(pendingSecret, 'secret')}
                    className="bg-muted w-full rounded p-2 text-center font-mono text-sm break-all"
                    data-testid="totp-secret"
                  >
                    {pendingSecret}
                  </button>
                  {pendingUri && (
                    <button
                      type="button"
                      onClick={() => copyValue(pendingUri, 'uri')}
                      className="bg-muted/60 text-muted-foreground w-full rounded p-2 text-center font-mono text-xs break-all"
                      data-testid="totp-uri"
                    >
                      {pendingUri}
                    </button>
                  )}
                  {copied && (
                    <p className="text-success text-sm" role="status">
                      {copied === 'secret'
                        ? t('settings.twoFactorSecretCopied')
                        : t('settings.twoFactorLinkCopied')}
                    </p>
                  )}
                  {copyError && (
                    <p className="text-destructive text-sm" role="alert">
                      {copyError}
                    </p>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSecretVisible(false);
                      setCopied(null);
                      setCopyError('');
                    }}
                  >
                    {t('settings.twoFactorHideSecret')}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Label htmlFor="totp-password">{t('settings.currentPassword')}</Label>
          <PasswordInput
            id="totp-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t('settings.currentPasswordPlaceholder')}
            autoComplete="current-password"
          />
        </div>

        {(pendingSecret || enabled) && (
          <div className="space-y-2">
            <Label htmlFor="totp-code">{t('auth.totpCode')}</Label>
            <Input
              id="totp-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('auth.totpCodePlaceholder')}
              autoComplete="one-time-code"
              inputMode="numeric"
            />
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {!enabled && !pendingSecret && (
            <Button
              type="button"
              onClick={startSetup}
              disabled={busy || !password}
              className="h-auto w-full py-2 whitespace-normal sm:w-auto"
            >
              {t('settings.twoFactorSetup')}
            </Button>
          )}
          {pendingSecret && (
            <Button type="button" onClick={enable} disabled={busy || !code}>
              {t('settings.twoFactorEnable')}
            </Button>
          )}
          {enabled && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={regenerate}
                disabled={busy || !password}
              >
                {t('settings.twoFactorRegenerate')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={disable}
                disabled={busy || !password || !code}
              >
                {t('settings.twoFactorDisable')}
              </Button>
            </>
          )}
        </div>

        {/* LANDMARK: EMAIL OTP SECTION — второй способ в той же карточке */}
        <div
          className="space-y-3 border-t pt-4"
          data-testid="second-factor-email"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm">
              {emailOtpEnabled ? (
                <MailCheck className="h-4 w-4" />
              ) : (
                <MailX className="text-muted-foreground h-4 w-4" />
              )}
              {t('settings.secondFactorEmailRow')}
            </span>
            <Badge variant={emailOtpEnabled ? 'default' : 'secondary'}>
              {emailOtpEnabled
                ? t('settings.secondFactorEnabledStatus')
                : t('settings.secondFactorDisabledStatus')}
            </Badge>
          </div>

          {emailOtpEnabled && user?.contactEmail && (
            <p className="text-muted-foreground text-sm">
              {t('settings.secondFactorEmailAddress', {
                email: user.contactEmail,
              })}
            </p>
          )}

          {!mailEnabled && (
            <Alert data-testid="second-factor-mail-off">
              <AlertDescription>
                {t('settings.secondFactorMailOff')}
              </AlertDescription>
            </Alert>
          )}
          {mailEnabled && !contactReady && (
            <Alert>
              <AlertDescription>
                {t('settings.secondFactorEmailNeedContact')}
              </AlertDescription>
            </Alert>
          )}
          {pendingContact && (
            <Alert>
              <AlertDescription>
                {t('settings.secondFactorEmailPending')}
              </AlertDescription>
            </Alert>
          )}
          {emailOtpEnabled && !enabled && (
            <Alert data-testid="second-factor-only-email">
              <AlertDescription>
                {t('settings.secondFactorEmailOnlyWarning')}
              </AlertDescription>
            </Alert>
          )}
          {emailOtpEnabled && enabled && (
            <p className="text-muted-foreground text-sm">
              {t('settings.secondFactorEmailHint')}
            </p>
          )}

          {emailError && (
            <p
              className="text-destructive text-sm"
              data-testid="second-factor-error"
            >
              {emailError}
            </p>
          )}
          {emailNotice && (
            <p
              className="text-success text-sm"
              role="status"
              aria-live="polite"
              data-testid="second-factor-notice"
            >
              {emailNotice}
            </p>
          )}

          {canToggleEmail && (
            <Button
              type="button"
              variant={emailOtpEnabled ? 'outline' : 'default'}
              onClick={toggleEmailOtp}
              disabled={emailBusy || !password}
              className="w-full"
            >
              {emailBusy
                ? t('common.saving')
                : emailOtpEnabled
                  ? t('settings.secondFactorEmailDisable')
                  : t('settings.secondFactorEmailEnable')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
