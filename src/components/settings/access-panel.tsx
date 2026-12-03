'use client';

import { useCallback, useEffect, useState } from 'react';

import { Clock, Lock, LockOpen } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { cn } from '@/lib/utils';

import { ReauthDialog } from './reauth-dialog';

type AccessState = 'loading' | 'locked' | 'unlocked' | 'expired';

interface ReauthStateResponse {
  success?: boolean;
  active?: boolean;
  expiresAt?: string | null;
}

/**
 * ─── LANDMARK: ACCESS PANEL (/settings) ─────────────────────────────────────
 * Закреплённая панель под вкладками: locked → «Подтвердить личность»,
 * unlocked → «до HH:MM» и «Заблокировать», expired → снова locked. Состояние
 * читается только с сервера (`GET /api/auth/re-auth`), cookie не читается JS;
 * на focus и visibilitychange панель перепроверяется, чтобы вкладка не врала
 * после окна в другой вкладке (D8).
 */
export function AccessPanel() {
  const { t, language } = useTranslation();
  const [state, setState] = useState<AccessState>('loading');
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [reauthOpen, setReauthOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/re-auth', {
        cache: 'no-store',
      });
      if (!response.ok) {
        setState('locked');
        return;
      }
      const data = (await response.json()) as ReauthStateResponse;
      if (data.active && data.expiresAt) {
        setState('unlocked');
        setExpiresAt(data.expiresAt);
      } else {
        setState('locked');
        setExpiresAt(null);
      }
    } catch {
      setState('locked');
      setError(t('settings.accessLoadError'));
    }
  }, [t]);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  useEffect(() => {
    if (state !== 'unlocked' || !expiresAt) return;
    const remaining = Math.max(0, Date.parse(expiresAt) - Date.now());
    const timer = setTimeout(() => setState('expired'), remaining);
    return () => clearTimeout(timer);
  }, [state, expiresAt]);

  if (state === 'loading') return null;

  const time = expiresAt
    ? new Intl.DateTimeFormat(language === 'ru' ? 'ru-RU' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(expiresAt))
    : '';

  const copy =
    state === 'unlocked'
      ? {
          title: t('settings.accessUnlockedTitle'),
          description: t('settings.accessUnlockedDesc', { time }),
          badge: t('settings.accessBadgeUntil', { time }),
          action: t('settings.accessUnlockedAction'),
          icon: LockOpen,
          tone: 'success' as const,
        }
      : state === 'expired'
        ? {
            title: t('settings.accessExpiredTitle'),
            description: t('settings.accessExpiredDesc'),
            badge: t('settings.accessBadgeExpired'),
            action: t('settings.accessExpiredAction'),
            icon: Clock,
            tone: 'warning' as const,
          }
        : {
            title: t('settings.accessLockedTitle'),
            description: t('settings.accessLockedDesc'),
            badge: t('settings.accessBadgeRequired'),
            action: t('settings.accessLockedAction'),
            icon: Lock,
            tone: 'warning' as const,
          };

  const Icon = copy.icon;
  const unlocked = state === 'unlocked';

  const action = async () => {
    setError('');
    if (!unlocked) {
      setReauthOpen(true);
      return;
    }
    try {
      const response = await fetch('/api/auth/re-auth', { method: 'DELETE' });
      if (!response.ok) throw new Error('lock failed');
      setState('locked');
      setExpiresAt(null);
    } catch {
      setError(t('settings.reauthFailed'));
    }
  };

  return (
    <>
      <section
        aria-live="polite"
        data-testid="access-panel"
        className={cn(
          'sticky top-0 z-20 mb-6 rounded-lg border p-3 shadow-sm',
          unlocked
            ? 'border-success/40 bg-success-soft text-success-soft-foreground'
            : 'border-warning/40 bg-warning-soft text-warning-soft-foreground',
        )}
      >
        <div className="flex flex-wrap items-start gap-3">
          <div
            className={cn(
              'grid h-9 w-9 shrink-0 place-items-center rounded-md',
              unlocked ? 'bg-success/15' : 'bg-warning/15',
            )}
          >
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-headline text-sm font-bold">{copy.title}</h2>
              <Badge variant={unlocked ? 'success' : 'warning'}>
                {copy.badge}
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-relaxed opacity-80">
              {copy.description}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant={unlocked ? 'outline' : 'default'}
            className="w-full sm:w-auto"
            onClick={action}
          >
            {copy.action}
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs font-medium">
            {error}
          </p>
        )}
      </section>

      <ReauthDialog
        open={reauthOpen}
        onOpenChange={setReauthOpen}
        onSuccess={(nextExpiresAt) => {
          setState('unlocked');
          setExpiresAt(nextExpiresAt);
          setError('');
        }}
      />
    </>
  );
}
