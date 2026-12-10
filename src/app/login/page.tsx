'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import {
  ArrowLeft,
  AtSign,
  KeyRound,
  Lock,
  LogIn,
  Scroll,
  User,
  UserPlus,
} from 'lucide-react';

import { AppFrame } from '@/components/layout/app-frame';
import { PageHeader } from '@/components/layout/page-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { downloadJSON } from '@/lib/download';
import type { Language } from '@/lib/language';
import { PRIVACY_VERSION } from '@/lib/legal/privacy';
import { resetNavigationTrail } from '@/lib/navigation-trail-store';
import { PENDING_CHARACTER_KEY } from '@/lib/pending-draft';
import { resumableReturnPath } from '@/lib/routes';
import { MIN_PASSWORD_LENGTH } from '@/lib/security/password-policy';
import { phrasePolicyError } from '@/lib/security/phrase-policy';

type AuthMode = 'login' | 'register' | 'recover';

interface AuthFailure {
  error?: string;
  reason?: string;
}

export default function LoginPage() {
  const router = useRouter();
  const { login, register, accountExists, restoreSession } = useLocalAuth();
  const [consent, setConsent] = useState(false);
  const { language, setLanguage, t } = useTranslation();
  const instance = useInstanceConfig();

  const [mode, setMode] = useState<AuthMode>('login');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Общие для входа/регистрации поля.
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [recoveryPhrase, setRecoveryPhrase] = useState('');
  /*
    Второй фактор: после верного пароля сервер сессии не выдаёт, а присылает
    список способов. `method === null` — экран выбора (так бывает, когда
    доступны и приложение, и почта); иначе сразу ввод кода.
  */
  const [twoFactor, setTwoFactor] = useState<{
    methods: Array<'totp' | 'email'>;
    method: 'totp' | 'email' | null;
    sentTo: string | null;
    retryAt: number | null;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [twoFactorNotice, setTwoFactorNotice] = useState('');
  // Момент кадра для отсчёта: секунда нужна только подписи кнопки повтора.
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Политика могла обновиться после регистрации: сервер отказывает во входе,
  // пока действующая редакция не принята. Чекбокс показывается только в этот
  // момент — постоянная галочка при входе раздражала бы тех, кто уже принял.
  const [consentNeeded, setConsentNeeded] = useState(false);
  // Удаление без принятия политики — в два шага: кнопка превращается в
  // подтверждение, а не открывает модалку поверх юридического блока.
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  // Куда вернуть после входа: `?next=` из ссылки на лист. Читаем из
  // `window.location`, а не через `useSearchParams`: страница пререндерится,
  // и хук потребовал бы Suspense-обёртку ради одного параметра.
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [preConsentBusy, setPreConsentBusy] = useState(false);
  const [emailReset, setEmailReset] = useState(false);

  // Восстановление доступа: шаг 1 — проверка фразы, шаг 2 — новые пароль и
  // фраза. Токен из шага 1 живёт только в состоянии страницы: сессия на
  // проверке фразы не выдаётся.
  const [recoveryPhraseInput, setRecoveryPhraseInput] = useState('');
  const [recoveryStep, setRecoveryStep] = useState<'verify' | 'update'>(
    'verify',
  );
  const [recoveryToken, setRecoveryToken] = useState('');
  const [newRecoveryPassword, setNewRecoveryPassword] = useState('');
  const [newRecoveryPhrase, setNewRecoveryPhrase] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/auth/email/status')
      .then((response) => response.json())
      .then((data: { enabled?: boolean; available?: boolean }) => {
        if (active) setEmailReset(Boolean(data.enabled && data.available));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('next');
    // Только свой путь и только тот, где после входа что-то ждёт: чужой адрес,
    // `/login`, мастер создания и демо-витрина отбрасываются (см.
    // `resumableReturnPath`). Иначе гость после входа снова видел пустую форму
    // создания вместо дашборда с черновиком.
    setReturnTo(resumableReturnPath(raw));
  }, []);

  // Отсчёт до повторной отправки кода: одна секунда — шаг подписи на кнопке.
  useEffect(() => {
    if (!twoFactor?.retryAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [twoFactor?.retryAt]);

  const resetTwoFactor = () => {
    setTwoFactor(null);
    setTwoFactorCode('');
    setTwoFactorNotice('');
    setError('');
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    setNotice('');
    // Уход из восстановления обнуляет токен: смена шага или логина не должна
    // оставлять чужой/устаревший токен в состоянии.
    setRecoveryStep('verify');
    setRecoveryToken('');
    setNewRecoveryPassword('');
    setNewRecoveryPhrase('');
    setRecoveryPhraseInput('');
    resetTwoFactor();
    setConsentNeeded(false);
    setDeleteConfirm(false);
  };

  const isFormLoading = isLoading;
  // Сколько секунд осталось до повторной отправки кода (0 — можно отправлять).
  const resendSecondsLeft = twoFactor?.retryAt
    ? Math.max(0, Math.ceil((twoFactor.retryAt - nowMs) / 1000))
    : 0;

  const afterSuccessfulLogin = (result: {
    isNewUser?: boolean;
    user?: { hasRecoveryPhrase?: boolean; language?: Language };
  }) => {
    /*
      Профиль помнит язык, выбранный на другом устройстве: сервер уже поставил
      cookie и следующий документ отрендерится на нём, но текущая вкладка —
      SPA, и провайдер живёт со старым состоянием. Догоняем его до перехода,
      иначе дашборд после входа оказался бы на другом языке, чем следующий
      переход по ссылке.
    */
    if (result.user?.language && result.user.language !== language) {
      setLanguage(result.user.language);
    }

    // Вернуться туда, откуда человека выкинуло: ссылку на лист он открывал
    // осознанно, и главная вместо неё выглядит как потеря.
    if (returnTo) {
      router.push(returnTo);
      return;
    }

    // Вход в существующий аккаунт: гостевой черновик персонажа НЕ создаётся
    // автоматически (CharacterProvider оставит его плашкой на дашборде),
    // поэтому здесь обычный переход на главную.
    if (result.isNewUser || !result.user?.hasRecoveryPhrase) {
      router.push('/?setup_phrase=true');
    } else {
      router.push('/');
    }
  };

  // ─── Второй фактор: выбор способа, код, повторная отправка ────────────────
  const startTwoFactor = (methods: Array<'totp' | 'email'>) => {
    setTwoFactor({
      methods,
      // Один доступный способ — не заставляем нажимать кнопку выбора.
      method: methods.length === 1 ? methods[0] : null,
      sentTo: null,
      retryAt: null,
    });
    setTwoFactorCode('');
    setTwoFactorNotice('');
    setError('');
  };

  const twoFactorErrorText = (reason?: string): string => {
    if (reason === 'challenge_required') return t('auth.twoFactorExpired');
    if (reason === 'email_otp_invalid' || reason === 'totp_invalid') {
      return t('auth.twoFactorInvalid');
    }
    if (reason === 'email_otp_expired') return t('auth.twoFactorCodeExpired');
    if (reason === 'email_otp_too_many_attempts' || reason === 'rate_limited') {
      return t('auth.twoFactorTooMany');
    }
    if (reason === 'mail_unavailable' || reason === 'method_unavailable') {
      return t('auth.twoFactorMailOff');
    }
    if (reason === 'totp_unavailable') return t('auth.totpUnavailable');
    if (reason === 'blocked') return t('auth.accountBlocked');
    return t('common.serverConnectionFailed');
  };

  const sendEmailCode = async () => {
    setError('');
    setTwoFactorBusy(true);
    try {
      const response = await fetch('/api/auth/2fa/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 'email' }),
      });
      const data = (await response.json().catch(() => null)) as {
        success?: boolean;
        sentTo?: string | null;
        retryAfterSeconds?: number;
        reason?: string;
      } | null;
      if (!response.ok || !data?.success) {
        setError(twoFactorErrorText(data?.reason));
        // Просроченный challenge уже не оживить — показываем экран пароля.
        if (data?.reason === 'challenge_required') resetTwoFactor();
        return;
      }
      // Часы отсчёта фиксируем вместе с состоянием: иначе первый кадр кнопки
      // считает остаток от момента монтирования и показывает 62 вместо 60.
      const requestedAt = Date.now();
      setNowMs(requestedAt);
      setTwoFactor((current) =>
        current
          ? {
              ...current,
              method: 'email',
              sentTo: data.sentTo ?? null,
              retryAt: requestedAt + (data.retryAfterSeconds ?? 60) * 1000,
            }
          : current,
      );
      setTwoFactorNotice(
        t('auth.twoFactorSentTo', { email: data.sentTo ?? '' }),
      );
    } catch {
      setError(t('common.serverConnectionFailed'));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const verifyTwoFactor = async (event: React.FormEvent) => {
    event.preventDefault();
    const method = twoFactor?.method;
    if (!method || !twoFactorCode.trim()) return;
    setError('');
    setTwoFactorBusy(true);
    try {
      const response = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, code: twoFactorCode.trim() }),
      });
      const data = (await response.json().catch(() => null)) as {
        success?: boolean;
        user?: Parameters<typeof restoreSession>[0];
        reason?: string;
      } | null;
      if (!response.ok || !data?.success || !data.user) {
        setError(twoFactorErrorText(data?.reason));
        if (data?.reason === 'challenge_required') resetTwoFactor();
        return;
      }
      // Сессию поставил сервер; локальный снимок профиля догоняем здесь.
      restoreSession(data.user);
      resetNavigationTrail();
      afterSuccessfulLogin({ user: data.user });
    } catch {
      setError(t('common.serverConnectionFailed'));
    } finally {
      setTwoFactorBusy(false);
    }
  };

  const mapLoginError = (result: AuthFailure): string => {
    // Сервер не различает «нет аккаунта» и «неверный пароль» (SEC-9), поэтому
    // и UI показывает общую формулировку. Подсказку «аккаунт не найден» даёт
    // только отдельная проверка существования (она под лимитом).
    if (result.reason === 'invalid_credentials') {
      return t('auth.invalidCredentials');
    }
    if (
      result.reason === 'no_account' ||
      /no account found/i.test(result.error || '')
    ) {
      return t('auth.noAccountFound');
    }
    if (
      result.reason === 'invalid_password' ||
      /incorrect password/i.test(result.error || '')
    ) {
      return t('auth.incorrectPassword');
    }
    if (
      result.reason === 'blocked' ||
      /blocked by an administrator/i.test(result.error || '')
    ) {
      return t('auth.accountBlocked');
    }
    if (result.reason === 'login_restricted') {
      return t('auth.loginRestricted');
    }
    if (result.reason === 'registration_closed') {
      return t('auth.registrationClosed');
    }
    return result.error || t('auth.loginFailed');
  };

  const mapRegisterError = (result: AuthFailure): string => {
    if (
      result.reason === 'exists' ||
      /already registered/i.test(result.error || '')
    ) {
      return t('auth.accountExists');
    }
    if (
      result.reason === 'invalid_phrase' ||
      /recovery phrase/i.test(result.error || '')
    ) {
      return t('auth.phrasePolicy');
    }
    if (/4 characters/i.test(result.error || '')) {
      return t('common.passwordMinLength');
    }
    return result.error || t('auth.registrationFailed');
  };

  /**
   * Тексты для отказов восстановления. Сервер намеренно не различает «нет
   * аккаунта» и «фраза не та» (SEC-9), поэтому и UI не подсказывает разницу:
   * пользователь видит одну формулировку и не может перебирать логины.
   */
  const mapRecoveryError = (reason: string | undefined): string => {
    if (reason === 'rate_limited') return t('auth.recoveryRateLimited');
    if (reason === 'invalid_input') return t('auth.fillAllFields');
    if (reason === 'invalid_token') return t('auth.recoveryTokenInvalid');
    if (reason === 'recovery_failed') return t('auth.recoveryFailed');
    return t('auth.genericError');
  };

  /**
   * Права субъекта до принятия редакции: экспорт и удаление. Оба идут через
   * /api/auth/pre-consent с паролем (и TOTP), сессии при этом не выдают —
   * поэтому и вызываются со страницы согласия, а не из приложения.
   */
  const runPreConsent = async (action: 'export' | 'delete') => {
    setError('');
    setPreConsentBusy(true);
    try {
      const response = await fetch('/api/auth/pre-consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, username, password }),
      });

      if (!response.ok) {
        const failure = (await response.json().catch(() => null)) as {
          reason?: string;
        } | null;
        // Разные причины — разные советы: «принята» значит «просто войдите»,
        // а не «проверьте пароль».
        setError(
          failure?.reason === 'consent_not_required'
            ? t('auth.preConsentAlreadyAccepted')
            : failure?.reason === 'invalid_credentials' ||
                failure?.reason === 'invalid_password'
              ? t('auth.preConsentFailed')
              : t('auth.preConsentServerError'),
        );
        return;
      }

      if (action === 'delete') {
        setConsentNeeded(false);
        setDeleteConfirm(false);
        switchMode('login');
        setNotice(t('auth.preConsentDeleted'));
        return;
      }

      const payload = await response.json().catch(() => null);
      if (payload) {
        downloadJSON(payload, `dcs_characters_all_${username}.json`);
      }
    } catch {
      setError(t('auth.preConsentFailed'));
    } finally {
      setPreConsentBusy(false);
    }
  };

  // ─── Вход: сначала проверяем существование аккаунта ───────────────────────
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!username || !password) {
      setError(t('auth.enterUsernamePassword'));
      return;
    }

    setIsLoading(true);

    const check = await accountExists(username.trim());
    if (check.error) {
      setError(t('auth.connectFailed'));
      setIsLoading(false);
      return;
    }
    if (!check.exists) {
      setError(t('auth.noAccountFound'));
      setIsLoading(false);
      return;
    }

    if (consentNeeded && !consent) {
      setError(t('auth.consentRequired'));
      setIsLoading(false);
      return;
    }

    const result = await login(
      username,
      password,
      undefined,
      undefined,
      consentNeeded
        ? {
            consent,
            version: PRIVACY_VERSION,
            termsVersion: instance.terms.enabled
              ? instance.terms.version
              : undefined,
          }
        : undefined,
    );

    if (result.success) {
      afterSuccessfulLogin(result);
    } else if (result.twoFactorRequired) {
      startTwoFactor(result.methods ?? []);
      setIsLoading(false);
    } else if (result.reason === 'privacy_consent_required') {
      setConsentNeeded(true);
      setError(t('auth.consentRequiredLogin'));
      setIsLoading(false);
    } else if (result.reason === 'privacy_version_mismatch') {
      setError(t('auth.consentVersionMismatch'));
      setIsLoading(false);
    } else if (result.reason === 'totp_unavailable') {
      setError(t('auth.totpUnavailable'));
      setIsLoading(false);
    } else {
      setError(mapLoginError(result));
      setIsLoading(false);
    }
  };

  // ─── Регистрация: логин + отображаемое имя + пароль + фраза ───────────────
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!username || !displayName || !password || !recoveryPhrase) {
      setError(t('auth.fillAllFields'));
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t('common.passwordMinLength'));
      return;
    }
    if (phrasePolicyError(recoveryPhrase)) {
      setError(t('auth.phrasePolicy'));
      return;
    }
    if (instance.privacy.enabled && !consent) {
      setError(t('auth.consentRequired'));
      return;
    }

    setIsLoading(true);
    const result = await register(
      username,
      password,
      displayName,
      recoveryPhrase,
      {
        consent,
        version: PRIVACY_VERSION,
        termsVersion: instance.terms.enabled
          ? instance.terms.version
          : undefined,
      },
    );

    if (result.success) {
      // Если CharacterProvider уже создаёт отложенного персонажа — не мешаем
      // ему навигацией: черновик гостя при регистрации превращается в лист,
      // и открывать его должен провайдер, а не страница логина.
      if (
        typeof window !== 'undefined' &&
        sessionStorage.getItem(PENDING_CHARACTER_KEY)
      ) {
        return;
      }
      // Фраза задана при регистрации — модалка setup_phrase не нужна.
      // Со ссылкой на чужой лист вернём туда: страница сама объяснит, что
      // листа нет в этом аккаунте.
      router.push(returnTo ?? '/');
    } else {
      setError(mapRegisterError(result));
      setIsLoading(false);
    }
  };

  // ─── Восстановление: шаг 1 — фраза, шаг 2 — новые пароль и фраза ──────────
  const handleRecoveryVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!username || !recoveryPhraseInput) {
      setError(t('auth.fillAllFields'));
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/recover/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, recoveryPhrase: recoveryPhraseInput }),
      });

      const data = await res.json().catch(() => null);

      // Сессию проверка фразы не выдаёт: сервер отвечает одноразовым токеном,
      // которым второй шаг и меняет пароль.
      if (!res.ok || !data?.success || !data?.token) {
        setError(mapRecoveryError(data?.reason));
        return;
      }

      setRecoveryToken(data.token);
      setRecoveryStep('update');
    } catch (err) {
      console.error('[recovery] verification failed:', err);
      setError(t('auth.connectFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecoveryUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!newRecoveryPassword || !newRecoveryPhrase) {
      setError(t('auth.fillAllFields'));
      return;
    }
    if (newRecoveryPassword.length < MIN_PASSWORD_LENGTH) {
      setError(t('common.passwordMinLength'));
      return;
    }
    if (phrasePolicyError(newRecoveryPhrase)) {
      setError(t('auth.phrasePolicy'));
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/recover/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: recoveryToken,
          newPassword: newRecoveryPassword,
          newRecoveryPhrase,
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.success) {
        // Погашенный/просроченный токен возвращает на шаг проверки фразы.
        if (data?.reason === 'invalid_token') {
          setRecoveryStep('verify');
          setRecoveryToken('');
        }
        setError(mapRecoveryError(data?.reason));
        return;
      }

      // Логина в запросе нет — подставляем тот, с которым проверяли фразу.
      switchMode('login');
      setPassword('');
      setNotice(t('auth.recoverySuccess'));
    } catch (err) {
      console.error('[recovery] credentials update failed:', err);
      setError(t('auth.connectFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  const isRecoveryUpdate = mode === 'recover' && recoveryStep === 'update';

  const modeTitle =
    mode === 'login'
      ? t('auth.loginTitle')
      : mode === 'register'
        ? t('auth.registerTitle')
        : isRecoveryUpdate
          ? t('auth.resetCredentialsTitle')
          : t('auth.recoverTitle');

  const modeDescription =
    mode === 'login'
      ? t('auth.loginDesc')
      : mode === 'register'
        ? t('auth.registerDesc')
        : isRecoveryUpdate
          ? t('auth.resetCredentialsDesc')
          : t('auth.recoverDesc');

  return (
    <AppFrame variant="compact" width="auth" header={{ authAction: 'none' }}>
      {/* Карточка центрируется в свободном месте, футер всегда внизу
            прокрутки: в строковом flex он встал бы рядом с карточкой. */}
      <div className="flex flex-1 items-center justify-center">
        <div className="w-full max-w-md py-6">
          <div className="mb-6 text-center">
            <div className="border-primary/20 bg-primary/10 mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full border">
              <Scroll className="text-primary h-8 w-8" />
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
            title={modeTitle}
            description={modeDescription}
            titleTestId="auth-card-title"
          />

          <Card className="border-primary/10 shadow-lg">
            {mode !== 'login' && (
              <CardHeader className="flex flex-row justify-end pt-4 pb-0">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => switchMode('login')}
                  title={t('auth.backToLogin')}
                  aria-label={t('auth.backToLogin')}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              </CardHeader>
            )}

            <CardContent className={mode === 'login' ? 'pt-6' : undefined}>
              {notice && (
                <Alert className="mb-4" data-testid="auth-notice">
                  <AlertDescription>{notice}</AlertDescription>
                </Alert>
              )}

              {error && (
                <Alert
                  variant="destructive"
                  className="mb-4"
                  data-testid="auth-error"
                >
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}

              {mode === 'login' && twoFactor && (
                <div className="space-y-4" data-testid="two-factor-step">
                  <div className="space-y-1">
                    <h2 className="text-base font-medium">
                      {t('auth.twoFactorTitle')}
                    </h2>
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
                            setTwoFactor({ ...twoFactor, method: 'totp' })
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
                            setTwoFactor({ ...twoFactor, method: 'email' })
                          }
                        >
                          <AtSign className="mr-2 h-4 w-4" />
                          {t('auth.twoFactorEmail')}
                        </Button>
                      )}
                    </div>
                  )}

                  {twoFactor.method !== null && (
                    <form onSubmit={verifyTwoFactor} className="space-y-4">
                      {twoFactor.method === 'email' &&
                        (twoFactor.sentTo ? (
                          <p
                            className="text-sm"
                            aria-live="polite"
                            data-testid="two-factor-sent"
                          >
                            {twoFactorNotice}
                          </p>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            className="w-full"
                            onClick={sendEmailCode}
                            disabled={twoFactorBusy}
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
                          value={twoFactorCode}
                          onChange={(event) =>
                            setTwoFactorCode(event.target.value)
                          }
                          autoFocus
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          className="h-10"
                        />
                      </div>

                      <Button
                        type="submit"
                        className="w-full"
                        disabled={twoFactorBusy || !twoFactorCode.trim()}
                      >
                        <LogIn className="mr-2 h-4 w-4" />
                        {twoFactorBusy
                          ? t('common.saving')
                          : t('auth.twoFactorVerify')}
                      </Button>

                      {twoFactor.method === 'email' && twoFactor.sentTo && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="w-full"
                          onClick={sendEmailCode}
                          disabled={twoFactorBusy || resendSecondsLeft > 0}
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
                              setTwoFactor({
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
                            resetTwoFactor();
                            switchMode('recover');
                          }}
                        >
                          {t('auth.twoFactorRecoveryHint')}
                        </Button>
                      </div>

                      <Button
                        type="button"
                        variant="ghost"
                        className="w-full"
                        onClick={resetTwoFactor}
                      >
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        {t('auth.twoFactorBack')}
                      </Button>
                    </form>
                  )}
                </div>
              )}

              {mode === 'login' && !twoFactor && (
                <form onSubmit={handleLogin} className="space-y-4">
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
                      onChange={(e) => setUsername(e.target.value)}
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
                      onChange={(e) => setPassword(e.target.value)}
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
                          onCheckedChange={(value) =>
                            setConsent(value === true)
                          }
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
                            onClick={() => void runPreConsent('export')}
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
                              onClick={() => void runPreConsent('delete')}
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
                              onClick={() => setDeleteConfirm(true)}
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
                      onClick={() => switchMode('recover')}
                    >
                      {t('auth.forgotPassword')}
                    </Button>
                    {emailReset && (
                      <Button asChild variant="link" className="px-0 text-sm">
                        <Link href="/reset-password">
                          {t('auth.resetByEmail')}
                        </Link>
                      </Button>
                    )}
                  </div>

                  <Button
                    type="submit"
                    className="mt-2 w-full"
                    disabled={isFormLoading}
                  >
                    {isFormLoading ? (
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
                      onClick={() => switchMode('register')}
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
                      {t('auth.registrationClosed')}{' '}
                      {t('auth.registrationClosedHint')}
                    </p>
                  )}
                </form>
              )}

              {mode === 'register' && (
                <form
                  onSubmit={handleRegister}
                  className="space-y-4"
                  data-testid="register-form"
                >
                  <div className="space-y-2">
                    <label
                      htmlFor="register-username"
                      className="flex items-center gap-2 text-sm font-medium"
                    >
                      <User className="text-muted-foreground h-4 w-4" />
                      {t('auth.usernameOrEmail')}
                    </label>
                    <Input
                      id="register-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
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
                      <AtSign className="text-muted-foreground h-4 w-4" />
                      {t('auth.displayName')}
                    </label>
                    <Input
                      id="register-display-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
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
                      onChange={(e) => setPassword(e.target.value)}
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
                      onChange={(e) => setRecoveryPhrase(e.target.value)}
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
                        onCheckedChange={(value) => setConsent(value === true)}
                        data-testid="register-consent"
                      />
                      <label
                        htmlFor="register-consent"
                        className="leading-snug"
                      >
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
                  <Button
                    type="submit"
                    className="mt-2 w-full"
                    disabled={isFormLoading}
                  >
                    {isFormLoading ? (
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
                    onClick={() => switchMode('login')}
                  >
                    {t('auth.backToLogin')}
                  </Button>
                </form>
              )}

              {mode === 'recover' && recoveryStep === 'verify' && (
                <form onSubmit={handleRecoveryVerify} className="space-y-4">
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
                      onChange={(e) => setUsername(e.target.value)}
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
                      onChange={(e) => setRecoveryPhraseInput(e.target.value)}
                      placeholder={t('auth.recoveryPhrasePlaceholder')}
                      autoComplete="off"
                      required
                      className="h-10"
                    />
                    <p className="text-muted-foreground text-xs">
                      {t('auth.phraseMatchHint')}
                    </p>
                  </div>

                  <Button
                    type="submit"
                    className="mt-2 w-full"
                    disabled={isFormLoading}
                  >
                    {isFormLoading ? (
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
                    onClick={() => switchMode('login')}
                    data-testid="back-to-login"
                  >
                    {t('auth.backToLogin')}
                  </Button>
                </form>
              )}

              {mode === 'recover' && recoveryStep === 'update' && (
                <form
                  onSubmit={handleRecoveryUpdate}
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
                      onChange={(e) => setNewRecoveryPassword(e.target.value)}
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
                      onChange={(e) => setNewRecoveryPhrase(e.target.value)}
                      placeholder={t('auth.recoveryPhrasePlaceholder')}
                      autoComplete="off"
                      required
                      className="h-10"
                    />
                    <p className="text-muted-foreground text-xs">
                      {t('auth.phraseHint')}
                    </p>
                  </div>

                  <Button
                    type="submit"
                    className="mt-2 w-full"
                    disabled={isFormLoading}
                  >
                    {isFormLoading ? (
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
                    onClick={() => switchMode('login')}
                    data-testid="back-to-login"
                  >
                    {t('auth.backToLogin')}
                  </Button>
                </form>
              )}

              <p className="text-muted-foreground mt-4 text-center text-xs">
                {t('auth.localDataNote')}
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppFrame>
  );
}
