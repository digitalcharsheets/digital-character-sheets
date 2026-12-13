'use client';

import type { FormEvent } from 'react';
import Link from 'next/link';

import { Lock, LogIn, User, UserPlus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import type { PublicInstanceConfig } from '@/context/instance-config-context';
import { PRIVACY_VERSION } from '@/lib/legal/privacy';

import type { AuthMode, Translate } from './types';

interface LoginFormProps {
  username: string;
  password: string;
  consent: boolean;
  consentNeeded: boolean;
  deleteConfirm: boolean;
  preConsentBusy: boolean;
  emailReset: boolean;
  isLoading: boolean;
  instance: PublicInstanceConfig;
  t: Translate;
  onUsernameChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onConsentChange: (value: boolean) => void;
  onDeleteConfirmChange: (value: boolean) => void;
  onSubmit: (event: FormEvent) => void;
  onSwitchMode: (mode: AuthMode) => void;
  onRunPreConsent: (action: 'export' | 'delete') => void;
}

/**
 * Шаг входа. Блок согласия показывается только после отказа сервера
 * (`consentNeeded`): постоянная галочка раздражала бы тех, кто редакцию уже
 * принял. Права субъекта в нём не зависят от галочки.
 */
export function LoginForm({
  username,
  password,
  consent,
  consentNeeded,
  deleteConfirm,
  preConsentBusy,
  emailReset,
  isLoading,
  instance,
  t,
  onUsernameChange,
  onPasswordChange,
  onConsentChange,
  onDeleteConfirmChange,
  onSubmit,
  onSwitchMode,
  onRunPreConsent,
}: LoginFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <label
          htmlFor="auth-username"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <User className="text-muted-foreground h-4 w-4" />
          {t('auth.usernameOrEmail')}
        </label>
        <Input
          id="auth-username"
          type="text"
          value={username}
          onChange={(e) => onUsernameChange(e.target.value)}
          placeholder={t('auth.usernamePlaceholder')}
          autoComplete="username"
          required
          className="h-10"
        />
      </div>

      <div className="space-y-2">
        <label
          htmlFor="auth-password"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <Lock className="text-muted-foreground h-4 w-4" />
          {t('auth.password')}
        </label>
        <PasswordInput
          id="auth-password"
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          placeholder={t('auth.passwordPlaceholder')}
          autoComplete="current-password"
          required
          className="h-10"
        />
      </div>

      {consentNeeded && (
        <div className="bg-muted/50 rounded-md border p-3">
          <div className="flex items-start gap-2 text-sm">
            <Checkbox
              id="login-consent"
              checked={consent}
              onCheckedChange={(value) => onConsentChange(value === true)}
              data-testid="login-consent"
            />
            <label htmlFor="login-consent" className="leading-snug">
              <span className="block">
                {t('auth.consentLabel')}{' '}
                {instance.terms.enabled && (
                  <>
                    <Link
                      className="underline underline-offset-2"
                      href="/terms"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t('auth.consentTermsLink')}
                    </Link>{' '}
                    {t('auth.consentJoin')}{' '}
                  </>
                )}
                <Link
                  className="underline underline-offset-2"
                  href="/privacy"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('auth.consentLink')}
                </Link>
              </span>
              <span className="text-muted-foreground block text-xs">
                {instance.terms.enabled
                  ? t('auth.consentRevisions', {
                      terms: instance.terms.version,
                      privacy: PRIVACY_VERSION,
                    })
                  : `${t('privacy.revision')}: ${PRIVACY_VERSION}`}
              </span>
            </label>
          </div>

          {/* Права субъекта не зависят от галочки: данные можно
              забрать или аккаунт удалить прямо отсюда. */}
          <div className="mt-3 space-y-2 border-t pt-3">
            <p className="text-muted-foreground text-xs leading-snug">
              {t('auth.preConsentHint')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={preConsentBusy}
                onClick={() => void onRunPreConsent('export')}
                data-testid="pre-consent-export"
              >
                {t('auth.preConsentExport')}
              </Button>
              {deleteConfirm ? (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={preConsentBusy}
                  onClick={() => void onRunPreConsent('delete')}
                  data-testid="pre-consent-delete-confirm"
                >
                  {t('auth.preConsentDeleteSure')}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={preConsentBusy}
                  onClick={() => onDeleteConfirmChange(true)}
                  data-testid="pre-consent-delete"
                >
                  {t('auth.preConsentDelete')}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="link"
          className="px-0 text-sm"
          onClick={() => onSwitchMode('recover')}
        >
          {t('auth.forgotPassword')}
        </Button>
        {emailReset && (
          <Button asChild variant="link" className="px-0 text-sm">
            <Link href="/reset-password">{t('auth.resetByEmail')}</Link>
          </Button>
        )}
      </div>

      <Button type="submit" className="mt-2 w-full" disabled={isLoading}>
        {isLoading ? (
          <span className="flex items-center gap-2">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {t('auth.checkingAccount')}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <LogIn className="h-4 w-4" />
            {t('auth.signIn')}
          </span>
        )}
      </Button>

      {/* LANDMARK: SEPARATE_REGISTER_BUTTON */}
      {/* Открывает форму регистрации, не уводя со страницы входа.
          При закрытой регистрации кнопки нет: API всё равно
          откажет, а кнопка-обманка хуже её отсутствия. */}
      {instance.registration.open ? (
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={() => onSwitchMode('register')}
          data-testid="open-register"
        >
          <UserPlus className="mr-2 h-4 w-4" />
          {t('auth.createAccount')}
        </Button>
      ) : (
        <p
          className="text-muted-foreground text-center text-xs leading-snug"
          data-testid="register-closed"
        >
          {t('auth.registrationClosed')} {t('auth.registrationClosedHint')}
        </p>
      )}
    </form>
  );
}
