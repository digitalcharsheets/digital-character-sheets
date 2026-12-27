'use client';

import Link from 'next/link';

import { ArrowLeft } from 'lucide-react';

import { LoginBrandHeader } from '@/components/identity/login/login-brand-header';
import { LoginForm } from '@/components/identity/login/login-form';
import { RecoveryUpdateForm } from '@/components/identity/login/recovery-update-form';
import { RecoveryVerifyForm } from '@/components/identity/login/recovery-verify-form';
import { RegisterForm } from '@/components/identity/login/register-form';
import { TwoFactorStep } from '@/components/identity/login/two-factor-step';
import { useLoginPage } from '@/components/identity/login/use-login-page';
import { AppFrame } from '@/components/layout/app-frame';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';

/**
 * Маршрут `/login`. Шаги и их обработчики живут в секциях и хуке; здесь
 * остаётся общая рамка, чтобы переход между шагами не менял дерево DOM
 * карточки и её отступы.
 */
export default function LoginPage() {
  const page = useLoginPage();

  return (
    <AppFrame variant="compact" width="auth" header={{ authAction: 'none' }}>
      {/* Карточка центрируется в свободном месте, футер всегда внизу
            прокрутки: в строковом flex он встал бы рядом с карточкой. */}
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-md py-6">
          <LoginBrandHeader
            title={page.modeTitle}
            description={page.modeDescription}
            t={page.t}
          />

          <Card className="border-primary/10 shadow-lg">
            {page.mode !== 'login' && (
              <CardHeader className="flex flex-row justify-end pt-4 pb-0">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => page.switchMode('login')}
                  title={page.t('auth.backToLogin')}
                  aria-label={page.t('auth.backToLogin')}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              </CardHeader>
            )}

            <CardContent className={page.mode === 'login' ? 'pt-6' : undefined}>
              {page.notice && (
                <Alert className="mb-4" data-testid="auth-notice">
                  <AlertDescription>{page.notice}</AlertDescription>
                </Alert>
              )}

              {page.error && (
                <Alert
                  variant="destructive"
                  className="mb-4"
                  data-testid="auth-error"
                >
                  <AlertDescription>{page.error}</AlertDescription>
                </Alert>
              )}

              {page.mode === 'login' && page.twoFactor && (
                <TwoFactorStep
                  twoFactor={page.twoFactor}
                  code={page.twoFactorCode}
                  busy={page.twoFactorBusy}
                  notice={page.twoFactorNotice}
                  resendSecondsLeft={page.resendSecondsLeft}
                  t={page.t}
                  onTwoFactorChange={page.setTwoFactor}
                  onCodeChange={page.setTwoFactorCode}
                  onSendCode={page.sendEmailCode}
                  onVerify={page.verifyTwoFactor}
                  onReset={page.resetTwoFactor}
                  onSwitchMode={page.switchMode}
                />
              )}

              {page.mode === 'login' && !page.twoFactor && (
                <LoginForm
                  username={page.username}
                  password={page.password}
                  consent={page.consent}
                  consentNeeded={page.consentNeeded}
                  deleteConfirm={page.deleteConfirm}
                  preConsentBusy={page.preConsentBusy}
                  emailReset={page.emailReset}
                  isLoading={page.isFormLoading}
                  instance={page.instance}
                  t={page.t}
                  onUsernameChange={page.setUsername}
                  onPasswordChange={page.setPassword}
                  onConsentChange={page.setConsent}
                  onDeleteConfirmChange={page.setDeleteConfirm}
                  onSubmit={page.handleLogin}
                  onSwitchMode={page.switchMode}
                  onRunPreConsent={page.runPreConsent}
                />
              )}

              {page.mode === 'register' && (
                <RegisterForm
                  username={page.username}
                  displayName={page.displayName}
                  password={page.password}
                  recoveryPhrase={page.recoveryPhrase}
                  consent={page.consent}
                  isLoading={page.isFormLoading}
                  instance={page.instance}
                  t={page.t}
                  onUsernameChange={page.setUsername}
                  onDisplayNameChange={page.setDisplayName}
                  onPasswordChange={page.setPassword}
                  onRecoveryPhraseChange={page.setRecoveryPhrase}
                  onConsentChange={page.setConsent}
                  onSubmit={page.handleRegister}
                  onSwitchMode={page.switchMode}
                />
              )}

              {page.mode === 'recover' && page.recoveryStep === 'verify' && (
                <RecoveryVerifyForm
                  username={page.username}
                  recoveryPhraseInput={page.recoveryPhraseInput}
                  isLoading={page.isFormLoading}
                  t={page.t}
                  onUsernameChange={page.setUsername}
                  onRecoveryPhraseInputChange={page.setRecoveryPhraseInput}
                  onSubmit={page.handleRecoveryVerify}
                  onSwitchMode={page.switchMode}
                />
              )}

              {page.mode === 'recover' && page.recoveryStep === 'update' && (
                <RecoveryUpdateForm
                  newRecoveryPassword={page.newRecoveryPassword}
                  newRecoveryPhrase={page.newRecoveryPhrase}
                  isLoading={page.isFormLoading}
                  t={page.t}
                  onNewPasswordChange={page.setNewRecoveryPassword}
                  onNewPhraseChange={page.setNewRecoveryPhrase}
                  onSubmit={page.handleRecoveryUpdate}
                  onSwitchMode={page.switchMode}
                />
              )}

              <p className="text-muted-foreground mt-4 text-center text-xs">
                {page.t('auth.localDataNote')}
              </p>
            </CardContent>
          </Card>

          {/*
            Демо доступно без аккаунта. Показываем ход к нему только когда
            витрина на главной выключена: при включённой витрине её CTA уже
            ведёт в демо, и вторая ссылка конкурировала бы с формой входа.
          */}
          {page.mode === 'login' &&
            page.instance.showcase.demo &&
            !page.instance.showcase.presentation && (
              <p className="mt-4 text-center">
                <Link
                  href="/demo"
                  data-testid="login-demo-link"
                  className="text-primary-soft-foreground text-sm font-medium underline-offset-4 hover:underline"
                >
                  {page.t('showcase.openDemo')}
                </Link>
              </p>
            )}
        </div>
      </div>
    </AppFrame>
  );
}
