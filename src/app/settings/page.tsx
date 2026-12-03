// src/app/settings/page.tsx

'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { AlertCircle, CheckCircle2, Save } from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { AccessPanel } from '@/components/settings/access-panel';
import { DeleteAccountCard } from '@/components/settings/delete-account-card';
import { DisplaySettingsControls } from '@/components/settings/display-settings-controls';
import { EmailCard, EmailVerifyBanner } from '@/components/settings/email-card';
import { SessionsCard } from '@/components/settings/sessions-card';
import {
  isSettingsTab,
  SettingsTabs,
} from '@/components/settings/settings-tabs';
import { TotpCard } from '@/components/settings/totp-card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Separator } from '@/components/ui/separator';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { useUISettings } from '@/hooks/use-ui-settings';
import { currentPathname, loginPath, safeInternalPath } from '@/lib/routes';
import { MIN_PASSWORD_LENGTH } from '@/lib/security/password-policy';
import { phrasePolicyError } from '@/lib/security/phrase-policy';

export default function ProfileSettingsPage() {
  const { user, isUserLoading, restoreSession } = useLocalAuth();
  const { t } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab = isSettingsTab(rawTab) ? rawTab : 'account';

  // LANDMARK: BACK_NAVIGATION_LOGIC
  // Только внутренний путь: `//evil.example` — уже внешний URL.
  const backTarget = safeInternalPath(searchParams.get('from'));
  const isFromDashboard = backTarget === '/';

  const { isLoaded } = useUISettings();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryPhrase, setRecoveryPhrase] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginTotpCode, setLoginTotpCode] = useState('');
  const [loginError, setLoginError] = useState('');
  const [generalError, setGeneralError] = useState('');
  const [generalSuccess, setGeneralSuccess] = useState('');
  const [securityError, setSecurityError] = useState('');
  const [securitySuccess, setSecuritySuccess] = useState('');
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savingSecurity, setSavingSecurity] = useState(false);

  // Сохранение «Безопасности» обновляет user, но не должно затирать
  // несохранённую правку имени в соседней форме. Флаг пропускает ровно одно
  // обновление; обычная сверка сессии по-прежнему подставляет серверные
  // значения.
  const keepGeneralFields = useRef(false);

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.push(loginPath(currentPathname()));
      return;
    }
    if (!user) return;
    if (keepGeneralFields.current) {
      keepGeneralFields.current = false;
      return;
    }
    setDisplayName(user.displayName || '');
    setUsername(user.username || '');
  }, [user, isUserLoading, router]);

  const saveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setGeneralError('');
    setGeneralSuccess('');
    setLoginError('');

    const emailLoginChange =
      (username.includes('@') || user.username.includes('@')) &&
      username.trim().toLowerCase() !== user.username;
    if (emailLoginChange && !loginPassword) {
      setLoginError(t('settings.currentPasswordRequired'));
      return;
    }
    if (emailLoginChange && user.totpEnabled && !loginTotpCode.trim()) {
      setLoginError(t('settings.twoFactorRequired'));
      return;
    }

    setSavingGeneral(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newUsername: username,
          newDisplayName: displayName,
          // Пароль нужен только при смене логина на email или с него: смена
          // имени и обычного логина его не требует.
          currentPassword: emailLoginChange ? loginPassword : undefined,
          totpCode: emailLoginChange ? loginTotpCode || undefined : undefined,
        }),
      });

      const data = await res.json();
      if (data.success) {
        restoreSession(data.user);
        setGeneralSuccess(t('settings.saved'));
        setLoginPassword('');
        setLoginTotpCode('');
        setLoginError('');
      } else if (
        emailLoginChange &&
        ['invalid_password', 'totp_invalid', 'totp_unavailable'].includes(
          data.reason,
        )
      ) {
        setLoginError(data.error || t('settings.saveFailed'));
      } else {
        setGeneralError(data.error || t('settings.saveFailed'));
      }
    } catch (err) {
      setGeneralError(t('common.serverConnectionFailed'));
    } finally {
      setSavingGeneral(false);
    }
  };

  const saveSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSecurityError('');
    setSecuritySuccess('');

    if (password && password.length < MIN_PASSWORD_LENGTH) {
      setSecurityError(t('common.passwordMinLength'));
      return;
    }

    const changesPassword = password.trim() !== '';
    const changesPhrase = recoveryPhrase.trim() !== '';
    if (changesPhrase && phrasePolicyError(recoveryPhrase)) {
      setSecurityError(t('auth.phrasePolicy'));
      return;
    }
    if ((changesPassword || changesPhrase) && !currentPassword) {
      setSecurityError(t('settings.currentPasswordRequired'));
      return;
    }

    setSavingSecurity(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // API требует оба поля; шлём сохранённые значения, а не
          // несохранённую правку из соседней карточки.
          newUsername: user.username,
          newDisplayName: user.displayName || '',
          newPassword: password || undefined,
          newRecoveryPhrase: recoveryPhrase || undefined,
          currentPassword:
            changesPassword || changesPhrase ? currentPassword : undefined,
        }),
      });

      const data = await res.json();
      if (data.success) {
        keepGeneralFields.current = true;
        restoreSession(data.user);
        setSecuritySuccess(t('settings.saved'));
        setPassword('');
        setRecoveryPhrase('');
        setCurrentPassword('');
      } else {
        setSecurityError(data.error || t('settings.saveFailed'));
      }
    } catch (err) {
      setSecurityError(t('common.serverConnectionFailed'));
    } finally {
      setSavingSecurity(false);
    }
  };

  if (isUserLoading || !user || !isLoaded) return null;

  const emailLoginChange =
    (username.includes('@') || user.username.includes('@')) &&
    username.trim().toLowerCase() !== user.username;

  return (
    <AppFrame
      variant="wide"
      width="narrow"
      header={{ backHref: !isFromDashboard ? backTarget : undefined }}
    >
      <div className="mx-auto max-w-2xl">
        <PageHeader
          title={t('settings.profileSettings')}
          description={t('settings.profileSettingsDesc')}
        />
        <div className="mb-6 empty:hidden">
          <EmailVerifyBanner />
        </div>

        {/*
            ─── LANDMARK: GENERATED_ADMIN_PASSWORD_WARNING ───
            Если служебный админ создан при первом запуске, его пароль лежит в
            консоли и data/.initial-admin.txt. Напоминаем сменить его в карточке
            Security; после сохранения с новым паролем флаг снимается.
          */}
        {user.mustChangePassword && (
          <Alert variant="warning">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{t('admin.mustChangePassword')}</AlertDescription>
          </Alert>
        )}

        <SettingsTabs active={tab} />
        <AccessPanel />

        <div
          className="space-y-6"
          hidden={tab !== 'account'}
          data-testid="settings-panel-account"
        >
          <form onSubmit={saveGeneral}>
            <Card>
              <CardHeader>
                <CardTitle>{t('settings.generalInformation')}</CardTitle>
                <CardDescription>
                  {t('settings.updateYourDisplayNameAndLogin')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {generalError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{generalError}</AlertDescription>
                  </Alert>
                )}
                {generalSuccess && (
                  <Alert variant="success">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription>{generalSuccess}</AlertDescription>
                  </Alert>
                )}
                {user.role && user.role !== 'user' && (
                  <p className="text-muted-foreground text-right text-xs">
                    {t('settings.role')}:{' '}
                    {t(
                      user.role === 'admin'
                        ? 'admin.roleAdmin'
                        : 'admin.roleTester',
                    )}
                  </p>
                )}
                <div className="space-y-2">
                  <Label htmlFor="displayName">{t('common.displayName')}</Label>
                  <Input
                    id="displayName"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t('settings.usernamePlaceholder')}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="username">{t('auth.login')}</Label>
                  <Input
                    id="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={t('settings.emailPlaceholder')}
                  />
                </div>
                {emailLoginChange && (
                  <div className="space-y-3 rounded-md border p-3">
                    <p className="text-muted-foreground text-xs">
                      {t('settings.emailChangeHint')}
                    </p>
                    <div className="space-y-2">
                      <Label htmlFor="email-change-password">
                        {t('settings.currentPassword')}
                      </Label>
                      <PasswordInput
                        id="email-change-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder={t('settings.currentPasswordPlaceholder')}
                        autoComplete="current-password"
                      />
                    </div>
                    {user.totpEnabled && (
                      <div className="space-y-2">
                        <Label htmlFor="email-change-totp">
                          {t('settings.emailChangeTotp')}
                        </Label>
                        <Input
                          id="email-change-totp"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          value={loginTotpCode}
                          onChange={(e) => setLoginTotpCode(e.target.value)}
                        />
                      </div>
                    )}
                    {loginError && (
                      <p className="text-destructive text-sm" role="alert">
                        {loginError}
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
              <CardFooter>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={savingGeneral}
                >
                  {savingGeneral ? (
                    t('common.saving')
                  ) : (
                    <>
                      <Save className="mr-2 h-4 w-4" />
                      {t('common.saveChanges')}
                    </>
                  )}
                </Button>
              </CardFooter>
            </Card>
          </form>

          <EmailCard />
        </div>

        <div
          className="space-y-6"
          hidden={tab !== 'interface'}
          data-testid="settings-panel-interface"
        >
          {/* LANDMARK: DISPLAY_SETTINGS_CARD */}
          <Card>
            <CardHeader>
              <CardTitle>{t('settings.displaySettings')}</CardTitle>
              <CardDescription>
                {t('settings.adjustUiAppearance')}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DisplaySettingsControls resetClassName="w-full sm:w-auto" />
            </CardContent>
          </Card>
        </div>

        <div
          className="space-y-6"
          hidden={tab !== 'security'}
          data-testid="settings-panel-security"
        >
          <form onSubmit={saveSecurity}>
            <Card>
              <CardHeader>
                <CardTitle>{t('settings.security')}</CardTitle>
                <CardDescription>
                  {t('settings.updatePasswordAndRecovery')}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {securityError && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertDescription>{securityError}</AlertDescription>
                  </Alert>
                )}
                {securitySuccess && (
                  <Alert variant="success">
                    <CheckCircle2 className="h-4 w-4" />
                    <AlertDescription>{securitySuccess}</AlertDescription>
                  </Alert>
                )}
                <div className="space-y-2">
                  <Label htmlFor="currentPassword">
                    {t('settings.currentPassword')}
                  </Label>
                  <PasswordInput
                    id="currentPassword"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder={t('settings.currentPasswordPlaceholder')}
                    autoComplete="current-password"
                  />
                  <p className="text-muted-foreground text-xs">
                    {t('settings.currentPasswordHint')}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">{t('common.newPassword')}</Label>
                  <PasswordInput
                    id="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('settings.leaveBlankToKeepCurrent')}
                    autoComplete="new-password"
                  />
                </div>
                <Separator />
                <div className="space-y-2">
                  <Label htmlFor="recoveryPhrase">{t('auth.phrase')}</Label>
                  <Input
                    id="recoveryPhrase"
                    value={recoveryPhrase}
                    onChange={(e) => setRecoveryPhrase(e.target.value)}
                    placeholder={
                      user.hasRecoveryPhrase
                        ? t('settings.updateRecoveryPhrase')
                        : t('settings.addRecoveryPhrase')
                    }
                  />
                </div>
              </CardContent>
              <CardFooter>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={savingSecurity}
                >
                  {savingSecurity ? (
                    t('common.saving')
                  ) : (
                    <>
                      <Save className="mr-2 h-4 w-4" />
                      {t('common.saveChanges')}
                    </>
                  )}
                </Button>
              </CardFooter>
            </Card>
          </form>

          <TotpCard />

          <SessionsCard />
        </div>

        <div
          className="space-y-6"
          hidden={tab !== 'danger'}
          data-testid="settings-panel-danger"
        >
          {/* LANDMARK: DANGER_ZONE_OUTSIDE_PROFILE_FORM
              Вне <form>: у карточки свой диалог со своей формой; вложенные
              формы недопустимы и сломали бы submit профиля. */}
          <DeleteAccountCard />
        </div>
      </div>
    </AppFrame>
  );
}
