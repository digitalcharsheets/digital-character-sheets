'use client';

import { useEffect, useState, type FormEvent } from 'react';

import { useInstanceConfig } from '@/context/instance-config-context';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';
import { downloadJSON } from '@/lib/download';
import type { Language } from '@/lib/language';
import { PRIVACY_VERSION } from '@/lib/legal/privacy';
import { logConsole } from '@/lib/log';
import { resetNavigationTrail } from '@/lib/navigation-trail-store';
import { PENDING_CHARACTER_KEY } from '@/lib/pending-draft';
import { resumableReturnPath } from '@/lib/routes';
import { MIN_PASSWORD_LENGTH } from '@/lib/security/password-policy';
import { phrasePolicyError } from '@/lib/security/phrase-policy';

import type { AuthFailure, AuthMode, TwoFactorState } from './types';

/*
  Гостевой `/` при выключенной витрине отвечает 307 на `/login`. Клиентский
  роутер мог успеть сделать prefetch `/` до входа и закэшировать этот редирект;
  тогда `router.push('/')` после установки cookie оставил бы пользователя на
  форме входа. Полная навигация перечитывает свежую сессию и гарантирует
  дашборд; гостевой черновик, который превращает CharacterProvider, сюда не
  попадает — его ветка возвращается раньше.
*/
function continueAfterAuth(path: string): void {
  if (typeof window !== 'undefined') window.location.assign(path);
}

/**
 * Состояние и обработчики страницы входа. Разметка вынесена в секции, а
 * переходы между шагами (пароль → второй фактор, восстановление в два шага)
 * остаются здесь одним автоматом, чтобы условия не разъезжались по файлам.
 */
export function useLoginPage() {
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
  const [twoFactor, setTwoFactor] = useState<TwoFactorState | null>(null);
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
      continueAfterAuth(returnTo);
      return;
    }

    // Вход в существующий аккаунт: гостевой черновик персонажа НЕ создаётся
    // автоматически (CharacterProvider оставит его плашкой на дашборде),
    // поэтому здесь обычный переход на главную.
    if (result.isNewUser || !result.user?.hasRecoveryPhrase) {
      continueAfterAuth('/?setup_phrase=true');
    } else {
      continueAfterAuth('/');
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

  const verifyTwoFactor = async (event: FormEvent) => {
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
  const handleLogin = async (e: FormEvent) => {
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
  const handleRegister = async (e: FormEvent) => {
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
      continueAfterAuth(returnTo ?? '/');
    } else {
      setError(mapRegisterError(result));
      setIsLoading(false);
    }
  };

  // ─── Восстановление: шаг 1 — фраза, шаг 2 — новые пароль и фраза ──────────
  const handleRecoveryVerify = async (e: FormEvent) => {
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
      logConsole(
        'error',
        'client.recovery.verify.failed',
        '[recovery] verification failed:',
        err,
      );
      setError(t('auth.connectFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecoveryUpdate = async (e: FormEvent) => {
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
      logConsole(
        'error',
        'client.recovery.update.failed',
        '[recovery] credentials update failed:',
        err,
      );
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

  return {
    mode,
    error,
    notice,
    isFormLoading,
    consent,
    setConsent,
    username,
    setUsername,
    password,
    setPassword,
    displayName,
    setDisplayName,
    recoveryPhrase,
    setRecoveryPhrase,
    twoFactor,
    setTwoFactor,
    twoFactorCode,
    setTwoFactorCode,
    twoFactorBusy,
    twoFactorNotice,
    resendSecondsLeft,
    consentNeeded,
    deleteConfirm,
    setDeleteConfirm,
    preConsentBusy,
    emailReset,
    recoveryPhraseInput,
    setRecoveryPhraseInput,
    recoveryStep,
    newRecoveryPassword,
    setNewRecoveryPassword,
    newRecoveryPhrase,
    setNewRecoveryPhrase,
    instance,
    t,
    switchMode,
    resetTwoFactor,
    sendEmailCode,
    verifyTwoFactor,
    runPreConsent,
    handleLogin,
    handleRegister,
    handleRecoveryVerify,
    handleRecoveryUpdate,
    modeTitle,
    modeDescription,
  };
}
