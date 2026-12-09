// src/components/parties/doc-form-dialog.tsx
'use client';

import { useState, type FormEvent } from 'react';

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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';

export interface DocFormValues {
  title: string;
  body: string;
}

/**
 * ─── LANDMARK: DOC FORM ────────────────────────────────────────────────────
 * Общая форма заметки/раздатки. Родитель монтирует её только пока открыта,
 * поэтому начальные значения берутся из `useState`-инициализатора: сброс
 * состояния эффектом дал бы лишний рендер и мигание полей.
 *
 * Сабмит возвращает `true`, если запись удалась; тогда диалог закрывает сам
 * родитель (он владеет списком и перезагружает его).
 */
export function DocFormDialog({
  open,
  onOpenChange,
  heading,
  description,
  submitLabel,
  errorMessage,
  initial,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  heading: string;
  description: string;
  submitLabel: string;
  errorMessage: string;
  initial?: DocFormValues;
  onSubmit: (values: DocFormValues) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setFailed(false);
    const saved = await onSubmit({ title: title.trim(), body });
    setBusy(false);
    if (saved) {
      onOpenChange(false);
    } else {
      setFailed(true);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="doc-title">{t('parties.docTitle')}</Label>
            <Input
              id="doc-title"
              data-testid="doc-title-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={120}
              placeholder={t('parties.docTitlePlaceholder')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="doc-body">{t('parties.docBody')}</Label>
            <Textarea
              id="doc-body"
              data-testid="doc-body-input"
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={6}
              placeholder={t('parties.docBodyPlaceholder')}
            />
          </div>

          {failed && (
            <Alert variant="destructive">
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={!title.trim() || busy}
              data-testid="doc-submit"
            >
              {busy && (
                <Loader2 aria-hidden className="mr-2 h-4 w-4 animate-spin" />
              )}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
