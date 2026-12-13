'use client';

import { SCENE_PALETTE } from '@/components/parties/scene-palette';
import { SummarySubtitle } from '@/components/parties/summary-subtitle';
import { Badge } from '@/components/ui/badge';
import { useTranslation } from '@/context/language-context';
import { avatarColor } from '@/lib/avatar';
import {
  hpFromVitals,
  hpRatio,
  hpTone,
  isHealthVital,
  tokenInitials,
} from '@/lib/display-view';
import type {
  DisplayInitiativeView,
  DisplayPartyCardView,
  DisplayTokenView,
  DisplayVitalView,
} from '@/lib/parties/types';
import { cn } from '@/lib/utils';

/**
 * Панели экрана игроков: партия, «на сцене», инициатива. Только чтение —
 * никаких кнопок, которые меняют данные. Виталии приходят витриной плагина,
 * поэтому подписи переводятся по ключу (`tUnsafe`), а HP рисуется одной
 * полосой в карточке и в инициативе.
 */

const HP_COLORS = {
  high: SCENE_PALETTE.hpHigh,
  mid: SCENE_PALETTE.hpMid,
  low: SCENE_PALETTE.hpLow,
} as const;

function HpBar({ vitals }: { vitals?: readonly DisplayVitalView[] }) {
  const hp = hpFromVitals(vitals);
  if (!hp) return null;
  return (
    <div className="mt-1.5">
      <div
        className="h-2 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: SCENE_PALETTE.hpTrack }}
        role="presentation"
      >
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.round(hpRatio(hp) * 100)}%`,
            backgroundColor: HP_COLORS[hpTone(hp)],
          }}
        />
      </div>
      <p
        className={cn(
          'mt-0.5 text-right text-xs tabular-nums',
          hp.current < 0
            ? 'text-destructive-soft-foreground'
            : 'text-muted-foreground',
        )}
      >
        {hp.current}/{hp.max}
      </p>
    </div>
  );
}

function Conditions({
  conditions,
}: {
  conditions?: readonly {
    id: string;
    labelKey: string;
    value?: string;
    tone?: 'success' | 'warning' | 'destructive' | 'info' | 'secondary';
    title?: string;
  }[];
}) {
  const { tUnsafe } = useTranslation();
  if (!conditions || conditions.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {conditions.slice(0, 5).map((condition) => (
        <Badge
          key={condition.id}
          variant={condition.tone ?? 'secondary'}
          title={condition.title}
        >
          {tUnsafe(condition.labelKey)}
          {condition.value ? ` ${condition.value}` : ''}
        </Badge>
      ))}
    </div>
  );
}

function OtherVitals({ vitals }: { vitals?: readonly DisplayVitalView[] }) {
  const { tUnsafe } = useTranslation();
  if (!vitals) return null;
  const rest = vitals.filter((vital) => !isHealthVital(vital));
  if (rest.length === 0) return null;
  return (
    <p className="text-muted-foreground mt-1 text-xs">
      {rest
        .map((vital) => `${tUnsafe(vital.labelKey)} ${vital.value}`)
        .join(' · ')}
    </p>
  );
}

export function DisplayPartyPanel({
  cards,
  turnMemberId,
}: {
  cards: DisplayPartyCardView[];
  turnMemberId: string | null;
}) {
  const { t } = useTranslation();

  return (
    <aside
      data-testid="display-party"
      className="border-border bg-card flex flex-col overflow-hidden rounded-lg border lg:h-full lg:min-h-0"
    >
      <div className="border-border flex items-baseline justify-between gap-2 border-b px-4 py-2.5">
        <h2 className="text-muted-foreground text-xs font-semibold tracking-widest uppercase">
          {t('display.party')}
        </h2>
        <span className="text-muted-foreground text-sm tabular-nums">
          {cards.length}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {cards.map((card) => {
          const active = card.memberId === turnMemberId;
          return (
            <article
              key={`${card.memberId}:${card.characterId}`}
              data-testid="display-party-card"
              data-active={active ? 'true' : undefined}
              className={cn(
                'border-border bg-background rounded-lg border px-3 py-2.5',
                active && 'border-primary ring-primary/40 ring-1',
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="text-primary-foreground flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                  style={{
                    backgroundColor: card.color ?? avatarColor(card.memberId),
                  }}
                >
                  {tokenInitials(card.characterName)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base leading-tight font-semibold">
                    {card.characterName}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">
                    {card.memberName}
                  </p>
                  <SummarySubtitle
                    facts={card.subtitleParts}
                    subtitleKey={card.subtitleKey}
                    subtitleValues={card.subtitleValues}
                    className="text-muted-foreground truncate text-xs"
                  />
                  <HpBar vitals={card.vitals} />
                  <OtherVitals vitals={card.vitals} />
                  <Conditions conditions={card.conditions} />
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </aside>
  );
}

function tokenKindLabel(
  token: DisplayTokenView,
  translate: (key: 'display.kindNpc' | 'display.kindEnemy') => string,
): string {
  return token.kind === 'enemy'
    ? translate('display.kindEnemy')
    : translate('display.kindNpc');
}

export function DisplayStagePanel({
  tokens,
  turnTokenId,
}: {
  tokens: DisplayTokenView[];
  turnTokenId: string | null;
}) {
  const { t } = useTranslation();
  const onStage = tokens.filter((token) => token.kind !== 'pc');

  return (
    <aside
      data-testid="display-stage"
      className="border-border bg-card flex flex-col overflow-hidden rounded-lg border lg:h-full lg:min-h-0"
    >
      <div className="border-border flex items-baseline justify-between gap-2 border-b px-4 py-2.5">
        <h2 className="text-muted-foreground text-xs font-semibold tracking-widest uppercase">
          {t('display.onStage')}
        </h2>
        <span className="text-muted-foreground text-sm tabular-nums">
          {onStage.length}
        </span>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {onStage.map((token) => {
          const active = token.id === turnTokenId;
          return (
            <article
              key={token.id}
              data-testid="display-stage-card"
              data-active={active ? 'true' : undefined}
              className={cn(
                'border-border bg-background rounded-lg border px-3 py-2.5',
                active && 'border-primary ring-primary/40 ring-1',
              )}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-muted-foreground text-[10px] font-semibold tracking-widest uppercase">
                  {tokenKindLabel(token, t)}
                </span>
                <p className="truncate text-base font-semibold">
                  {token.label}
                </p>
              </div>
              {token.characterName && token.characterName !== token.label ? (
                <p className="text-muted-foreground truncate text-xs">
                  {token.characterName}
                </p>
              ) : null}
              {token.vitals ? <HpBar vitals={token.vitals} /> : null}
              <Conditions conditions={token.conditions} />
            </article>
          );
        })}
      </div>
    </aside>
  );
}

export function DisplayInitiativeStrip({
  initiative,
  tokens,
}: {
  initiative: DisplayInitiativeView | null;
  tokens: DisplayTokenView[];
}) {
  const { t } = useTranslation();
  const labels = new Map(tokens.map((token) => [token.id, token.label]));

  return (
    <div
      data-testid="display-initiative"
      className="flex min-w-0 flex-1 items-center gap-3"
    >
      <span className="text-muted-foreground shrink-0 text-xs font-semibold tracking-widest uppercase">
        {t('display.initiative')}
      </span>
      {initiative ? (
        <>
          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
            {t('display.round', { round: initiative.round })}
          </span>
          <ol className="flex min-w-0 flex-wrap items-center gap-2">
            {initiative.entries.map((entry) => (
              <li
                key={entry.tokenId}
                data-active={
                  entry.tokenId === initiative.turnTokenId ? 'true' : undefined
                }
                className={cn(
                  'border-border bg-card text-foreground flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-sm',
                  entry.tokenId === initiative.turnTokenId &&
                    'border-primary bg-primary-soft text-primary-soft-foreground',
                )}
              >
                <b className="tabular-nums">{entry.value}</b>
                <span className="max-w-40 truncate">
                  {labels.get(entry.tokenId) ?? entry.tokenId}
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <span className="text-muted-foreground text-sm">
          {t('display.noInitiative')}
        </span>
      )}
    </div>
  );
}
