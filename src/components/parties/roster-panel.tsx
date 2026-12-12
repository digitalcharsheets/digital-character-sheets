// src/components/parties/roster-panel.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';

import { FileText, Settings2, UserPlus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { usePartyResource } from '@/hooks/use-party-resource';
import type {
  PartyGrantView,
  PartyMemberView,
  PartyRosterView,
  RosterEntryView,
} from '@/lib/parties/types';
import { characterPath, tableCharacterPath } from '@/lib/routes';

import { SummarySubtitle } from './summary-subtitle';

/**
 * ─── LANDMARK: PARTY ROSTER ────────────────────────────────────────────────
 * Визитки состава: имя персонажа, кто его ведёт и доступ. Карточка не тянет
 * лист — данные приходят из `GET /characters` без содержимого. Редакция и
 * игра уже стоят в шапке стола, поэтому в карточке не повторяются.
 *
 * Своя PC-карточка всегда ведёт на собственный лист (`/character/...`), даже
 * если грант в столе read-only: владельцу незачем открывать свою копию через
 * стол. «Мой персонаж» — бейдж карточки, а не подпись кнопки; остальные ведут
 * на read-only лист стола. `mode: summary` листа не открывает: API ответил бы
 * `403 summary_only`, поэтому карточка честно говорит «только сводка» и
 * предлагает только доступ.
 */
export function RosterPanel({
  partyId,
  members,
  canAttach = false,
  onAddCharacter,
  hasOwnGrants = false,
  canManageNpcs = false,
  onManageNpcs,
  npcGrants = [],
  onToggleNpcVisibility,
}: {
  partyId: string;
  members: PartyMemberView[];
  /** Игрок в активном столе: можно привязать свой лист. */
  canAttach?: boolean;
  onAddCharacter?: () => void;
  /** У игрока уже есть листы в столе: кнопка говорит о доступе, не о «добавить». */
  hasOwnGrants?: boolean;
  /** Мастер в активном столе: можно управлять NPC-листами. */
  canManageNpcs?: boolean;
  onManageNpcs?: () => void;
  npcGrants?: PartyGrantView[];
  onToggleNpcVisibility?: (characterId: string, visible: boolean) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [memberFilter, setMemberFilter] = useState<string>('all');
  const roster = usePartyResource<PartyRosterView & { success: boolean }>(
    `/api/parties/${partyId}/characters`,
    true,
    4_000,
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
        {canManageNpcs && onManageNpcs && (
          <Button
            size="sm"
            variant="outline"
            onClick={onManageNpcs}
            data-testid="roster-add-npc"
          >
            <UserPlus aria-hidden className="mr-2 h-4 w-4" />
            {t('parties.addNpc')}
          </Button>
        )}
      </div>
    );
  }

  const normalizedQuery = query.trim().toLowerCase();
  // Фильтр по игроку: у мастера в столе несколько игроков, и «покажи только
  // Аню» — частый запрос; поиск по имени остаётся вторым слоем.
  const filterMembers = [
    ...new Map(entries.map((entry) => [entry.memberId, entry.memberName])),
  ];
  const byMember =
    memberFilter === 'all'
      ? entries
      : entries.filter((entry) => entry.memberId === memberFilter);
  const filtered = normalizedQuery
    ? byMember.filter((entry) =>
        `${entry.characterName ?? ''} ${entry.memberName}`
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : byMember;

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
        {filterMembers.length > 1 && (
          <div
            className="flex flex-wrap items-center gap-1"
            data-testid="roster-player-filter"
          >
            <Button
              type="button"
              size="sm"
              variant={memberFilter === 'all' ? 'secondary' : 'ghost'}
              onClick={() => setMemberFilter('all')}
            >
              {t('common.filterAll')}
            </Button>
            {filterMembers.map(([memberId, memberName]) => (
              <Button
                key={memberId}
                type="button"
                size="sm"
                variant={memberFilter === memberId ? 'secondary' : 'ghost'}
                onClick={() => setMemberFilter(memberId)}
              >
                {memberName}
              </Button>
            ))}
          </div>
        )}
        {canAttach && onAddCharacter && (
          <Button
            size="sm"
            variant="outline"
            onClick={onAddCharacter}
            data-testid="roster-add-character"
          >
            <UserPlus aria-hidden className="mr-2 h-4 w-4" />
            {hasOwnGrants
              ? t('parties.characterAccess')
              : t('parties.addCharacter')}
          </Button>
        )}
        {canManageNpcs && onManageNpcs && (
          <Button
            size="sm"
            variant="outline"
            onClick={onManageNpcs}
            data-testid="roster-add-npc"
          >
            <UserPlus aria-hidden className="mr-2 h-4 w-4" />
            {t('parties.addNpc')}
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
                summaryOnlyHint: t('parties.summaryOnlyHint'),
                active: t('parties.activeCharacter'),
                npc: t('parties.npcBadge'),
                roleGm: t('parties.roleGm'),
                rolePlayer: t('parties.rolePlayer'),
              }}
              onManageAccess={
                canAttach && onAddCharacter ? onAddCharacter : undefined
              }
              npcVisible={
                npcGrants.find(
                  (grant) => grant.characterId === entry.characterId,
                )?.visibleToPlayers
              }
              onToggleNpcVisibility={onToggleNpcVisibility}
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
  summaryOnlyHint: string;
  active: string;
  npc: string;
  roleGm: string;
  rolePlayer: string;
}

function RosterCard({
  entry,
  member,
  partyId,
  labels,
  onManageAccess,
  npcVisible,
  onToggleNpcVisibility,
}: {
  entry: RosterEntryView;
  /** Роль и «это я»; полной записи участника карточке не нужно. */
  member?: { role: 'gm' | 'player'; self: boolean };
  partyId: string;
  labels: RosterLabels;
  onManageAccess?: () => void;
  npcVisible?: boolean;
  onToggleNpcVisibility?: (characterId: string, visible: boolean) => void;
}) {
  const { tUnsafe } = useTranslation();
  const isSelf = member?.self === true;
  const isOwnCharacter = isSelf && entry.kind === 'pc';
  const canOpen = entry.available && entry.mode === 'sheet';
  const href = isOwnCharacter
    ? characterPath(entry.characterId)
    : tableCharacterPath(partyId, entry.memberId, entry.characterId);

  return (
    <Card
      data-testid="roster-card"
      // Своя карточка выделена рамкой: «Мой персонаж» — признак карточки, а не
      // текст кнопки, иначе действие читалось как «открыть что-то другое».
      className={isOwnCharacter ? 'border-primary/60' : undefined}
    >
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
          {isOwnCharacter && (
            <Badge variant="outline" data-testid="roster-own">
              {labels.myCharacter}
            </Badge>
          )}
          {entry.active && <Badge variant="success">{labels.active}</Badge>}
          {entry.mode === 'summary' && (
            <Badge variant="warning">{labels.summaryOnly}</Badge>
          )}
          {entry.kind === 'npc' &&
            onToggleNpcVisibility &&
            npcVisible !== undefined && (
              <label className="text-muted-foreground ml-auto flex items-center gap-2 text-xs">
                <Switch
                  checked={npcVisible}
                  onCheckedChange={(next) =>
                    onToggleNpcVisibility(entry.characterId, next)
                  }
                  data-testid="roster-npc-visible"
                />
                {tUnsafe('parties.npcVisible')}
              </label>
            )}
        </div>

        <p className="text-base font-semibold break-words">
          {entry.characterName ?? labels.unavailable}
        </p>
        {/* NPC всегда ведёт мастер: подпись владельца у карточки NPC только
            путала бы — в реальных данных грант принадлежит GM. */}
        {entry.kind === 'pc' && (
          <p className="text-muted-foreground text-sm">{entry.memberName}</p>
        )}

        {entry.summary && (
          <div className="space-y-1.5">
            <SummarySubtitle
              facts={entry.summary.subtitleParts}
              subtitleKey={entry.summary.subtitleKey}
              subtitleValues={entry.summary.subtitleValues}
              className="text-muted-foreground text-xs"
            />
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
                      title={condition.title}
                    >
                      {tUnsafe(condition.labelKey)}
                      {condition.value ? ` ${condition.value}` : ''}
                    </Badge>
                  ))}
                </div>
              )}
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          {canOpen ? (
            <Button
              size="sm"
              variant={isOwnCharacter ? 'default' : 'outline'}
              asChild
            >
              <Link href={href} data-testid="roster-open">
                <FileText aria-hidden className="mr-2 h-4 w-4" />
                {labels.openSheet}
              </Link>
            </Button>
          ) : entry.available && entry.mode === 'summary' ? (
            <p
              className="text-muted-foreground text-xs"
              data-testid="roster-summary-only"
              title={labels.summaryOnlyHint}
            >
              {labels.summaryOnly}
            </p>
          ) : (
            <p className="text-muted-foreground text-xs">
              {labels.unavailable}
            </p>
          )}
          {isOwnCharacter && onManageAccess && (
            <Button
              size="sm"
              variant="outline"
              onClick={onManageAccess}
              data-testid="roster-manage-access"
            >
              <Settings2 aria-hidden className="mr-2 h-4 w-4" />
              {tUnsafe('parties.characterAccess')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
