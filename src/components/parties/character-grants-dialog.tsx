// src/components/parties/character-grants-dialog.tsx
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { Loader2 } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import { buildMemberGrantsPayload } from '@/lib/parties/grant-selection';
import type { PartyDefaultGrant, PartyGrantView } from '@/lib/parties/types';

import {
  CharacterPickerRemove,
  CharacterPickerRow,
  CharacterPickerShell,
} from './character-picker';
import {
  GrantAccessFields,
  type GrantAccessValue,
} from './grant-access-fields';
import { useOwnSheets } from './use-own-sheets';

/**
 * ─── LANDMARK: CHARACTER GRANTS DIALOG ────────────────────────────────────
 * Игрок привязывает свои листы к столу: `PUT /api/parties/{id}/grants`
 * принимает полный список грантов участника, а не отдельную операцию
 * «добавить». Поэтому диалог показывает все свои листы этой редакции и
 * сохраняет выбранный набор целиком.
 *
 * Существующие гранты отправляются вместе с `mode`/`permissions`, чтобы
 * сохранение набора не сбрасывало настройки доступа, которые мастер уже
 * задал. Новые — без полей: сервер применит `defaultGrant` стола.
 *
 * `grantsRev` идёт в `If-Match`; при `409 grants_conflict` диалог не
 * перезаписывает чужую правку: просит закрыть и открыть окно заново, чтобы
 * прочитать свежий `grantsRev`.
 */

export function CharacterGrantsDialog({
  partyId,
  systemId,
  grants,
  grantsRev,
  defaults,
  open,
  onOpenChange,
  onSaved,
}: {
  partyId: string;
  systemId: string;
  /** Гранты спрашивающего (игрока); мастер сюда не попадает. */
  grants: PartyGrantView[];
  grantsRev: number;
  /** Что получит новый лист, пока игрок не изменил доступ вручную. */
  defaults: PartyDefaultGrant;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t, tPlural } = useTranslation();
  const { toast } = useToast();
  const { characters, sameEdition } = useOwnSheets(systemId, open);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(grants.map((grant) => grant.characterId)),
  );
  const [settings, setSettings] = useState<Record<string, GrantAccessValue>>(
    () =>
      Object.fromEntries(
        grants.map((grant) => [
          grant.characterId,
          { mode: grant.mode, permissions: { ...grant.permissions } },
        ]),
      ),
  );
  const [busy, setBusy] = useState(false);
  const [activeTables, setActiveTables] = useState<Record<string, number>>({});
  const [failed, setFailed] = useState<'conflict' | 'generic' | null>(null);
  const createHref = `/new?edition=${encodeURIComponent(systemId)}`;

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
  };

  const setAccess = (characterId: string, next: GrantAccessValue) => {
    setSettings((current) => ({ ...current, [characterId]: next }));
  };

  // Сколько столов уже используют каждый лист: предупреждение о втором столе
  // показываем в момент привязки, а не после (см. README фичи).
  useEffect(() => {
    if (!open) return;
    const sheets = (characters.data ?? []).filter(
      (character) => character.systemId === systemId,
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
            (body.parties ?? []).filter((party) => !party.archivedAt).length,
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
  }, [open, characters.data, systemId]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const payload = buildMemberGrantsPayload(
        selected,
        grants.map((grant) => ({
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
      const response = await fetch(`/api/parties/${partyId}/grants`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'if-match': `"${grantsRev}"`,
        },
        body: JSON.stringify({ grants: payload }),
      });
      if (response.status === 409) {
        const body = (await response.json().catch(() => null)) as {
          reason?: string;
        } | null;
        if (body?.reason === 'grants_conflict') {
          setFailed('conflict');
          return;
        }
        setFailed('generic');
        return;
      }
      if (!response.ok) throw new Error(`grants_${response.status}`);
      toast({ title: t('parties.attachSaved') });
      onSaved();
      onOpenChange(false);
    } catch {
      setFailed('generic');
      toast({
        title: t('common.error'),
        description: t('parties.attachFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="grants-dialog">
        <DialogHeader>
          <DialogTitle>{t('parties.attachTitle')}</DialogTitle>
          <DialogDescription>{t('parties.addCharacterHint')}</DialogDescription>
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
            const current = settings[character.id] ?? defaults;
            const isExisting = grants.some(
              (grant) => grant.characterId === character.id,
            );
            return (
              <CharacterPickerRow
                key={character.id}
                id={`grant-${character.id}`}
                checkboxTestId={`grant-checkbox-${character.id}`}
                testId={`grant-row-${character.id}`}
                checked={checked}
                onToggle={() => toggle(character.id)}
                label={character.name}
                headerAction={
                  checked && isExisting ? (
                    <CharacterPickerRemove
                      onClick={() => toggle(character.id)}
                      testId={`grant-remove-${character.id}`}
                      label={t('parties.removeCharacter')}
                    />
                  ) : undefined
                }
              >
                {checked &&
                  (() => {
                    const uses = activeTables[character.id] ?? 0;
                    const becomes = isExisting ? uses : uses + 1;
                    if (becomes <= 1) return null;
                    return (
                      <Alert variant="warning" data-testid="multi-table-hint">
                        <AlertDescription className="text-xs">
                          {tPlural('parties.multiTableWarning', becomes, {
                            limit: 10,
                          })}
                        </AlertDescription>
                      </Alert>
                    );
                  })()}
                <GrantAccessFields
                  testIdPrefix="grant"
                  suffix={character.id}
                  value={{
                    mode: current.mode,
                    permissions: current.permissions,
                  }}
                  onChange={(next) => setAccess(character.id, next)}
                />
              </CharacterPickerRow>
            );
          })}
        </CharacterPickerShell>

        {failed === 'conflict' && (
          <p className="text-destructive-soft-foreground text-sm" role="alert">
            {t('parties.attachConflict')}
          </p>
        )}
        {failed === 'generic' && (
          <p className="text-destructive-soft-foreground text-sm" role="alert">
            {t('parties.attachFailed')}
          </p>
        )}

        <DialogFooter className="gap-2">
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
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
