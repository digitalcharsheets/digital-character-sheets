'use client';

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { ReauthDialog } from '@/components/settings/reauth-dialog';
import { fetchWithSudo } from '@/lib/sudo-fetch';

interface SudoContextValue {
  requestSudo: () => Promise<boolean>;
  sudoFetch: (
    input: RequestInfo | URL,
    init?: RequestInit,
  ) => Promise<Response>;
}

const SudoContext = createContext<SudoContextValue | undefined>(undefined);

/**
 * ─── LANDMARK: SUDO PROVIDER ────────────────────────────────────────────────
 * Общий диалог подтверждения для всех защищённых действий кабинета. Компонент
 * просит `sudoFetch`; при `403 sudo_required` провайдер открывает диалог и
 * после успеха повторяет тот же запрос один раз. Пароль не хранится: его
 * держит только форма диалога до закрытия.
 */
export function SudoProvider({
  children,
  scope = 'settings',
}: {
  children: ReactNode;
  scope?: 'settings' | 'admin';
}) {
  const [open, setOpen] = useState(false);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setOpen(false);
    resolve?.(confirmed);
    if (confirmed && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('dcs:sudo-changed'));
    }
  }, []);

  const requestSudo = useCallback(() => {
    resolver.current?.(false);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setOpen(true);
    });
  }, []);

  const sudoFetch = useCallback(
    (input: RequestInfo | URL, init?: RequestInit) =>
      fetchWithSudo(input, init, requestSudo),
    [requestSudo],
  );

  return (
    <SudoContext.Provider value={{ requestSudo, sudoFetch }}>
      {children}
      <ReauthDialog
        open={open}
        onOpenChange={(next) => {
          if (next) setOpen(true);
          else settle(false);
        }}
        onSuccess={() => settle(true)}
        scope={scope}
      />
    </SudoContext.Provider>
  );
}

export function useSudo(): SudoContextValue {
  const context = useContext(SudoContext);
  if (!context) {
    throw new Error('useSudo must be used inside SudoProvider');
  }
  return context;
}
