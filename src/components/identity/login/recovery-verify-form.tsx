'use client';

import type { FormEvent } from 'react';

import { KeyRound, User } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import type { AuthMode, Translate } from './types';

interface RecoveryVerifyFormProps {
  username: string;
  recoveryPhraseInput: string;
  isLoading: boolean;
  t: Translate;
  onUsernameChange: (value: string) => void;
  onRecoveryPhraseInputChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onSwitchMode: (mode: AuthMode) => void;
}

/**
 * Первый шаг восстановления: логин и фраза. Сессии этот шаг не даёт — сервер
 * отвечает только одноразовым токеном для смены пароля.
 */
export function RecoveryVerifyForm({
  username,
  recoveryPhraseInput,
  isLoading,
  t,
  onUsernameChange,
  onRecoveryPhraseInputChange,
  onSubmit,
  onSwitchMode,
}: RecoveryVerifyFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-2">
        <label
          htmlFor="recover-username"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <User className="text-muted-foreground h-4 w-4" />
          {t('auth.accountUsernameOrEmail')}
        </label>
        <Input
          id="recover-username"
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
          htmlFor="recover-phrase"
          className="flex items-center gap-2 text-sm font-medium"
        >
          <KeyRound className="text-muted-foreground h-4 w-4" />
          {t('auth.yourRecoveryPhrase')}
        </label>
        <Input
          id="recover-phrase"
          value={recoveryPhraseInput}
          onChange={(e) => onRecoveryPhraseInputChange(e.target.value)}
          placeholder={t('auth.recoveryPhrasePlaceholder')}
          autoComplete="off"
          required
          className="h-10"
        />
        <p className="text-muted-foreground text-xs">
          {t('auth.phraseMatchHint')}
        </p>
      </div>

      <Button type="submit" className="mt-2 w-full" disabled={isLoading}>
        {isLoading ? (
          <span className="flex items-center gap-2">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {t('auth.verifying')}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            {t('auth.verifyContinue')}
          </span>
        )}
      </Button>

      {/* LANDMARK: BACK_TO_LOGIN */}
      {/* Возврат к входу тем же переключателем, что и в регистрации. */}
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
