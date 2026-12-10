// src/components/parties/roster-panel.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';

import { FileText, UserPlus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import { usePartyResource } from '@/hooks/use-party-resource';
import type {
  PartyMemberView,
  PartyRosterView,
  RosterEntryView,
} from '@/lib/parties/types';
import { characterPath, tableCharacterPath } from '@/lib/routes';

/**
 * ─── LANDMARK: PARTY ROSTER ────────────────────────────────────────────────
 * Визитки состава: имя персонажа, кто его ведёт, редакция и доступ. Карточка
 * не тянет лист — данные приходят из `GET /characters` без содержимого.
 *
 * Своя активная PC-карточка ведёт на редактирование (`/character/...`),
 * остальные — на read-only лист стола. `mode: summary` листа не открывает:
 * API ответил бы `403 summary_only`, и кнопка только обещала бы больше, чем
 * есть прав.
 */
export function RosterPanel({
  partyId,
  members,
  canAttach = false,
  onAddCharacter,
}: {
  partyId: string;
  members: PartyMemberView[];
  /** Игрок в активном столе: можно привязать свой лист. */
  canAttach?: boolean;
  onAddCharacter?: () => void;
}) {
  const { t, tUnsafe, language } = useTranslation();
  const [query, setQuery] = useState('');
  const roster = usePartyResource<PartyRosterView & { success: boolean }>(
    `/api/parties/${partyId}/characters`,
    true,
    30_000,
  );
  // Роль берём из ответа ростера: при `playersSeeRoster=false` список
  // участников в карточке стола шире, чем в визитках. `self` — из карточки
  // стола, потому что ростер его не считает.
  const selfIds = new Set(
    members.filter((member) => member.self).map((member) => member.id),
  );

  if (roster.loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((index) => (
          <Skeleton key={index} className="h-36 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  if (roster.failed || !roster.data) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-lg border p-4">
        <p className="text-sm">{t('parties.loadSectionFailed')}</p>
        <Button size="sm" variant="outline" onClick={roster.reload}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }

  const memberById = new Map(
    roster.data.members.map((member) => [
      member.id,
      { role: member.role, self: selfIds.has(member.id) },
    ]),
  );
  const entries = roster.data.characters;
  if (entries.length === 0) {
    return (
      <div
        className="flex flex-col items-start gap-3 rounded-lg border p-4"
        data-testid="roster-empty"
      >
        <div className="space-y-1">
          <p className="font-medium">{t('parties.rosterEmptyTitle')}</p>
          <p className="text-muted-foreground text-sm">
            {t('parties.rosterEmptyDesc')}
          </p>
        </div>
        {canAttach && onAddCharacter && (
          <Button
            size="sm"
            onClick={onAddCharacter}
            data-testid="roster-add-character"
          >
            <UserPlus aria-hidden className="mr-2 h-4 w-4" />
            {t('parties.addCharacter')}
          </Button>
        )}
      </div>
    );
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? entries.filter((entry) =>
        `${entry.characterName ?? ''} ${entry.memberName}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : entries;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('parties.searchPlaceholder')}
          aria-label={t('parties.searchPlaceholder')}
          data-testid="roster-search"
          className="sm:max-w-xs"
        />
        {canAttach && onAddCharacter && (
          <Button
            size="sm"
            variant="outline"
            onClick={onAddCharacter}
            data-testid="roster-add-character"
          >
            <UserPlus aria-hidden className="mr-2 h-4 w-4" />
            {t('parties.addCharacter')}
          </Button>
        )}
      </div>
      {filtered.length === 0 ? (
        <p
          className="text-muted-foreground text-sm"
          data-testid="roster-no-matches"
        >
          {t('parties.noMatches')}
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2" data-testid="roster-grid">
          {filtered.map((entry) => (
            <RosterCard
              key={`${entry.memberId}:${entry.characterId}`}
              entry={entry}
              member={
                memberById.get(entry.memberId) ??
                (entry.kind === 'npc' ? { role: 'gm', self: false } : undefined)
              }
              partyId={partyId}
              labels={{
                openSheet: t('parties.openSheet'),
                myCharacter: t('parties.myCharacter'),
                unavailable: t('parties.characterUnavailable'),
                summaryOnly: t('parties.summaryOnly'),
                active: t('parties.activeCharacter'),
                npc: t('parties.npcBadge'),
                roleGm: t('parties.roleGm'),
                rolePlayer: t('parties.rolePlayer'),
              }}
              edition={
                getPluginManifest(entry.systemId)
                  ? pluginEditionLabel(
                      getPluginManifest(entry.systemId)!,
                      language,
                      tUnsafe,
                    )
                  : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface RosterLabels {
  openSheet: string;
  myCharacter: string;
  unavailable: string;
  summaryOnly: string;
  active: string;
  npc: string;
  roleGm: string;
  rolePlayer: string;
}

function RosterCard({
  entry,
  member,
  partyId,
  edition,
  labels,
}: {
  entry: RosterEntryView;
  /** Роль и «это я»; полной записи участника карточке не нужно. */
  member?: { role: 'gm' | 'player'; self: boolean };
  partyId: string;
  edition?: string;
  labels: RosterLabels;
}) {
  const { tUnsafe } = useTranslation();
  const isSelf = member?.self === true;
  const ownerLink = isSelf && entry.kind === 'pc' && entry.active;
  const canOpen = entry.available && entry.mode === 'sheet';
  const href = ownerLink
    ? characterPath(entry.characterId)
    : tableCharacterPath(partyId, entry.memberId, entry.characterId);

  return (
    <Card data-testid="roster-card">
      <CardContent className="flex h-full flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={
              entry.kind === 'npc' || member?.role === 'gm'
                ? 'default'
                : 'secondary'
            }
          >
            {entry.kind === 'npc' || member?.role === 'gm'
              ? labels.roleGm
              : labels.rolePlayer}
          </Badge>
          {entry.kind === 'npc' && <Badge variant="info">{labels.npc}</Badge>}
          {entry.active && <Badge variant="success">{labels.active}</Badge>}
          {entry.mode === 'summary' && (
            <Badge variant="warning">{labels.summaryOnly}</Badge>
          )}
        </div>

        <p className="text-base font-semibold break-words">
          {entry.characterName ?? labels.unavailable}
        </p>
        {/* NPC всегда ведёт мастер: подпись владельца у карточки NPC только
            путала бы — в реальных данных грант принадлежит GM. */}
        {entry.kind === 'pc' && (
          <p className="text-muted-foreground text-sm">
            {entry.memberName}
            {member?.self ? ` (${labels.myCharacter})` : ''}
          </p>
        )}
        {edition && <p className="text-muted-foreground text-xs">{edition}</p>}

        {entry.summary && (
          <div className="space-y-1.5">
            {entry.summary.subtitleKey && (
              <p className="text-muted-foreground text-xs">
                {tUnsafe(
                  entry.summary.subtitleKey,
                  entry.summary.subtitleValues,
                )}
              </p>
            )}
            <div className="grid grid-cols-3 gap-1.5">
              {entry.summary.vitals.slice(0, 3).map((vital) => (
                <div
                  key={vital.id}
                  className="border-border rounded-md border px-1.5 py-1"
                >
                  <p className="text-muted-foreground text-[10px] font-semibold tracking-wide uppercase">
                    {tUnsafe(vital.labelKey)}
                  </p>
                  <p className="text-sm font-semibold">{vital.value}</p>
                </div>
              ))}
            </div>
            {entry.summary.conditions &&
              entry.summary.conditions.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {entry.summary.conditions.slice(0, 5).map((condition) => (
                    <Badge
                      key={condition.id}
                      variant={condition.tone ?? 'secondary'}
                    >
                      {tUnsafe(condition.labelKey)}
                      {condition.value ? ` ${condition.value}` : ''}
                    </Badge>
                  ))}
                </div>
              )}
          </div>
        )}

        <div className="mt-auto pt-2">
          {canOpen ? (
            <Button
              size="sm"
              variant={ownerLink ? 'default' : 'outline'}
              asChild
            >
              <Link href={href} data-testid="roster-open">
                <FileText aria-hidden className="mr-2 h-4 w-4" />
                {ownerLink ? labels.myCharacter : labels.openSheet}
              </Link>
            </Button>
          ) : (
            <p className="text-muted-foreground text-xs">
              {labels.unavailable}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
