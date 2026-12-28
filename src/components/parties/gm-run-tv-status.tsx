'use client';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/context/language-context';
import { usePartyPolling } from '@/hooks/use-party-polling';
import {
  PARTY_TOPICS,
  partyEventsPath,
  type DisplayLinkState,
} from '@/lib/parties/shared';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: GM RUN TV STATUS ───────────────────────────────────────────
 * Бейдж-тумблер эфира текущей сцены в шапке ведения: «В эфире» (зелёный) или
 * «Не в эфире» (серый). Клик работает в обе стороны — включает текущую сцену
 * на ТВ или снимает её, оставляя ТВ с заглушкой; отдельной кнопки «Показать
 * в эфире» в ведении нет. Ссылка ТВ опрашивается только ради подсказки в
 * `title`: если она не активна, мастер видит причину, не меняя сам тумблер.
 * На телефоне (readOnly) бейдж остаётся статусом без клика.
 */
interface RunDisplayStatus {
  active: boolean;
  state?: DisplayLinkState;
}

export function GmRunTvStatus({
  partyId,
  active,
  sceneName = null,
  onToggleActive,
}: {
  partyId: string;
  /** Текущая сцена сейчас в эфире (активная сцена стола). */
  active: boolean;
  sceneName?: string | null;
  /** Клик по бейдж-тумблеру: включить сцену в эфир или снять её. */
  onToggleActive?: () => void;
}) {
  const { t } = useTranslation();
  const poll = usePartyPolling<{ display?: RunDisplayStatus }>(
    `/api/parties/${partyId}/display`,
    {
      intervalMs: 10_000,
      live: {
        streamUrl: partyEventsPath(partyId),
        topics: [PARTY_TOPICS.display],
      },
    },
  );
  const status = poll.data?.display;
  const linkLoaded = status !== undefined;
  const linkLive = Boolean(status?.active);
  const state = status?.state;
  const linkHint = !linkLoaded
    ? null
    : linkLive
      ? t('scenes.screenActive')
      : state === 'expired'
        ? t('scenes.screenExpired')
        : state === 'archived'
          ? t('scenes.screenArchived')
          : state === 'blocked'
            ? t('scenes.screenBlocked')
            : t('scenes.screenIdleHint');
  const actionLabel =
    active && sceneName
      ? t('scenes.hideFromAirNamed', { name: sceneName })
      : !active && sceneName
        ? t('scenes.showOnAirNamed', { name: sceneName })
        : active
          ? t('scenes.hideFromAir')
          : t('scenes.showOnAir');
  const title =
    linkLoaded && !linkLive && linkHint
      ? `${actionLabel} · ${linkHint}`
      : actionLabel;
  const dataState = active ? 'live' : 'off-air';
  const dataLink = linkLoaded
    ? linkLive
      ? 'live'
      : (state ?? 'off')
    : 'checking';
  const className = cn(
    'gap-1.5 rounded-full px-2.5 text-xs font-medium',
    active
      ? 'border-success/25 bg-success-soft text-success-soft-foreground hover:bg-success-soft/80'
      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
  );
  const content = (
    <>
      <span
        aria-hidden
        className={cn(
          'h-2 w-2 shrink-0 rounded-full',
          active ? 'bg-success' : 'bg-muted-foreground/50',
        )}
      />
      <span className="truncate">
        {active ? t('scenes.onAir') : t('scenes.notOnAir')}
      </span>
    </>
  );

  if (!onToggleActive) {
    return (
      <span
        data-testid="gm-run-tv-status"
        data-state={dataState}
        data-link={dataLink}
        data-active={active ? 'true' : 'false'}
        title={title}
        className={cn('inline-flex max-w-full items-center border', className)}
      >
        {content}
      </span>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      data-testid="gm-run-tv-status"
      data-state={dataState}
      data-link={dataLink}
      data-action={active ? 'hide' : 'show'}
      aria-pressed={active}
      aria-label={actionLabel}
      title={title}
      onClick={onToggleActive}
      className={cn('inline-flex max-w-full items-center', className)}
    >
      {content}
    </Button>
  );
}
