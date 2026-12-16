'use client';

import { useEffect, useState } from 'react';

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
import { useTranslation } from '@/context/language-context';

import { layoutErrorNotice, type LayoutNotice } from './layout-client';
import { LayoutErrorAlert } from './layout-dialog-parts';

/**
 * ─── LANDMARK: NAME DIALOG ────────────────────────────────────────────────
 * Одно поле имени для глав: создание и переименование отличаются только
 * заголовком и подписью кнопки. Ошибку сервера (имя занято лимитом, список
 * устарел) показываем внутри диалога, чтобы введённое имя не потерялось.
 */
export function NameDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  placeholder,
  initialValue = '',
  submitLabel,
  maxLength,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label: string;
  placeholder?: string;
  initialValue?: string;
  submitLabel: string;
  maxLength: number;
  onSubmit: (name: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<LayoutNotice | null>(null);

  useEffect(() => {
    if (!open) return;
    setValue(initialValue);
    setSubmitting(false);
    setError(null);
  }, [initialValue, open]);

  const submit = async () => {
    const name = value.trim();
    if (!name || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(name);
      onOpenChange(false);
    } catch (caught) {
      setError(layoutErrorNotice(caught));
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : null}
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="layout-name-input">{label}</Label>
          <Input
            id="layout-name-input"
            value={value}
            maxLength={maxLength}
            placeholder={placeholder}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit();
            }}
            autoFocus
          />
        </div>
        <LayoutErrorAlert notice={error} />
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!value.trim() || submitting}
            onClick={() => void submit()}
          >
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
