// src/components/parties/edit-table-dialog.tsx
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { PartyView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: EDIT TABLE DIALOG ──────────────────────────────────────────
 * Имя и описание стола — единственные поля, которые мастер может менять
 * после создания (`PATCH /api/parties/{id}`). Редакция не редактируется:
 * смена системы — это новый стол, поэтому поля выбора игры здесь нет.
 *
 * Архивный стол сюда не попадает: кнопка «Изменить» скрыта, а сервер
 * ответил бы `403 party_archived`.
 */

const MAX_NAME = 80;
const MAX_DESCRIPTION = 500;

export function EditTableDialog({
  party,
  open,
  onOpenChange,
  onSaved,
}: {
  party: PartyView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (party: PartyView) => void;
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [name, setName] = useState(party.name);
  const [description, setDescription] = useState(party.description);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const trimmedName = name.trim();
  const canSave =
    trimmedName.length > 0 &&
    trimmedName.length <= MAX_NAME &&
    description.length <= MAX_DESCRIPTION;

  const submit = async () => {
    if (!canSave || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(`/api/parties/${party.id}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'if-match': `"${party.rev}"`,
        },
        body: JSON.stringify({ name: trimmedName, description }),
      });
      if (response.status === 409) {
        setFailed(true);
        toast({
          title: t('common.error'),
          description: t('parties.tableSaveConflict'),
          variant: 'destructive',
        });
        return;
      }
      if (!response.ok) throw new Error(`table_${response.status}`);
      const body = (await response.json()) as { party: PartyView };
      onSaved(body.party);
      toast({ title: t('parties.tableSaved') });
      onOpenChange(false);
    } catch {
      setFailed(true);
      toast({
        title: t('common.error'),
        description: t('parties.tableSaveFailed'),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="edit-table-dialog">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('parties.editTableTitle')}</DialogTitle>
            <DialogDescription>{t('parties.editTableHint')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="table-name">{t('parties.tableName')}</Label>
            <Input
              id="table-name"
              value={name}
              maxLength={MAX_NAME}
              onChange={(event) => setName(event.target.value)}
              required
              data-testid="edit-table-name"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="table-description">
              {t('parties.tableDescription')}
            </Label>
            <Textarea
              id="table-description"
              value={description}
              maxLength={MAX_DESCRIPTION}
              onChange={(event) => setDescription(event.target.value)}
              rows={4}
              data-testid="edit-table-description"
            />
            <p className="text-muted-foreground text-xs">
              {description.length}/{MAX_DESCRIPTION}
            </p>
          </div>

          {failed && (
            <p
              className="text-destructive-soft-foreground text-sm"
              role="alert"
            >
              {t('parties.tableSaveFailed')}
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
              type="submit"
              disabled={busy || !canSave}
              data-testid="edit-table-save"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
