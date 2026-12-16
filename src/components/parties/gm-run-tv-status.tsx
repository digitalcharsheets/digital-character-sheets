'use client';

import { useTranslation } from '@/context/language-context';
import { usePartyPolling } from '@/hooks/use-party-polling';
import type { DisplayLinkState } from '@/lib/parties/shared';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: GM RUN TV STATUS ───────────────────────────────────────────
 * Короткий статус экрана в шапке ведения: активна ли ссылка ТВ. Полный блок
 * `DisplayLinkBox` с выпуском/отзывом ссылки живёт в редакторе; в бою мастеру
 * нужно лишь знать, видит ли игроки сцену. Опрос тот же (`/display`), поэтому
 * статус не расходится с редактором.
 */
interface RunDisplayStatus {
  active: boolean;
  state?: DisplayLinkState;
}

export function GmRunTvStatus({ partyId }: { partyId: string }) {
  const { t } = useTranslation();
  const poll = usePartyPolling<{ display?: RunDisplayStatus }>(
    `/api/parties/${partyId}/display`,
    { intervalMs: 10_000 },
  );
  const status = poll.data?.display;
  const live = Boolean(status?.active);
  const state = status?.state;
  const loading = status === undefined;
  const label = loading
    ? t('scenes.runTvChecking')
    : live
      ? t('scenes.runTvLive')
      : t('scenes.runTvOff');
  const hint = live
    ? t('scenes.screenActive')
    : state === 'expired'
      ? t('scenes.screenExpired')
      : state === 'archived'
        ? t('scenes.screenArchived')
        : state === 'blocked'
          ? t('scenes.screenBlocked')
          : t('scenes.screenIdleHint');

  return (
    <span
      data-testid="gm-run-tv-status"
      data-state={loading ? 'checking' : live ? 'live' : (state ?? 'off')}
      title={hint}
      className="border-border bg-card inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
    >
      <span
        aria-hidden
        className={cn(
          'h-2 w-2 shrink-0 rounded-full',
          live ? 'bg-success' : 'bg-muted-foreground/50',
        )}
      />
      <span className="truncate">{label}</span>
    </span>
  );
}
