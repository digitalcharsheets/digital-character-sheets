'use client';

import type { FormEvent } from 'react';

import { ArrowLeft, AtSign, KeyRound, LogIn } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import type { AuthMode, Translate, TwoFactorState } from './types';

interface TwoFactorStepProps {
  twoFactor: TwoFactorState;
  code: string;
  busy: boolean;
  notice: string;
  resendSecondsLeft: number;
  t: Translate;
  onTwoFactorChange: (next: TwoFactorState) => void;
  onCodeChange: (value: string) => void;
  onSendCode: () => void;
  onVerify: (event: FormEvent) => void;
  onReset: () => void;
  onSwitchMode: (mode: AuthMode) => void;
}

/**
 * Вторая ступень входа: выбор способа и ввод кода. Отдельный экран, а не поле
 * рядом с паролем, — так код не уходит вместе с паролем и его нельзя
 * попробовать вслепую.
 */
export function TwoFactorStep({
  twoFactor,
  code,
  busy,
  notice,
  resendSecondsLeft,
  t,
  onTwoFactorChange,
  onCodeChange,
  onSendCode,
  onVerify,
  onReset,
  onSwitchMode,
}: TwoFactorStepProps) {
  return (
    <div className="space-y-4" data-testid="two-factor-step">
      <div className="space-y-1">
        <h2 className="text-base font-medium">{t('auth.twoFactorTitle')}</h2>
        <p className="text-muted-foreground text-sm">
          {t('auth.twoFactorChoose')}
        </p>
      </div>

      {twoFactor.method === null && (
        <div className="grid gap-2 sm:grid-cols-2">
          {twoFactor.methods.includes('totp') && (
            <Button
              type="button"
              onClick={() =>
                onTwoFactorChange({ ...twoFactor, method: 'totp' })
              }
            >
              <KeyRound className="mr-2 h-4 w-4" />
              {t('auth.twoFactorApp')}
            </Button>
          )}
          {twoFactor.methods.includes('email') && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                onTwoFactorChange({ ...twoFactor, method: 'email' })
              }
            >
              <AtSign className="mr-2 h-4 w-4" />
              {t('auth.twoFactorEmail')}
            </Button>
          )}
        </div>
      )}

      {twoFactor.method !== null && (
        <form onSubmit={onVerify} className="space-y-4">
          {twoFactor.method === 'email' &&
            (twoFactor.sentTo ? (
              <p
                className="text-sm"
                aria-live="polite"
                data-testid="two-factor-sent"
              >
                {notice}
              </p>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={onSendCode}
                disabled={busy}
              >
                <AtSign className="mr-2 h-4 w-4" />
                {t('auth.twoFactorSendCode')}
              </Button>
            ))}

          <div className="space-y-2">
            <label
              htmlFor="auth-second-factor"
              className="flex items-center gap-2 text-sm font-medium"
            >
              <KeyRound className="text-muted-foreground h-4 w-4" />
              {t('auth.twoFactorCodeLabel')}
            </label>
            <Input
              id="auth-second-factor"
              value={code}
              onChange={(event) => onCodeChange(event.target.value)}
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              className="h-10"
            />
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={busy || !code.trim()}
          >
            <LogIn className="mr-2 h-4 w-4" />
            {busy ? t('common.saving') : t('auth.twoFactorVerify')}
          </Button>

          {twoFactor.method === 'email' && twoFactor.sentTo && (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={onSendCode}
              disabled={busy || resendSecondsLeft > 0}
            >
              {resendSecondsLeft > 0
                ? t('auth.twoFactorResendIn', {
                    seconds: String(resendSecondsLeft),
                  })
                : t('auth.twoFactorResend')}
            </Button>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {twoFactor.methods.length > 1 && (
              <Button
                type="button"
                variant="link"
                className="px-0"
                onClick={() =>
                  onTwoFactorChange({
                    ...twoFactor,
                    method: null,
                    sentTo: null,
                    retryAt: null,
                  })
                }
              >
                {t('auth.twoFactorAnotherMethod')}
              </Button>
            )}
            <Button
              type="button"
              variant="link"
              className="px-0"
              onClick={() => {
                onReset();
                onSwitchMode('recover');
              }}
            >
              {t('auth.twoFactorRecoveryHint')}
            </Button>
          </div>

          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={onReset}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            {t('auth.twoFactorBack')}
          </Button>
        </form>
      )}
    </div>
  );
}
