'use client';

import { GRANT_PERMISSION_ROWS } from '@/components/parties/grant-access-fields';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useTranslation } from '@/context/language-context';
import type { PartyGrantView } from '@/lib/parties/shared';

import type { TableRosterResponse } from './data/use-table-data';
import type { TableResource } from './data/use-table-resource';

/**
 * ─── LANDMARK: TABLE PLAYER SECTIONS ─────────────────────────────────────
 * Карточка «Что видит мастер» — единственный блок обзора, который есть только
 * у игрока. Имена листов берутся из ростера страницы: второй GET тех же
 * данных был бы копией, а без имени карточка показывала бы «без названия».
 */
export function WhatGmSeesCard({
  grants,
  roster,
}: {
  grants: PartyGrantView[];
  roster: TableResource<TableRosterResponse>;
}) {
  const { t } = useTranslation();
  const ownSheetNames = new Map(
    (roster.data?.characters ?? [])
      .filter((entry) => entry.characterName)
      .map((entry) => [entry.characterId, entry.characterName as string]),
  );
  const playerGrantCards = grants.map((grant) => ({
    grant,
    name: ownSheetNames.get(grant.characterId) ?? t('parties.untitled'),
    permissions:
      grant.mode === 'sheet'
        ? GRANT_PERMISSION_ROWS.filter((row) => grant.permissions[row.key]).map(
            (row) => t(row.label),
          )
        : [],
  }));

  return (
    <Card data-testid="what-gm-sees-card">
      <CardHeader>
        <CardTitle className="text-base">{t('parties.whatGmSees')}</CardTitle>
        <CardDescription>{t('parties.whatGmSeesHint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {playerGrantCards.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t('parties.whatGmSeesEmpty')}
          </p>
        ) : (
          playerGrantCards.map(({ grant, name, permissions }) => (
            <div
              key={grant.id}
              className="border-border rounded-md border p-2 text-sm"
              data-testid="what-gm-sees-grant"
            >
              <p className="font-medium">{name}</p>
              <p className="text-muted-foreground text-xs">
                {grant.mode === 'summary'
                  ? t('parties.accessModeSummary')
                  : t('parties.accessModeSheet')}
              </p>
              {permissions.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {permissions.map((label) => (
                    <Badge
                      key={label}
                      variant="outline"
                      className="text-[11px]"
                    >
                      {label}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
