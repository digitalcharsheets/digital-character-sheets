'use client';

import type { FormEvent } from 'react';
import Link from 'next/link';

import { AtSign, KeyRound, Lock, User, UserPlus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import type { PublicInstanceConfig } from '@/context/instance-config-context';
import { PRIVACY_VERSION } from '@/lib/legal/privacy';

import type { AuthMode, Translate } from './types';

interface RegisterFormProps {
  username: string;
  displayName: string;
  password: string;
  recoveryPhrase: string;
  consent: boolean;
  isLoading: boolean;
  instance: PublicInstanceConfig;
  t: Translate;
  onUsernameChange: (value: string) => void;
  onDisplayNameChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onRecoveryPhraseChange: (value: string) => void;
  onConsentChange: (value: boolean) => void;
  onSubmit: (event: FormEvent) => void;
  onSwitchMode: (mode: AuthMode) => void;
}

/**
 * Шаг регистрации. Фраза задаётся здесь же: без неё восстановление доступа
 * невозможно, а отдельная модалка после входа легко пропускалась.
 */
export function RegisterForm({
  username,
  displayName,
  password,
  recoveryPhrase,
  consent,
  isLoading,
  instance,
  t,
  onUsernameChange,
  onDisplayNameChange,
  onPasswordChange,
  onRecoveryPhraseChange,
  onConsentChange,
  onSubmit,
  onSwitchMode,
}: RegisterFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4" data-testid="register-form">
      <div className="space-y-2">
        <label
          htmlFor="register-username"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <AtSign className="text-muted-foreground h-4 w-4" />
          {t('auth.usernameOrEmail')}
        </label>
        <Input
          id="register-username"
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
          htmlFor="register-display-name"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <User className="text-muted-foreground h-4 w-4" />
          {t('auth.displayName')}
        </label>
        <Input
          id="register-display-name"
          type="text"
          value={displayName}
          onChange={(e) => onDisplayNameChange(e.target.value)}
          placeholder={t('auth.displayNamePlaceholder')}
          autoComplete="nickname"
          required
          className="h-10"
        />
      </div>

      <div className="space-y-2">
        <label
          htmlFor="register-password"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <Lock className="text-muted-foreground h-4 w-4" />
          {t('auth.password')}
        </label>
        <PasswordInput
          id="register-password"
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          placeholder={t('auth.passwordPlaceholder')}
          autoComplete="new-password"
          required
          className="h-10"
        />
      </div>

      <div className="space-y-2">
        <label
          htmlFor="register-recovery-phrase"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <KeyRound className="text-muted-foreground h-4 w-4" />
          {t('auth.recoveryPhraseLabel')}
        </label>
        <Input
          id="register-recovery-phrase"
          type="text"
          value={recoveryPhrase}
          onChange={(e) => onRecoveryPhraseChange(e.target.value)}
          placeholder={t('auth.recoveryPhrasePlaceholder')}
          autoComplete="off"
          required
          className="h-10"
        />
        <p className="text-muted-foreground text-xs">
          {t('auth.recoveryPhraseHint')}
        </p>
      </div>

      {instance.privacy.enabled && (
        <div className="flex items-start gap-2 text-sm">
          <Checkbox
            id="register-consent"
            checked={consent}
            onCheckedChange={(value) => onConsentChange(value === true)}
            data-testid="register-consent"
          />
          <label htmlFor="register-consent" className="leading-snug">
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
            {/* Редакции — отдельной строкой и мелким шрифтом: в одну
                строку дата переносилась посреди себя. */}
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
      )}
      <Button type="submit" className="mt-2 w-full" disabled={isLoading}>
        {isLoading ? (
          <span className="flex items-center gap-2">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {t('auth.creatingAccount')}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <UserPlus className="h-4 w-4" />
            {t('auth.createAndSignIn')}
          </span>
        )}
      </Button>

      <Button
        type="button"
        variant="link"
        className="w-full text-sm"
        onClick={() => onSwitchMode('login')}
      >
        {t('auth.backToLogin')}
      </Button>
    </form>
  );
}
