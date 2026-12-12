/**
 * ─── LANDMARK: SCREEN WAKE LOCK ─────────────────────────────────────────────
 * «Не выключать экран» на Screen Wake Lock API. Браузер отпускает блокировку
 * при уходе вкладки в фон, поэтому менеджер заново запрашивает её на
 * `visibilitychange`. Настройка хранится в `ui-keep-awake` и переживает
 * перезагрузку; запрос идёт после действия пользователя (переключатель), а
 * также при монтировании, если настройка была включена.
 *
 * Держать экран бодрым может не только настройка: публичный ТВ-экран
 * (`/display/<token>`) просит блокировку сам, независимо от неё. Поэтому
 * источников два и они складываются: глобальная настройка и «удержания»
 * страницей (`hold()`). Без этого эффект родительской оболочки, применяющий
 * настройку (по умолчанию выключена), гасил бы блокировку экрана сразу после
 * её запроса.
 *
 * API нет в части браузеров (и в SSR) — тогда состояние `supported: false`,
 * приложение работает как обычно.
 */

export interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
}

export interface WakeLockEnvironment {
  supported: boolean;
  request(): Promise<WakeLockSentinelLike>;
  isVisible(): boolean;
  onVisibilityChange(listener: () => void): () => void;
}

export interface WakeLockState {
  supported: boolean;
  active: boolean;
  error: boolean;
}

export interface WakeLockController {
  /** Глобальная настройка «не выключать экран» (`ui-keep-awake`). */
  setEnabled(enabled: boolean): void;
  /**
   * Удержание блокировки страницей: возвращает функцию-освобождение.
   * Экран стола держит её сам, чтобы ТВ не засыпал при выключенной настройке.
   */
  hold(): () => void;
  sync(): void;
  getState(): WakeLockState;
  subscribe(listener: () => void): () => void;
}

const SERVER_STATE: WakeLockState = {
  supported: false,
  active: false,
  error: false,
};

export function createWakeLockController(
  env: WakeLockEnvironment,
): WakeLockController {
  let settingsEnabled = false;
  let holds = 0;
  // Причин держать экран две: настройка и удержание страницей. Блокировка
  // нужна, пока жива хотя бы одна.
  const shouldHold = () => settingsEnabled || holds > 0;
  let sentinel: WakeLockSentinelLike | null = null;
  let requesting = false;
  let state: WakeLockState = {
    supported: env.supported,
    active: false,
    error: false,
  };
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const setState = (patch: Partial<WakeLockState>) => {
    state = { ...state, ...patch };
    notify();
  };

  const release = async (): Promise<void> => {
    const current = sentinel;
    sentinel = null;
    setState({ active: false });
    if (!current) return;
    try {
      await current.release();
    } catch {
      // Браузер мог уже отпустить блокировку сам.
    }
  };

  const acquire = async (): Promise<void> => {
    if (!shouldHold() || !env.supported || requesting || sentinel) return;
    if (!env.isVisible()) return;
    requesting = true;
    try {
      const lock = await env.request();
      if (!shouldHold()) {
        await lock.release();
        return;
      }
      sentinel = lock;
      setState({ active: true, error: false });
      lock.addEventListener?.('release', () => {
        if (sentinel !== lock) return;
        sentinel = null;
        setState({ active: false });
        // Браузер отпускает блокировку при скрытии вкладки; вернувшись,
        // запрашиваем снова, если экран всё ещё должен бодрствовать.
        if (shouldHold() && env.isVisible()) void acquire();
      });
    } catch {
      setState({ active: false, error: true });
    } finally {
      requesting = false;
    }
  };

  const sync = () => {
    if (!shouldHold()) {
      void release();
      return;
    }
    if (!env.isVisible()) {
      void release();
      return;
    }
    if (!sentinel) void acquire();
  };

  env.onVisibilityChange(sync);

  return {
    setEnabled(next: boolean) {
      if (settingsEnabled === next) return;
      settingsEnabled = next;
      if (shouldHold()) void acquire();
      else void release();
    },
    hold() {
      holds += 1;
      if (holds === 1 && shouldHold()) void acquire();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds -= 1;
        if (holds === 0 && !settingsEnabled) void release();
      };
    },
    sync,
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function browserEnvironment(): WakeLockEnvironment {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  return {
    supported,
    async request() {
      const wakeLock = (
        navigator as Navigator & {
          wakeLock: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
        }
      ).wakeLock;
      return wakeLock.request('screen');
    },
    isVisible: () =>
      typeof document === 'undefined' || document.visibilityState === 'visible',
    onVisibilityChange(listener) {
      if (typeof document === 'undefined') return () => undefined;
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
  };
}

/** Общий менеджер для приложения; создаётся один раз на клиенте. */
export const wakeLockController =
  createWakeLockController(browserEnvironment());

export const WAKE_LOCK_SERVER_STATE = SERVER_STATE;
