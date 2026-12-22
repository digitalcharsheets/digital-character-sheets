// src/components/parties/character-tables-popover.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';

import { Link2, Users } from 'lucide-react';

import { useTableResource } from '@/components/tables/data/use-table-resource';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslation } from '@/context/language-context';
import { pluginEditionLabel } from '@/games/plugin-api';
import { getPluginManifest } from '@/games/plugin-manifests';
import { useViewportFlags } from '@/hooks/use-viewport-flags';
import type { CharacterPartiesView } from '@/lib/parties/shared';
import { tablePath } from '@/lib/routes';

import { JoinByCodeDialog } from './join-by-code-dialog';

/**
 * ─── LANDMARK: CHARACTER TABLES ───────────────────────────────────────────
 * «Столы (N)» в шапке листа: где лист уже привязан, кем и в каком состоянии.
 * Список owner-only — мастер из стола его не получает (сервер отвечает по
 * uid сессии), поэтому попап не может показать чужие столы.
 *
 * Здесь нет действия «привязать»: привязка выполняется из стола (D4), а
 * лист — только навигация. Archived-столы показываются read-only.
 *
 * Попап сам решает про multi-table warning: один лист в нескольких столах
 * меняется одновременно (HP, инвентарь, заметки), и об этом нужно сказать до
 * открытия второго стола.
 */
export function CharacterTablesPopover({
  characterId,
}: {
  characterId: string;
}) {
  const { t, tUnsafe, tPlural, language } = useTranslation();
  const { isSmallScreen } = useViewportFlags();
  const [open, setOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const resource = useTableResource<CharacterPartiesView>(
    `/api/characters/${encodeURIComponent(characterId)}/parties`,
  );

  const parties = resource.data?.parties ?? [];
  const activeTables = parties.filter((party) => !party.archivedAt).length;
  const count = parties.length;

  return (
    // До 1024 кнопка скрыта: на планшете 768–1023 она отнимала место у имени
    // персонажа в шапке. На телефоне шапка показывает её отдельной иконкой со
    // счётчиком: имени там нет, а «Столы» — навигация листа. На десктопе —
    // иконка с числом, с 1300 — подпись.
    <span className={isSmallScreen ? 'inline-flex' : 'hidden lg:inline-flex'}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) resource.reload();
        }}
      >
        <PopoverTrigger asChild>
          {isSmallScreen ? (
            // Телефонная шапка: компактная иконка `icon-header` (32 px) со
            // счётчиком-бейджем. Подпись не помещается, а бейдж не растягивает
            // кнопку при двузначном числе.
            <Button
              variant="outline"
              size="icon-header"
              className="border-border relative"
              data-testid="tables-button"
              aria-label={t('parties.tablesButton', { count })}
            >
              <Users aria-hidden className="h-4 w-4" />
              <span
                aria-hidden
                data-testid="tables-count"
                className="bg-primary text-primary-foreground text-10px absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 leading-none font-bold"
              >
                {count}
              </span>
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="border-border"
              data-testid="tables-button"
              aria-label={t('parties.tablesButton', { count })}
            >
              <Users aria-hidden className="mr-1.5 h-4 w-4" />
              {/* Текст только на десктопе: на планшете (768–1299) подпись
                сжимала имя персонажа до нескольких пикселей в шапке листа. */}
              <span className="hidden xl:inline">
                {t('parties.tablesButton', { count })}
              </span>
              <span className="xl:hidden">{count}</span>
            </Button>
          )}
        </PopoverTrigger>
        {/* На 320 px попап не шире окна с зазором; `--ui-scale-inverse`
            компенсирует масштаб оболочки, как у диалогов. */}
        <PopoverContent
          align="start"
          collisionPadding={8}
          className="max-h-[var(--radix-popover-content-available-height)] w-80 overflow-y-auto overscroll-contain"
          style={{
            maxWidth: 'calc((100vw - 1rem) * var(--ui-scale-inverse, 1))',
          }}
        >
          <div className="space-y-3">
            <div>
              <p className="text-sm font-semibold">
                {t('parties.tablesTitle')}
              </p>
              <p className="text-muted-foreground text-xs">
                {t('parties.joinThenAttach')}
              </p>
            </div>

            {activeTables > 1 && (
              <Alert variant="warning" data-testid="multi-table-warning">
                <AlertDescription className="text-xs">
                  {tPlural('parties.multiTableWarning', activeTables, {
                    limit: resource.data?.limit ?? 10,
                  })}
                  <span className="mt-1 block">
                    {t('parties.multiTableLimit', {
                      limit: resource.data?.limit ?? 10,
                    })}
                  </span>
                </AlertDescription>
              </Alert>
            )}

            {resource.loading ? (
              <Skeleton className="h-16 w-full rounded-md" />
            ) : resource.failed ? (
              <div className="space-y-2">
                <p className="text-muted-foreground text-sm">
                  {t('tables.loadError')}
                </p>
                <Button size="sm" variant="outline" onClick={resource.reload}>
                  {t('common.retry')}
                </Button>
              </div>
            ) : parties.length === 0 ? (
              <div className="space-y-1" data-testid="character-tables-empty">
                <p className="text-sm">{t('parties.tablesEmpty')}</p>
                <p className="text-muted-foreground text-xs">
                  {t('parties.tablesEmptyHint')}
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {parties.map((party) => {
                  const manifest = getPluginManifest(party.systemId);
                  const edition = manifest
                    ? pluginEditionLabel(manifest, language, tUnsafe)
                    : undefined;
                  return (
                    <li key={party.id}>
                      <Link
                        href={tablePath(party.id)}
                        onClick={() => setOpen(false)}
                        data-testid="character-table-link"
                        className="hover:border-primary block rounded-md border p-2 transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-medium">
                            {party.name}
                          </span>
                          <Badge
                            variant={
                              party.role === 'gm' ? 'default' : 'secondary'
                            }
                          >
                            {party.role === 'gm'
                              ? t('parties.roleGm')
                              : t('parties.rolePlayer')}
                          </Badge>
                        </div>
                        {edition && (
                          <p className="text-muted-foreground mt-1 text-xs">
                            {edition}
                          </p>
                        )}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {party.archivedAt && (
                            <Badge variant="secondary">
                              {t('parties.archived')}
                            </Badge>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="border-t pt-3">
              <Button
                size="sm"
                variant="outline"
                className="w-full"
                onClick={() => setJoinOpen(true)}
                data-testid="sheet-join-by-code"
              >
                <Link2 aria-hidden className="mr-2 h-4 w-4" />
                {t('dashboard.joinTitle')}
              </Button>
              <p className="text-muted-foreground mt-1 text-xs">
                {t('parties.joinThenAttach')}
              </p>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      <JoinByCodeDialog open={joinOpen} onOpenChange={setJoinOpen} />
    </span>
  );
}
