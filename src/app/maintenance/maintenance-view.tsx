'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Wrench } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import {
  readMaintenanceProbe,
  type MaintenanceProbe,
} from '@/lib/maintenance-probe';

/**
 * ─── LANDMARK: MAINTENANCE VIEW ────────────────────────────────────────────
 * Экран обслуживания без футера и меню: они тянут `/api/version` и профиль,
 * а при обслуживании это лишние запросы к серверу, который обновляют.
 *
 * Проба `/api/health` идёт сразу, далее каждые 10 с и по возврату
 * видимости/фокусу/сети. `ready` — возвращаемся на главную; `maintenance` —
 * «ещё обслуживание»; `degraded`/`unreachable` — «не удалось проверить»,
 * без редиректа (сломанный data-dir не «поднялся»). Кнопка повторяет пробу
 * вручную, результат озвучивается через `aria-live`.
 */
const PROBE_INTERVAL_MS = 10_000;
const PROBE_TIMEOUT_MS = 10_000;

export function MaintenanceView() {
  const { t } = useTranslation();
  const [probe, setProbe] = useState<MaintenanceProbe | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const check = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsChecking(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
    try {
      const response = await fetch('/api/health', {
        cache: 'no-store',
        signal: controller.signal,
      });
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      if (!mountedRef.current) return;
      const result = readMaintenanceProbe(response.status, body);
      setProbe(result);
      if (result === 'ready') {
        // `replace`, а не `assign`: в истории не должно остаться заглушки.
        window.location.replace('/');
      }
    } catch {
      // Сеть/таймаут: сервер может быть как раз в процессе перезапуска.
      if (mountedRef.current) setProbe('unreachable');
    } finally {
      clearTimeout(timeout);
      inFlightRef.current = false;
      if (mountedRef.current) setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void check();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, PROBE_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      mountedRef.current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [check]);

  const statusText =
    probe === 'maintenance'
      ? t('maintenance.stillDown')
      : probe === 'degraded' || probe === 'unreachable'
        ? t('maintenance.unavailable')
        : null;

  return (
    <main className="safe-area-bottom flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="bg-muted flex h-14 w-14 items-center justify-center rounded-full">
        <Wrench className="text-muted-foreground h-7 w-7" aria-hidden />
      </div>
      <h1 className="font-headline text-2xl font-bold tracking-tight text-balance">
        {t('maintenance.title')}
      </h1>
      <p className="text-muted-foreground max-w-md text-sm leading-relaxed">
        {t('maintenance.body')}
      </p>
      <div aria-live="polite" className="min-h-5">
        {statusText ? (
          <p
            className="text-muted-foreground text-sm"
            data-testid="maintenance-status"
          >
            {statusText}
          </p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="outline"
        className="min-h-8 min-w-32"
        onClick={() => void check()}
        disabled={isChecking}
      >
        {isChecking ? t('maintenance.checking') : t('maintenance.checkStatus')}
      </Button>
    </main>
  );
}
