'use client';

import { Pencil } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NarrativeMarkdown } from '@/components/ui/narrative-markdown';
import { useTranslation } from '@/context/language-context';
import type { PartyNoteView } from '@/lib/parties/shared';

/**
 * ─── LANDMARK: DOC VIEW DIALOG ────────────────────────────────────────────
 * Окно просмотра заметки/раздатки: тело рендерится тем же Markdown, что у
 * игроков (`NarrativeMarkdown`), без сырого HTML. Редактирование остаётся в
 * существующем `DocFormDialog`: кнопка «Редактировать» закрывает просмотр и
 * открывает форму; у игрока (canEdit=false) её нет.
 */
export function DocViewDialog({
  doc,
  canEdit,
  onEdit,
  onClose,
}: {
  doc: PartyNoteView | null;
  canEdit: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={doc !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl" data-testid="doc-view-dialog">
        <DialogHeader>
          <DialogTitle data-testid="doc-view-title">{doc?.title}</DialogTitle>
          <DialogDescription>
            {doc?.kind === 'handout'
              ? t('parties.handoutKind')
              : t('parties.noteKind')}
          </DialogDescription>
        </DialogHeader>
        <div
          className="max-h-[60vh] overflow-y-auto pr-1"
          data-testid="doc-view-body"
        >
          <NarrativeMarkdown value={doc?.body ?? ''} />
        </div>
        <DialogFooter className="gap-2">
          {canEdit ? (
            <Button
              type="button"
              variant="outline"
              onClick={onEdit}
              data-testid="doc-view-edit"
            >
              <Pencil aria-hidden className="h-4 w-4" />
              {t('common.edit')}
            </Button>
          ) : null}
          <Button type="button" onClick={onClose} data-testid="doc-view-close">
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
