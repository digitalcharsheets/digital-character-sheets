// src/components/parties/character-access-dialog.tsx
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { ChevronDown, Loader2 } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import {
  GRANT_PRESETS,
  matchGrantPreset,
  type GrantPresetId,
} from '@/lib/parties/grant-presets';
import { buildMemberGrantsPayload } from '@/lib/parties/grant-selection';
import type {
  PartyDefaultGrant,
  PartyGrantView,
  PartyMemberView,
  PartyView,
} from '@/lib/parties/types';
import { cn } from '@/lib/utils';

import {
  CharacterPickerRemove,
  CharacterPickerRow,
  CharacterPickerShell,
} from './character-picker';
import {
  GRANT_PERMISSION_ROWS,
  GrantAccessFields,
  type GrantAccessValue,
} from './grant-access-fields';
import { useOwnSheets } from './use-own-sheets';

/**
 * ─── LANDMARK: CHARACTER ACCESS DIALOG ────────────────────────────────────
 * Один диалог доступа для обеих ролей: игрок привязывает свои листы
 * (`PUT /api/parties/{id}/grants`), мастер — свои NPC
 * (`PUT /api/parties/{id}/npcs`). Оба эндпоинта принимают полный список и
 * `If-Match: grantsRev`, поэтому и диалог один: разъехавшиеся копии уже давали
 * разные пустые состояния и разное обращение с `409 grants_conflict`.
 *
 * Строки компактные (чекбокс, имя, статусы). Редактор доступа свёрнут и
 * раскрывается в одну строку итога: режим и число разрешённых разделов. Так
 * список листов не превращается в простыню из селектов, а пресеты
 * (`grant-presets.ts`) задают режим и разделы одним кликом.
 *
 * Существующие гранты отправляются вместе с `mode`/`permissions`, чтобы
 * сохранение набора не сбрасывало доступ, который уже задан. Новые — без этих
 * полей: сервер применит `defaultGrant` стола. Скрытый NPC остаётся в списке
 * мастера, а его доступ настраивается заранее — при показе игрокам он уже
 * готов.
 */

const PRESET_LABELS: Record<GrantPresetId, TranslationKey> = {
  full: 'parties.presetFull',
  noPersonal: 'parties.presetNoPersonal',
  visitingCard: 'parties.presetVisiting',
};

const PRESET_ORDER: readonly GrantPresetId[] = [
  'full',
  'noPersonal',
  'visitingCard',
];

export interface CharacterAccessDialogProps {
  /**
   * Игрок управляет своими PC, мастер — своими NPC: набор и API разные.
   * Имя `audience`, а не `role`: `role` в JSX читается как ARIA-атрибут.
   */
  audience: 'player' | 'gm';
  /** Карточка стола: id, редакция и `grantsRev` для `If-Match`. */
  party: Pick<PartyView, 'id' | 'systemId' | 'grantsRev'>;
  /**
   * Гранты из карточки стола. Игроку сервер отдаёт только его собственные,
   * мастеру — все: «свои» строки диалог выбирает по роли и участнику.
   */
  grants: PartyGrantView[];
  /** Что получит новый лист, пока доступ не изменён вручную. */
  defaults: PartyDefaultGrant;
  /** Состав: по флагу `self` находится участник, чьи гранты здесь свои. */
  members: PartyMemberView[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function CharacterAccessDialog({
  audience,
  party,
  grants,
  defaults,
  members,
  open,
  onOpenChange,
  onSaved,
}: CharacterAccessDialogProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const isGm = audience === 'gm';
  const testIdPrefix = isGm ? 'npc' : 'grant';
  const selfMemberId = members.find((member) => member.self)?.id ?? null;
  // Свои гранты: у мастера NPC-коллекция принадлежит ему же, а его PC-листы
  // уже заняты другим грантом — из одного листа не делаем и PC, и NPC.
  const ownGrants = grants.filter((grant) =>
    isGm
      ? grant.kind === 'npc' && grant.memberId === selfMemberId
      : grant.kind === 'pc',
  );
  const excludeCharacterIds = isGm
    ? grants
        .filter(
          (grant) => grant.kind === 'pc' && grant.memberId === selfMemberId,
        )
        .map((grant) => grant.characterId)
    : [];
  const { characters, sameEdition } = useOwnSheets(
    party.systemId,
    open,
    excludeCharacterIds,
  );
  const existingIds = new Set(ownGrants.map((grant) => grant.characterId));
  const activeCharacterId =
    ownGrants.find((grant) => grant.active)?.characterId ?? null;

  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(ownGrants.map((grant) => grant.characterId)),
  );
  const [settings, setSettings] = useState<Record<string, GrantAccessValue>>(
    () =>
      Object.fromEntries(
        ownGrants.map((grant) => [
          grant.characterId,
          { mode: grant.mode, permissions: { ...grant.permissions } },
        ]),
      ),
  );
  const [npcVisible, setNpcVisible] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      ownGrants.map((grant) => [grant.characterId, grant.visibleToPlayers]),
    ),
  );
  // Раскрытая строка — одна: второй редактор на экране снова растягивает
  // диалог и путает, чей режим сейчас меняют.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeTables, setActiveTables] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'conflict' | 'generic' | null>(null);
  const createHref = `/new?edition=${encodeURIComponent(party.systemId)}`;

  const toggle = (characterId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(characterId)) next.delete(characterId);
      else next.add(characterId);
      return next;
    });
    setSettings((current) =>
      current[characterId]
        ? current
        : {
            ...current,
            [characterId]: {
              mode: defaults.mode,
              permissions: { ...defaults.permissions },
            },
          },
    );
    setNpcVisible((current) =>
      characterId in current ? current : { ...current, [characterId]: true },
    );
  };

  const setAccess = (characterId: string, next: GrantAccessValue) => {
    setSettings((current) => ({ ...current, [characterId]: next }));
  };

  const setVisible = (characterId: string, visible: boolean) => {
    setNpcVisible((current) => ({ ...current, [characterId]: visible }));
  };

  // Сколько столов уже используют каждый лист: предупреждение о втором столе
  // нужно в момент привязки, а не после. NPC не бывает активным, поэтому
  // запрос делается только для игрока.
  useEffect(() => {
    if (!open || isGm) return;
    const sheets = (characters.data ?? []).filter(
      (character) => character.systemId === party.systemId,
    );
    if (sheets.length === 0) return;
    let active = true;
    void Promise.all(
      sheets.map(async (sheet) => {
        try {
          const response = await fetch(
            `/api/characters/${encodeURIComponent(sheet.id)}/parties`,
            { cache: 'no-store' },
          );
          if (!response.ok) return [sheet.id, 0] as const;
          const body = (await response.json()) as {
            parties?: Array<{ archivedAt: string | null }>;
          };
          return [
            sheet.id,
            (body.parties ?? []).filter((item) => !item.archivedAt).length,
          ] as const;
        } catch {
          return [sheet.id, 0] as const;
        }
      }),
    ).then((pairs) => {
      if (active) setActiveTables(Object.fromEntries(pairs));
    });
    return () => {
      active = false;
    };
  }, [open, isGm, characters.data, party.systemId]);

  const currentFor = (characterId: string): GrantAccessValue =>
    settings[characterId] ?? defaults;

  /** Итог строки: режим и число разделов, без развёрнутого редактора. */
  const summaryFor = (characterId: string): string => {
    const current = currentFor(characterId);
    if (current.mode === 'summary') return t('parties.summaryOnly');
    const allowed = GRANT_PERMISSION_ROWS.filter(
      (row) => current.permissions[row.key],
    ).length;
    return `${t('parties.accessModeSheet')} · ${t('parties.accessSectionsCount', { count: allowed })}`;
  };

  // Один общий Alert на все листы: предупреждение повторялось под каждой
  // отмеченной строкой и занимало весь диалог.
  const multiTableCount = isGm
    ? 0
    : sameEdition.filter((character) => {
        if (!selected.has(character.id)) return false;
        const uses = activeTables[character.id] ?? 0;
        const becomes = existingIds.has(character.id) ? uses : uses + 1;
        return becomes > 1;
      }).length;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const payload = isGm
        ? [...selected].map((characterId) => {
            const current = currentFor(characterId);
            return {
              characterId,
              visibleToPlayers: npcVisible[characterId] ?? true,
              mode: current.mode,
              permissions: current.permissions,
            };
          })
        : buildMemberGrantsPayload(
            selected,
            ownGrants.map((grant) => ({
              characterId: grant.characterId,
              mode: settings[grant.characterId]?.mode ?? grant.mode,
              permissions:
                settings[grant.characterId]?.permissions ?? grant.permissions,
            })),
          ).map((grant) => ({
            ...grant,
            ...(settings[grant.characterId]
              ? {
                  mode: settings[grant.characterId].mode,
                  permissions: settings[grant.characterId].permissions,
                }
              : {}),
          }));
      const response = await fetch(
        `/api/parties/${party.id}/${isGm ? 'npcs' : 'grants'}`,
        {
          method: 'PUT',
          headers: {
            'content-type': 'application/json',
            'if-match': `"${party.grantsRev}"`,
          },
          body: JSON.stringify(isGm ? { npcs: payload } : { grants: payload }),
        },
      );
      if (response.status === 409) {
        const body = (await response.json().catch(() => null)) as {
          reason?: string;
        } | null;
        setFailed(body?.reason === 'grants_conflict' ? 'conflict' : 'generic');
        return;
      }
      if (!response.ok) throw new Error(`access_${response.status}`);
      toast({ title: isGm ? t('parties.npcSaved') : t('parties.attachSaved') });
      onSaved();
      onOpenChange(false);
    } catch {
      setFailed('generic');
      toast({
        title: t('common.error'),
        description: isGm ? t('parties.npcFailed') : t('parties.attachFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        data-testid={isGm ? 'npc-dialog' : 'grants-dialog'}
      >
        <DialogHeader>
          <DialogTitle>
            {isGm ? t('parties.npcDialogTitle') : t('parties.attachTitle')}
          </DialogTitle>
          <DialogDescription>
            {isGm ? t('parties.npcDialogHint') : t('parties.addCharacterHint')}
          </DialogDescription>
        </DialogHeader>

        <CharacterPickerShell
          loading={characters.loading}
          failed={characters.failed}
          onRetry={characters.reload}
          loadingText={t('common.loading')}
          failedText={t('parties.loadSectionFailed')}
          retryText={t('common.retry')}
          isEmpty={sameEdition.length === 0}
          empty={
            <div className="space-y-2">
              <p className="text-muted-foreground text-sm">
                {t('parties.attachEmpty')}
              </p>
              <Button type="button" size="sm" variant="outline" asChild>
                <Link href={createHref} target="_blank" rel="noreferrer">
                  {t('parties.attachCreate')}
                </Link>
              </Button>
            </div>
          }
        >
          {sameEdition.map((character) => {
            const checked = selected.has(character.id);
            const current = currentFor(character.id);
            const shown = npcVisible[character.id] ?? true;
            const expanded = expandedId === character.id;
            const preset = matchGrantPreset(current);
            return (
              <CharacterPickerRow
                key={character.id}
                id={`${testIdPrefix}-${character.id}`}
                checkboxTestId={`${testIdPrefix}-checkbox-${character.id}`}
                testId={`${testIdPrefix}-row-${character.id}`}
                checked={checked}
                onToggle={() => toggle(character.id)}
                label={character.name}
                badges={
                  <>
                    {existingIds.has(character.id) && (
                      <Badge
                        variant="secondary"
                        data-testid={`${testIdPrefix}-in-table-${character.id}`}
                      >
                        {t('parties.grantInTable')}
                      </Badge>
                    )}
                    {character.id === activeCharacterId && (
                      <Badge variant="outline">
                        {t('parties.myCharacter')}
                      </Badge>
                    )}
                    {checked && current.mode === 'summary' && (
                      <Badge variant="warning">
                        {t('parties.summaryOnly')}
                      </Badge>
                    )}
                    {isGm && checked && !shown && (
                      <Badge
                        variant="outline"
                        data-testid={`npc-hidden-badge-${character.id}`}
                      >
                        {t('parties.npcHiddenBadge')}
                      </Badge>
                    )}
                  </>
                }
                headerAction={
                  checked ? (
                    <CharacterPickerRemove
                      onClick={() => toggle(character.id)}
                      testId={`${testIdPrefix}-remove-${character.id}`}
                      label={t('parties.removeCharacter')}
                    />
                  ) : undefined
                }
              >
                {isGm && (
                  <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2">
                    {/* Подпись связана с тумблером: на телефоне попасть по
                        строке проще, чем по самому переключателю. */}
                    <Label
                      htmlFor={`npc-visible-${character.id}`}
                      className="text-muted-foreground cursor-pointer text-xs font-normal"
                    >
                      {t('parties.npcVisible')}
                    </Label>
                    <Switch
                      id={`npc-visible-${character.id}`}
                      checked={shown}
                      onCheckedChange={(next) => setVisible(character.id, next)}
                      data-testid={`npc-visible-${character.id}`}
                    />
                  </div>
                )}
                <Collapsible
                  open={expanded}
                  onOpenChange={() =>
                    setExpandedId(expanded ? null : character.id)
                  }
                >
                  <CollapsibleTrigger asChild>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="mt-2 w-full justify-between px-2 font-normal"
                      data-testid={`${testIdPrefix}-access-${character.id}`}
                    >
                      <span className="text-muted-foreground truncate text-xs">
                        {summaryFor(character.id)}
                      </span>
                      <ChevronDown
                        aria-hidden
                        className={cn(
                          'h-4 w-4 transition-transform',
                          expanded && 'rotate-180',
                        )}
                      />
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-2 pt-1">
                    {isGm && !shown && (
                      <p
                        className="text-muted-foreground text-xs"
                        data-testid={`npc-hidden-access-hint-${character.id}`}
                      >
                        {t('parties.npcHiddenAccessHint')}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-1">
                      {PRESET_ORDER.map((id) => (
                        <Button
                          key={id}
                          type="button"
                          size="dense"
                          variant={preset === id ? 'secondary' : 'ghost'}
                          onClick={() =>
                            setAccess(character.id, {
                              mode: GRANT_PRESETS[id].mode,
                              permissions: {
                                ...GRANT_PRESETS[id].permissions,
                              },
                            })
                          }
                          data-testid={`${testIdPrefix}-preset-${id}-${character.id}`}
                        >
                          {t(PRESET_LABELS[id])}
                        </Button>
                      ))}
                      {preset === null && (
                        <Badge
                          variant="outline"
                          data-testid={`${testIdPrefix}-preset-manual-${character.id}`}
                        >
                          {t('parties.presetManual')}
                        </Badge>
                      )}
                    </div>
                    <GrantAccessFields
                      testIdPrefix={testIdPrefix}
                      suffix={character.id}
                      value={current}
                      onChange={(next) => setAccess(character.id, next)}
                      compact
                    />
                  </CollapsibleContent>
                </Collapsible>
              </CharacterPickerRow>
            );
          })}
        </CharacterPickerShell>

        {expandedId !== null && (
          <p
            className="text-muted-foreground text-xs"
            data-testid="access-hint"
          >
            {t('parties.accessModeHint')}
          </p>
        )}

        {multiTableCount > 0 && (
          <Alert variant="warning" data-testid="multi-table-hint">
            <AlertDescription className="text-xs">
              {t('parties.multiTableWarningBulk', { count: multiTableCount })}
            </AlertDescription>
          </Alert>
        )}

        {failed === 'conflict' && (
          <p className="text-destructive-soft-foreground text-sm" role="alert">
            {t('parties.attachConflict')}
          </p>
        )}
        {failed === 'generic' && (
          <p className="text-destructive-soft-foreground text-sm" role="alert">
            {isGm ? t('parties.npcFailed') : t('parties.attachFailed')}
          </p>
        )}

        <DialogFooter className="gap-2 sm:items-center sm:justify-between">
          <span className="text-muted-foreground order-last text-center text-xs sm:order-first sm:text-left">
            {t('parties.grantSelectedCount', { count: selected.size })}
          </span>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={busy || characters.loading || characters.failed}
              data-testid="grants-save"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {t('common.save')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
