// src/components/parties/character-grants-dialog.tsx
'use client';

import { useState } from 'react';
import Link from 'next/link';

import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import { buildMemberGrantsPayload } from '@/lib/parties/grant-selection';
import type {
  PartyDefaultGrant,
  PartyGrantMode,
  PartyGrantView,
} from '@/lib/parties/types';
import type {
  SharePermissionKey,
  SharePermissions,
} from '@/lib/share-permissions';

import { CharacterPickerRow, CharacterPickerShell } from './character-picker';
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

const PERMISSIONS: { key: SharePermissionKey; label: TranslationKey }[] = [
  { key: 'notes', label: 'share.permissionNotes' },
  { key: 'sheetNotes', label: 'share.permissionSheetNotes' },
  { key: 'backstory', label: 'share.permissionBackstory' },
  { key: 'quests', label: 'share.permissionQuests' },
];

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
  const { t } = useTranslation();
  const { toast } = useToast();
  const { characters, sameEdition } = useOwnSheets(systemId, open);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(grants.map((grant) => grant.characterId)),
  );
  const [settings, setSettings] = useState<
    Record<string, { mode: PartyGrantMode; permissions: SharePermissions }>
  >(() =>
    Object.fromEntries(
      grants.map((grant) => [
        grant.characterId,
        { mode: grant.mode, permissions: { ...grant.permissions } },
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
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

  const setMode = (characterId: string, mode: PartyGrantMode) => {
    setSettings((current) => ({
      ...current,
      [characterId]: {
        mode,
        permissions: current[characterId]?.permissions ?? {
          ...defaults.permissions,
        },
      },
    }));
  };

  const togglePermission = (characterId: string, key: SharePermissionKey) => {
    setSettings((current) => {
      const value = current[characterId] ?? {
        mode: defaults.mode,
        permissions: { ...defaults.permissions },
      };
      return {
        ...current,
        [characterId]: {
          ...value,
          permissions: {
            ...value.permissions,
            [key]: !value.permissions[key],
          },
        },
      };
    });
  };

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
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="text-destructive-soft-foreground"
                      onClick={() => toggle(character.id)}
                      data-testid={`grant-remove-${character.id}`}
                    >
                      {t('parties.removeCharacter')}
                    </Button>
                  ) : undefined
                }
              >
                <div className="mt-2 space-y-2 border-t pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Label
                      htmlFor={`grant-mode-${character.id}`}
                      className="text-muted-foreground text-xs"
                    >
                      {t('parties.accessMode')}
                    </Label>
                    <Select
                      value={current.mode}
                      onValueChange={(value) =>
                        setMode(character.id, value as PartyGrantMode)
                      }
                    >
                      <SelectTrigger
                        id={`grant-mode-${character.id}`}
                        className="h-8 w-40 text-xs"
                        data-testid={`grant-mode-${character.id}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sheet">
                          {t('parties.accessModeSheet')}
                        </SelectItem>
                        <SelectItem value="summary">
                          {t('parties.accessModeSummary')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {PERMISSIONS.map((permission) => (
                      <label
                        key={permission.key}
                        className="flex cursor-pointer items-center gap-2 text-xs"
                      >
                        <Checkbox
                          checked={Boolean(current.permissions[permission.key])}
                          onCheckedChange={() =>
                            togglePermission(character.id, permission.key)
                          }
                          data-testid={`grant-${permission.key}-${character.id}`}
                        />
                        {t(permission.label)}
                      </label>
                    ))}
                  </div>
                </div>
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
