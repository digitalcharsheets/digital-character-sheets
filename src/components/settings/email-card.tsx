'use client';

import { useRef, useState } from 'react';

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
import { useEmailCooldown } from '@/hooks/use-email-cooldown';
import {
  emailAddError,
  retryAfterSeconds,
  type EmailAddErrorField,
} from '@/lib/settings/email-add-error';

/**
 * ─── LANDMARK: EMAIL CARD (/settings) ───────────────────────────────────────
 * Почта появляется из email-логина, но после удаления её можно добавить снова
 * без переименования: адрес уходит в pending и подтверждается ссылкой.
 * Карточка даёт четыре операции: добавить, подтвердить, отправить ещё раз и
 * удалить. Добавление и удаление требуют пароль и, если включён, код второго
 * фактора; удаление работает и при выключенной почте.
 *
 * У добавления своя `<form>`: карточка живёт вне формы профиля, поэтому Enter
 * в поле пароля отправляет адрес, а не сохраняет никнейм и логин. Ошибки
 * показываются рядом с действием, фокус уходит в поле из `reason`.
 */
export function EmailVerifyBanner() {
  const { t } = useTranslation();
  const { user } = useLocalAuth();
  if (!user?.mailEnabled) return null;
  // Баннер нужен и для pending-адреса, если контакта ещё нет: после удаления
  // пользователь должен видеть, что подтверждение не завершено.
  const needsVerify = user.contactEmail
    ? !user.contactEmailVerifiedAt
    : Boolean(user.pendingContactEmail);
  if (!needsVerify) return null;
  return (
    <Alert variant="warning">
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
  const [removePassword, setRemovePassword] = useState('');
  const [removeCode, setRemoveCode] = useState('');
  const [removeError, setRemoveError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [success, setSuccess] = useState('');
  const [sentOnce, setSentOnce] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addCode, setAddCode] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [addErrorField, setAddErrorField] = useState<EmailAddErrorField | null>(
    null,
  );
  const cooldown = useEmailCooldown();

  const emailRef = useRef<HTMLInputElement>(null);
  const addPasswordRef = useRef<HTMLInputElement>(null);
  const addCodeRef = useRef<HTMLInputElement>(null);
  const removePasswordRef = useRef<HTMLInputElement>(null);
  const removeCodeRef = useRef<HTMLInputElement>(null);

  if (!user) return null;

  const focusAddField = (field: EmailAddErrorField | null) => {
    if (field === 'email') emailRef.current?.focus();
    if (field === 'password') addPasswordRef.current?.focus();
    if (field === 'code') addCodeRef.current?.focus();
  };

  const focusRemoveField = (field: EmailAddErrorField | null) => {
    if (field === 'password') removePasswordRef.current?.focus();
    if (field === 'code') removeCodeRef.current?.focus();
  };

  const showAddError = (reason: unknown, seconds = 0) => {
    const info = emailAddError(reason);
    setAddError(t(info.key, { seconds: seconds || cooldown.seconds }));
    setAddErrorField(info.field);
    focusAddField(info.field);
  };

  const requestFailureText = (reason: unknown, seconds: number) => {
    if (reason === 'rate_limited') {
      return t('settings.emailAddRateLimited', { seconds });
    }
    if (reason === 'mail_disabled') return t('settings.emailDisabled');
    if (reason === 'mail_unavailable') return t('settings.emailUnavailable');
    return t('settings.emailRequestFailed');
  };

  const removeFailureText = (reason: unknown, seconds: number) => {
    const info = emailAddError(reason);
    // Invalid password/TOTP и лимит общие у добавления и удаления; остальные
    // причины добавления к удалению не относятся, поэтому общий текст свой.
    return info.key === 'settings.emailAddFailed'
      ? t('settings.emailRemoveFailed')
      : t(info.key, { seconds });
  };

  const requestVerification = async () => {
    setRequestError('');
    setSuccess('');
    setSending(true);
    try {
      const response = await fetch('/api/auth/email/verify/request', {
        method: 'POST',
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const seconds = retryAfterSeconds(response.headers.get('Retry-After'));
        if (data.reason === 'rate_limited') cooldown.start(seconds);
        setRequestError(requestFailureText(data.reason, seconds));
        return;
      }
      setSuccess(t('settings.emailSent'));
      setSentOnce(true);
      cooldown.start(60);
    } catch {
      setRequestError(t('settings.emailRequestFailed'));
    } finally {
      setSending(false);
    }
  };

  const addEmail = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (adding || cooldown.active) return;
    setAddError('');
    setAddErrorField(null);
    setSuccess('');
    if (!newEmail.trim()) {
      showAddError('invalid_email');
      return;
    }
    setAdding(true);
    try {
      const response = await fetch('/api/auth/email/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: newEmail.trim(),
          currentPassword: addPassword,
          code: addCode,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const seconds = retryAfterSeconds(response.headers.get('Retry-After'));
        if (data.reason === 'rate_limited') cooldown.start(seconds);
        showAddError(data.reason, seconds);
        return;
      }
      const data = (await response.json()) as { pendingContactEmail?: string };
      setAddOpen(false);
      setAddPassword('');
      setAddCode('');
      setSuccess(t('settings.emailAdded'));
      setSentOnce(true);
      cooldown.start(60);
      updateUser({
        ...user,
        pendingContactEmail: data.pendingContactEmail ?? newEmail.trim(),
      });
    } catch {
      showAddError(null);
    } finally {
      setAdding(false);
    }
  };

  const removeEmail = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (removing) return;
    setRemoveError('');
    setSuccess('');
    setRemoving(true);
    try {
      const response = await fetch('/api/auth/email/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: removePassword,
          code: removeCode,
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        const seconds = retryAfterSeconds(response.headers.get('Retry-After'));
        const info = emailAddError(data.reason);
        setRemoveError(removeFailureText(data.reason, seconds));
        focusRemoveField(info.field);
        return;
      }
      setRemoveOpen(false);
      setRemovePassword('');
      setRemoveCode('');
      setSuccess(t('settings.emailRemoved'));
      updateUser({
        ...user,
        contactEmail: undefined,
        contactEmailVerifiedAt: undefined,
        contactEmailStatus: undefined,
        pendingContactEmail: undefined,
      });
    } catch {
      setRemoveError(t('settings.emailRemoveFailed'));
    } finally {
      setRemoving(false);
    }
  };

  const hasEmail = !!user.contactEmail;
  const verified = !!user.contactEmailVerifiedAt;
  const hasPending = !!user.pendingContactEmail;
  const cooldownSuffix = cooldown.seconds > 0 ? ` (${cooldown.seconds})` : '';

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
        {success && (
          <p className="text-success text-sm" role="status" aria-live="polite">
            {success}
          </p>
        )}

        {!hasEmail && (
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="font-medium">{t('settings.emailNoAddress')}</p>
              <p className="text-muted-foreground text-sm">
                {t('settings.emailNoAddressHint')}
              </p>
            </div>

            {user.mailEnabled && user.mailAvailable && !addOpen && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAddOpen(true);
                  setAddError('');
                  setAddErrorField(null);
                  setSuccess('');
                  if (user.username.includes('@')) setNewEmail(user.username);
                }}
                disabled={cooldown.active}
              >
                {hasPending
                  ? t('settings.changeEmail')
                  : t('settings.addEmail')}
                {cooldownSuffix}
              </Button>
            )}

            {user.mailEnabled && user.mailAvailable && addOpen && (
              <form
                onSubmit={addEmail}
                noValidate
                data-testid="settings-add-email-form"
                className="space-y-3 rounded-md border p-3"
              >
                <p className="text-muted-foreground text-xs">
                  {t('settings.addEmailHint')}
                </p>
                <div className="space-y-1">
                  <Label htmlFor="add-email-address">
                    {t('settings.emailInput')}
                  </Label>
                  <Input
                    id="add-email-address"
                    ref={emailRef}
                    type="email"
                    autoComplete="email"
                    value={newEmail}
                    onChange={(event) => setNewEmail(event.target.value)}
                    required
                    aria-invalid={addErrorField === 'email' || undefined}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="add-email-password">
                    {t('settings.removeEmailPassword')}
                  </Label>
                  <PasswordInput
                    id="add-email-password"
                    ref={addPasswordRef}
                    autoComplete="current-password"
                    value={addPassword}
                    onChange={(event) => setAddPassword(event.target.value)}
                    required
                    aria-invalid={addErrorField === 'password' || undefined}
                  />
                </div>
                {user.totpEnabled && (
                  <div className="space-y-1">
                    <Label htmlFor="add-email-code">
                      {t('settings.removeEmailCode')}
                    </Label>
                    <Input
                      id="add-email-code"
                      ref={addCodeRef}
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={addCode}
                      onChange={(event) => setAddCode(event.target.value)}
                      required
                      aria-invalid={addErrorField === 'code' || undefined}
                    />
                  </div>
                )}
                {addError && (
                  <p className="text-destructive text-sm" role="alert">
                    {addError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    disabled={
                      adding ||
                      cooldown.active ||
                      addPassword.trim() === '' ||
                      (user.totpEnabled && addCode.trim() === '')
                    }
                  >
                    {t('settings.addEmail')}
                    {cooldownSuffix}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setAddOpen(false);
                      setAddPassword('');
                      setAddCode('');
                      setAddError('');
                      setAddErrorField(null);
                    }}
                    disabled={adding}
                  >
                    {t('common.cancel')}
                  </Button>
                </div>
              </form>
            )}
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
          <div className="space-y-2">
            <p className="text-sm">
              {t('settings.emailPending')}:{' '}
              <span className="font-mono break-all">
                {user.pendingContactEmail}
              </span>
            </p>
            {!hasEmail && user.mailEnabled && user.mailAvailable && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={requestVerification}
                  disabled={sending || cooldown.active}
                >
                  {cooldown.seconds > 0
                    ? `${t('settings.resendEmail')} (${cooldown.seconds})`
                    : t('settings.resendEmail')}
                </Button>
                {requestError && (
                  <p className="text-destructive text-sm" role="alert">
                    {requestError}
                  </p>
                )}
              </>
            )}
          </div>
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
          <div className="space-y-1">
            <Button
              type="button"
              onClick={requestVerification}
              disabled={sending || cooldown.active}
            >
              {cooldown.seconds > 0
                ? `${t('settings.resendEmail')} (${cooldown.seconds})`
                : sentOnce
                  ? t('settings.resendEmail')
                  : t('settings.confirmEmail')}
            </Button>
            {requestError && (
              <p className="text-destructive text-sm" role="alert">
                {requestError}
              </p>
            )}
            <p className="text-muted-foreground text-xs">
              {t('settings.resendEmailHint')}
            </p>
          </div>
        )}

        {hasEmail && !removeOpen && (
          <div className="space-y-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setRemoveOpen(true);
                setRemoveError('');
                setSuccess('');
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
          <form
            onSubmit={removeEmail}
            noValidate
            data-testid="settings-remove-email-form"
            className="space-y-3 rounded-md border p-3"
          >
            <p className="text-sm font-medium">
              {t('settings.removeEmailConfirm')}
            </p>
            <div className="space-y-1">
              <Label htmlFor="remove-email-password">
                {t('settings.removeEmailPassword')}
              </Label>
              <PasswordInput
                id="remove-email-password"
                ref={removePasswordRef}
                autoComplete="current-password"
                value={removePassword}
                onChange={(event) => setRemovePassword(event.target.value)}
                required
              />
            </div>
            {user.totpEnabled && (
              <div className="space-y-1">
                <Label htmlFor="remove-email-code">
                  {t('settings.removeEmailCode')}
                </Label>
                <Input
                  id="remove-email-code"
                  ref={removeCodeRef}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={removeCode}
                  onChange={(event) => setRemoveCode(event.target.value)}
                  required
                />
              </div>
            )}
            {removeError && (
              <p className="text-destructive text-sm" role="alert">
                {removeError}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="destructive"
                disabled={
                  removing ||
                  removePassword.trim() === '' ||
                  (user.totpEnabled && removeCode.trim() === '')
                }
              >
                {t('settings.removeEmail')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setRemoveOpen(false);
                  setRemovePassword('');
                  setRemoveCode('');
                  setRemoveError('');
                }}
                disabled={removing}
              >
                {t('common.cancel')}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
