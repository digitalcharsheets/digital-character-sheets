'use client';

import type { FormEvent } from 'react';

import { KeyRound, Lock } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';

import type { AuthMode, Translate } from './types';

interface RecoveryUpdateFormProps {
  newRecoveryPassword: string;
  newRecoveryPhrase: string;
  isLoading: boolean;
  t: Translate;
  onNewPasswordChange: (value: string) => void;
  onNewPhraseChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onSwitchMode: (mode: AuthMode) => void;
}

/**
 * Второй шаг восстановления: новые пароль и фраза. Токен шага проверки живёт
 * в состоянии страницы, поэтому обновление не требует повторного входа.
 */
export function RecoveryUpdateForm({
  newRecoveryPassword,
  newRecoveryPhrase,
  isLoading,
  t,
  onNewPasswordChange,
  onNewPhraseChange,
  onSubmit,
  onSwitchMode,
}: RecoveryUpdateFormProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4"
      data-testid="recover-update-form"
    >
      <div className="space-y-2">
        <label
          htmlFor="recover-new-password"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <Lock className="text-muted-foreground h-4 w-4" />
          {t('common.newPassword')}
        </label>
        <PasswordInput
          id="recover-new-password"
          value={newRecoveryPassword}
          onChange={(e) => onNewPasswordChange(e.target.value)}
          placeholder={t('auth.passwordPlaceholder')}
          autoComplete="new-password"
          required
          className="h-10"
        />
      </div>

      <div className="space-y-2">
        <label
          htmlFor="recover-new-phrase"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <KeyRound className="text-muted-foreground h-4 w-4" />
          {t('auth.phrase')}
        </label>
        <Input
          id="recover-new-phrase"
          value={newRecoveryPhrase}
          onChange={(e) => onNewPhraseChange(e.target.value)}
          placeholder={t('auth.recoveryPhrasePlaceholder')}
          autoComplete="off"
          required
          className="h-10"
        />
        <p className="text-muted-foreground text-xs">{t('auth.phraseHint')}</p>
      </div>

      <Button type="submit" className="mt-2 w-full" disabled={isLoading}>
        {isLoading ? (
          <span className="flex items-center gap-2">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {t('common.saving')}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            {t('auth.saveAndContinue')}
          </span>
        )}
      </Button>

      <Button
        type="button"
        variant="link"
        className="w-full text-sm"
        onClick={() => onSwitchMode('login')}
        data-testid="back-to-login"
      >
        {t('auth.backToLogin')}
      </Button>
    </form>
  );
}
