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
import { useTranslation } from '@/context/language-context';
import { usePartyResource } from '@/hooks/use-party-resource';
import { useToast } from '@/hooks/use-toast';
import { buildMemberGrantsPayload } from '@/lib/parties/grant-selection';
import type { PartyGrantView } from '@/lib/parties/types';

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

interface CharacterSummary {
  id: string;
  name: string;
  systemId: string;
  updatedAt: string;
}

export function CharacterGrantsDialog({
  partyId,
  systemId,
  grants,
  grantsRev,
  open,
  onOpenChange,
  onSaved,
}: {
  partyId: string;
  systemId: string;
  /** Гранты спрашивающего (игрока); мастер сюда не попадает. */
  grants: PartyGrantView[];
  grantsRev: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const characters = usePartyResource<CharacterSummary[]>(
    '/api/characters?view=summary',
    open,
  );
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(grants.map((grant) => grant.characterId)),
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'conflict' | 'generic' | null>(null);
  const createHref = `/new?edition=${encodeURIComponent(systemId)}`;

  const sameEdition = (characters.data ?? []).filter(
    (character) => character.systemId === systemId,
  );

  const toggle = (characterId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(characterId)) next.delete(characterId);
      else next.add(characterId);
      return next;
    });
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    try {
      const payload = buildMemberGrantsPayload(selected, grants);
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

        {characters.loading ? (
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {t('common.loading')}
          </div>
        ) : characters.failed ? (
          <div className="space-y-2">
            <p className="text-muted-foreground text-sm">
              {t('parties.loadSectionFailed')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={characters.reload}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : sameEdition.length === 0 ? (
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
        ) : (
          <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
            {sameEdition.map((character) => (
              <li key={character.id}>
                <label
                  htmlFor={`grant-${character.id}`}
                  className="hover:bg-muted/50 flex cursor-pointer items-center gap-3 rounded-md border p-2"
                >
                  <Checkbox
                    id={`grant-${character.id}`}
                    checked={selected.has(character.id)}
                    onCheckedChange={() => toggle(character.id)}
                    data-testid={`grant-checkbox-${character.id}`}
                  />
                  <span className="text-sm font-medium">{character.name}</span>
                </label>
              </li>
            ))}
          </ul>
        )}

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
