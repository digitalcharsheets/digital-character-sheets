// src/components/parties/character-npc-dialog.tsx
'use client';

import { useState } from 'react';

import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { PartyDefaultGrant, PartyGrantView } from '@/lib/parties/types';

import { CharacterPickerRow, CharacterPickerShell } from './character-picker';
import { useOwnSheets } from './use-own-sheets';

/**
 * ─── LANDMARK: GM NPC DIALOG ──────────────────────────────────────────────
 * Мастер добавляет в стол свои листы как NPC. Это отдельная коллекция
 * `kind: 'npc'` (`PUT /api/parties/{id}/npcs`): гранты игроков не меняются.
 *
 * `visibleToPlayers` — главный переключатель: скрытый NPC остаётся в ростере
 * мастера и исчезает у игроков, поэтому спецперсонажа можно вводить в игру
 * на сессию и снова прятать. Настройки доступа существующего NPC сохраняются.
 */

export function CharacterNpcDialog({
  partyId,
  systemId,
  npcs,
  excludeCharacterIds = [],
  grantsRev,
  defaults,
  open,
  onOpenChange,
  onSaved,
}: {
  partyId: string;
  systemId: string;
  npcs: PartyGrantView[];
  /** Свои листы, уже выданные как PC: NPC из того же листа не делаем. */
  excludeCharacterIds?: string[];
  grantsRev: number;
  defaults: PartyDefaultGrant;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { characters, sameEdition } = useOwnSheets(
    systemId,
    open,
    excludeCharacterIds,
  );
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(npcs.map((grant) => grant.characterId)),
  );
  const [visible, setVisible] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      npcs.map((grant) => [grant.characterId, grant.visibleToPlayers]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const toggle = (characterId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(characterId)) next.delete(characterId);
      else next.add(characterId);
      return next;
    });
    setVisible((current) =>
      characterId in current ? current : { ...current, [characterId]: true },
    );
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const payload = [...selected].map((characterId) => {
        const existing = npcs.find(
          (grant) => grant.characterId === characterId,
        );
        return {
          characterId,
          visibleToPlayers: visible[characterId] ?? true,
          mode: existing?.mode ?? defaults.mode,
          permissions: existing?.permissions ?? defaults.permissions,
        };
      });
      const response = await fetch(`/api/parties/${partyId}/npcs`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'if-match': `"${grantsRev}"`,
        },
        body: JSON.stringify({ npcs: payload }),
      });
      if (!response.ok) throw new Error(`npcs_${response.status}`);
      toast({ title: t('parties.npcSaved') });
      onSaved();
      onOpenChange(false);
    } catch {
      setFailed(true);
      toast({
        title: t('common.error'),
        description: t('parties.npcFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="npc-dialog">
        <DialogHeader>
          <DialogTitle>{t('parties.npcDialogTitle')}</DialogTitle>
          <DialogDescription>{t('parties.npcDialogHint')}</DialogDescription>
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
            <p className="text-muted-foreground text-sm">
              {t('parties.attachEmpty')}
            </p>
          }
        >
          {sameEdition.map((character) => {
            const checked = selected.has(character.id);
            return (
              <CharacterPickerRow
                key={character.id}
                id={`npc-${character.id}`}
                checkboxTestId={`npc-checkbox-${character.id}`}
                testId={`npc-row-${character.id}`}
                checked={checked}
                onToggle={() => toggle(character.id)}
                label={character.name}
              >
                <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2">
                  <span className="text-muted-foreground text-xs">
                    {t('parties.npcVisible')}
                  </span>
                  <Switch
                    checked={visible[character.id] ?? true}
                    onCheckedChange={(next) =>
                      setVisible((current) => ({
                        ...current,
                        [character.id]: next,
                      }))
                    }
                    data-testid={`npc-visible-${character.id}`}
                  />
                </div>
              </CharacterPickerRow>
            );
          })}
        </CharacterPickerShell>

        {failed && (
          <p className="text-destructive-soft-foreground text-sm" role="alert">
            {t('parties.npcFailed')}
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
            data-testid="npc-save"
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
