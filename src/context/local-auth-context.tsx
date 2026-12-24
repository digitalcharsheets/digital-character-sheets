'use client';

import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

import {
  clearLocalAccountData,
  clearLocalUser,
  getLocalUser,
  LocalUser,
  setLocalUser,
} from '@/lib/local-storage';
import { logFailure } from '@/lib/log';
import { resetNavigationTrail } from '@/lib/navigation-trail-store';

/**
 * ─── LANDMARK: AUTH CONTEXT (cookie-сессия) ─────────────────────────────────
 * Источник истины сессии — подписанная httpOnly-cookie, которую ставит
 * `/api/auth`. В localStorage остаётся только снимок профиля для UI (uid,
 * логин, displayName, флаг recovery-фразы): он не даёт доступа к данным и
 * при расхождении с сервером (401) сбрасывается.
 */

interface LoginResult {
  success: boolean;
  error?: string;
  isNewUser?: boolean;
  user?: LocalUser;
  /** Причина отказа от API: no_account / invalid_password / exists / … */
  reason?: string;
  /**
   * Пароль верный, но нужен второй фактор: сессии ещё нет, экран входа
   * переключается на ввод кода. Список способов приходит вместе с ответом.
   */
  twoFactorRequired?: boolean;
  methods?: Array<'totp' | 'email'>;
}

interface AccountExistsResult {
  exists: boolean;
  error?: string;
}

interface AuthResponseData {
  success?: boolean;
  user?: LocalUser;
  error?: string;
  reason?: string;
  isNewUser?: boolean;
  twoFactorRequired?: boolean;
  methods?: Array<'totp' | 'email'>;
}

type PostAuthResult =
  | { ok: true; data: AuthResponseData & { user: LocalUser } }
  | { ok: false; result: LoginResult };

/** Общий POST для /api/auth и /api/auth/register: разбор и ошибки одинаковы. */
async function postAuth(
  path: string,
  body: Record<string, unknown>,
  label: 'login' | 'registration',
): Promise<PostAuthResult> {
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res
      .json()
      .catch(() => null)) as AuthResponseData | null;

    if (!res.ok || !data?.success || !data?.user) {
      return {
        ok: false,
        result: {
          success: false,
          error: data?.error || `Server returned an error (${res.status}).`,
          reason: data?.reason,
          ...(data?.twoFactorRequired
            ? {
                twoFactorRequired: true,
                methods: data.methods ?? [],
              }
            : {}),
        },
      };
    }

    return { ok: true, data: data as AuthResponseData & { user: LocalUser } };
  } catch (error) {
    logFailure('client.auth.request.failed', error, { action: label });
    return {
      ok: false,
      result: { success: false, error: 'Failed to connect to server.' },
    };
  }
}

/**
 * ─── LANDMARK: LAST AUTH KIND ───────────────────────────────────────────────
 * Чем закончилась последняя авторизация в этой вкладке: `register` — создан
 * новый аккаунт, `login` — вход в существующий, `restore` — восстановление
 * доступа по фразе.
 *
 * Зачем это знать: черновик персонажа, сделанный до входа, имеет смысл
 * создавать только в новом аккаунте. При входе в существующий он остаётся
 * черновиком и показывается плашкой на дашборде — иначе приложение молча
 * добавляло «нового» персонажа и выглядело так, будто список потерян.
 */
export type LastAuthKind = 'register' | 'login' | 'restore';

interface LocalAuthContextType {
  user: LocalUser | null;
  isUserLoading: boolean;
  /** `null` — вкладку открыли с уже сохранённой сессией, авторизации не было. */
  lastAuthKind: LastAuthKind | null;
  login: (
    username: string,
    password: string,
    displayName?: string,
    totpCode?: string,
    /** Принятие политики: уходит только при повторной попытке после
     * `privacy_consent_required`, иначе поле просто отсутствует. */
    privacy?: { consent: boolean; version: string; termsVersion?: string },
  ) => Promise<LoginResult>;
  register: (
    username: string,
    password: string,
    displayName: string,
    recoveryPhrase: string,
    privacy: { consent: boolean; version: string; termsVersion?: string },
  ) => Promise<LoginResult>;
  accountExists: (username: string) => Promise<AccountExistsResult>;
  /**
   * Удалить СВОЙ аккаунт. Требует текущий пароль; при успехе сервер стирает
   * каталог и cookie, а контекст — локальный снимок профиля.
   */
  deleteAccount: (password: string, code?: string) => Promise<LoginResult>;
  logout: () => void;
  /** Выход на всех устройствах: гасит все сессии uid на сервере. */
  logoutEverywhere: () => Promise<boolean>;
  // LANDMARK: RESTORE_SESSION
  // Пишет сессию в оба состояния; используется и восстановлением по фразе.
  restoreSession: (user: LocalUser) => void;
  /**
   * Обновить локальный снимок профиля, не меняя `lastAuthKind` (в отличие от
   * `restoreSession`). Нужно админке после правки своей роли/логина.
   */
  updateUser: (user: LocalUser) => void;
  updateUserPhrase: (hasPhrase: boolean) => void;
}

const LocalAuthContext = createContext<LocalAuthContextType | undefined>(
  undefined,
);

export function LocalAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<LocalUser | null>(null);
  const [isUserLoading, setIsUserLoading] = useState(true);
  const [lastAuthKind, setLastAuthKind] = useState<LastAuthKind | null>(null);

  useEffect(() => {
    const storedUser = getLocalUser();
    setUser(storedUser);
    setIsUserLoading(false);

    // ─── LANDMARK: SESSION_REFRESH ──────────────────────────────────────────
    // localStorage — только снимок для мгновенного рендера. Роль, логин и
    // блокировка могли измениться на сервере (админка), поэтому один раз за
    // загрузку сверяемся с /api/auth/session:
    //   • 200 — обновляем снимок (пункт «Админка» без перелогина);
    //   • 401 — сессии нет / аккаунт удалён или заблокирован → гость.
    // Сетевую ошибку игнорируем: страницы сами обработают 401 на данных.
    if (!storedUser) return;

    let cancelled = false;
    void (async () => {
      try {
        // Таймаут: зависшая сессия не должна держать страницу в loading.
        const res = await fetch('/api/auth/session', {
          cache: 'no-store',
          signal: AbortSignal.timeout(15_000),
        });
        if (cancelled) return;
        if (res.status === 401) {
          clearLocalUser();
          // Сессия кончилась: трейл мог хранить страницы прежнего входа.
          resetNavigationTrail();
          setUser(null);
          setLastAuthKind(null);
          return;
        }
        const data = await res.json().catch(() => null);
        if (!cancelled && res.ok && data?.success && data?.user) {
          setLocalUser(data.user);
          setUser(data.user);
        }
      } catch {
        // Нет сети — оставляем локальный снимок.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // LANDMARK: RESTORE_SESSION
  // Единая точка записи сессии в оба состояния (localStorage-снимок и
  // серверный профиль): иначе они разъезжаются при login/register/restore.
  const restoreSession = useCallback((nextUser: LocalUser) => {
    setLocalUser(nextUser);
    setUser(nextUser);
    // login/register зовут restoreSession и перебивают вид своим значением
    // в том же тике — сюда попадает только восстановление по фразе.
    setLastAuthKind('restore');
  }, []);

  const updateUser = useCallback((nextUser: LocalUser) => {
    setLocalUser(nextUser);
    setUser(nextUser);
  }, []);

  const login = useCallback(
    async (
      username: string,
      password: string,
      displayName?: string,
      totpCode?: string,
      privacy?: { consent: boolean; version: string; termsVersion?: string },
    ): Promise<LoginResult> => {
      const auth = await postAuth(
        '/api/auth',
        {
          username,
          password,
          displayName,
          totpCode,
          ...(privacy
            ? {
                consent: privacy.consent,
                privacyVersion: privacy.version,
                termsVersion: privacy.termsVersion,
              }
            : {}),
        },
        'login',
      );
      if (!auth.ok) return auth.result;

      restoreSession(auth.data.user);
      resetNavigationTrail();
      setLastAuthKind('login');
      return {
        success: true,
        isNewUser: auth.data.isNewUser,
        user: auth.data.user,
      };
    },
    [restoreSession],
  );

  /**
   * Явная регистрация через /api/auth/register. В отличие от login, занятый
   * логин — ошибка (`reason: 'exists'`), а не вход в чужой аккаунт.
   */
  const register = useCallback(
    async (
      username: string,
      password: string,
      displayName: string,
      recoveryPhrase: string,
      privacy: { consent: boolean; version: string; termsVersion?: string },
    ): Promise<LoginResult> => {
      const auth = await postAuth(
        '/api/auth/register',
        {
          username,
          password,
          displayName,
          recoveryPhrase,
          consent: privacy.consent,
          privacyVersion: privacy.version,
          ...(privacy.termsVersion
            ? { termsVersion: privacy.termsVersion }
            : {}),
        },
        'registration',
      );
      if (!auth.ok) return auth.result;

      restoreSession(auth.data.user);
      resetNavigationTrail();
      setLastAuthKind('register');
      return { success: true, isNewUser: true, user: auth.data.user };
    },
    [restoreSession],
  );

  /** Проверка существования аккаунта (для страницы /login). */
  const accountExists = useCallback(
    async (username: string): Promise<AccountExistsResult> => {
      try {
        const res = await fetch('/api/auth/exists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          return {
            exists: false,
            error: data?.error || `Server returned an error (${res.status}).`,
          };
        }
        return { exists: !!data.exists };
      } catch (error) {
        logFailure('client.auth.account_check.failed', error);
        return { exists: false, error: 'Failed to connect to server.' };
      }
    },
    [],
  );

  /**
   * ─── LANDMARK: DELETE ACCOUNT (client) ─────────────────────────────────────
   * Пароль уходит на сервер для повторной аутентификации; одной cookie мало.
   * При успехе сервер уже стёр cookie и каталог данных, поэтому здесь только
   * чистим локальный снимок профиля (и устаревшие локальные листы) — иначе
   * приложение продолжило бы показывать «удалённого» пользователя до reload.
   */
  const deleteAccount = useCallback(
    async (password: string, code?: string): Promise<LoginResult> => {
      try {
        const res = await fetch('/api/auth/profile/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            password,
            ...(code ? { code } : {}),
          }),
        });

        const data = await res.json().catch(() => null);

        if (!res.ok || !data?.success) {
          return {
            success: false,
            error: data?.error || `Server returned an error (${res.status}).`,
            reason: data?.reason,
          };
        }

        clearLocalAccountData();
        setUser(null);
        setLastAuthKind(null);
        // Удаление аккаунта — потеря сессии: история вкладки не должна
        // предлагать вернуться на страницы удалённого пользователя.
        resetNavigationTrail();
        return { success: true };
      } catch (error) {
        logFailure('client.auth.account_delete.failed', error);
        return { success: false, error: 'Failed to connect to server.' };
      }
    },
    [],
  );

  const logout = useCallback(() => {
    // Стираем cookie на сервере; локальный снимок — в любом случае.
    try {
      void fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    } catch {
      // Сеть недоступна — cookie истечёт сама, локальный профиль уже чистим.
    }
    clearLocalUser();
    resetNavigationTrail();
    setUser(null);
    setLastAuthKind(null);
  }, []);

  const logoutEverywhere = useCallback(async () => {
    let ok = false;
    try {
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true }),
      });
      ok = res.ok;
    } catch {
      // Сеть недоступна: локальный снимок всё равно чистим, но честно
      // сообщаем, что сервер не подтвердил отзыв сессий.
      ok = false;
    }
    clearLocalUser();
    resetNavigationTrail();
    setUser(null);
    setLastAuthKind(null);
    return ok;
  }, []);

  const updateUserPhrase = useCallback(
    (hasPhrase: boolean) => {
      const current = user ?? getLocalUser();
      if (!current) return;

      const updated: LocalUser = { ...current, hasRecoveryPhrase: hasPhrase };
      setLocalUser(updated);
      setUser(updated);
    },
    [user],
  );

  return (
    <LocalAuthContext.Provider
      value={{
        user,
        isUserLoading,
        lastAuthKind,
        login,
        register,
        accountExists,
        deleteAccount,
        logout,
        logoutEverywhere,
        restoreSession,
        updateUser,
        updateUserPhrase,
      }}
    >
      {children}
    </LocalAuthContext.Provider>
  );
}

export function useLocalAuth() {
  const context = useContext(LocalAuthContext);
  if (context === undefined) {
    throw new Error('useLocalAuth must be used within a LocalAuthProvider');
  }
  return context;
}
