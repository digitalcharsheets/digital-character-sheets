'use client';

import {
  formatPartySessionDate,
  formatSessionDate,
} from '@/components/parties/format';
import { RosterPanel } from '@/components/parties/roster-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { TabsContent } from '@/components/ui/tabs';
import { useTranslation } from '@/context/language-context';
import type {
  PartyGrantView,
  PartyMemberView,
  PartyView,
  TableTab,
} from '@/lib/parties/shared';

import type { TableJournalResponse } from './data/use-table-data';
import type { TableResource } from './data/use-table-resource';
import { WhatGmSeesCard } from './player-sections';
import type { RosterPanelProps } from './roster-section';

/**
 * ─── LANDMARK: TABLE OVERVIEW ────────────────────────────────────────────
 * Обзор стола: ростер в левой колонке и справа — что видит мастер, последняя
 * сессия и короткий список участников. Ростер тот же ресурс, что на вкладке
 * «Персонажи», поэтому переход между вкладками не делает второй GET.
 */
export function OverviewSection({
  party,
  members,
  grants,
  isGm,
  showJournal,
  journal,
  rosterProps,
  onChangeTab,
}: {
  party: PartyView;
  members: PartyMemberView[];
  grants: PartyGrantView[];
  isGm: boolean;
  showJournal: boolean;
  journal: TableResource<TableJournalResponse>;
  rosterProps: RosterPanelProps;
  onChangeTab: (tab: TableTab) => void;
}) {
  const { t, tPlural, language } = useTranslation();
  const sessionLabel = party.lastSessionAt
    ? formatPartySessionDate(party.lastSessionAt, language)
    : t('parties.noSessions');

  const sessions = [...(journal.data?.sessions ?? [])].sort((left, right) =>
    right.date.localeCompare(left.date),
  );
  const latest = sessions[0];

  return (
    <TabsContent value="overview">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>{t('parties.tabsCharacters')}</CardTitle>
              <CardDescription>
                {tPlural('parties.characterCount', party.grantCount)}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <RosterPanel {...rosterProps} />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {!isGm && (
            <WhatGmSeesCard grants={grants} roster={rosterProps.roster} />
          )}

          {showJournal && (
            <Card data-testid="latest-session-card">
              <CardHeader>
                <CardTitle className="text-base">
                  {t('parties.latestSession')}
                </CardTitle>
                {/* Без сессий пустое состояние говорит один раз в теле
                    карточки; строка «Last session: No sessions yet» только
                    дублировала бы его. */}
                {party.lastSessionAt ? (
                  <CardDescription>
                    {t('parties.lastSession')}: {sessionLabel}
                  </CardDescription>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-2">
                {journal.loading ? (
                  <Skeleton className="h-16 w-full rounded-md" />
                ) : latest ? (
                  <>
                    <p className="text-sm font-medium">{latest.title}</p>
                    <p className="text-muted-foreground text-xs">
                      {formatSessionDate(latest.date, language)}
                    </p>
                    {latest.recap && (
                      <p className="text-muted-foreground line-clamp-4 text-sm whitespace-pre-wrap">
                        {latest.recap}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    {t('parties.journalEmptyTitle')}
                  </p>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onChangeTab('journal')}
                >
                  {t('parties.tabsJournal')} →
                </Button>
              </CardContent>
            </Card>
          )}

          <Card data-testid="overview-members-card">
            <CardHeader>
              <CardTitle className="text-base">
                {t('parties.membersShort')}
              </CardTitle>
              <CardDescription>
                {tPlural('parties.memberCount', party.memberCount)}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <ul className="space-y-1">
                {members.slice(0, 6).map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <span className="font-medium">{member.displayName}</span>
                    <Badge
                      variant={member.role === 'gm' ? 'default' : 'secondary'}
                    >
                      {member.role === 'gm'
                        ? t('parties.roleGm')
                        : t('parties.rolePlayer')}
                    </Badge>
                    {member.self && (
                      <Badge variant="outline">{t('parties.you')}</Badge>
                    )}
                  </li>
                ))}
              </ul>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onChangeTab('members')}
              >
                {t('parties.tabsMembers')} →
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </TabsContent>
  );
}
