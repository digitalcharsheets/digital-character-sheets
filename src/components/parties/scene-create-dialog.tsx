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
import { SCENE_LIMITS } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE CREATE DIALOG ────────────────────────────────────────
 * Создание сцены в стиле дашборда: имя в одном окне. Родитель выбирается не
 * здесь, а там, откуда диалог открыт: в библиотеке это выбранная глава, в
 * обзоре локации — сама локация. От контекста зависят только подсказка и
 * наследование сетки/фона, которые выполняет контроллер.
 */
export function SceneCreateDialog({
  open,
  onOpenChange,
  onCreate,
  chapterName,
  locationName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `true` — сцена создана; диалог закрывается сам. */
  onCreate: (name: string) => Promise<boolean>;
  /** Глава, в которой появится одиночная сцена (если не в локации). */
  chapterName?: string;
  /** Локация, в которую войдёт новая сцена; сетка и фон наследуются. */
  locationName?: string;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName('');
    setSubmitting(false);
  }, [open]);

  const reset = () => {
    setName('');
    setSubmitting(false);
  };

  const submit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || submitting) return;
    setSubmitting(true);
    const created = await onCreate(trimmedName);
    if (created) {
      reset();
      onOpenChange(false);
    } else {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('scenes.newTitle')}</DialogTitle>
          <DialogDescription>
            {locationName
              ? t('scenes.newInLocationDesc', { location: locationName })
              : chapterName
                ? t('scenes.newInChapterDesc', { chapter: chapterName })
                : t('scenes.newDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="new-scene-name">{t('scenes.sceneName')}</Label>
            <Input
              id="new-scene-name"
              value={name}
              maxLength={SCENE_LIMITS.nameChars}
              placeholder={t('scenes.namePlaceholder')}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit();
              }}
              autoFocus
            />
          </div>
        </div>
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
            disabled={!name.trim() || submitting}
            onClick={() => void submit()}
          >
            {submitting ? t('scenes.creating') : t('scenes.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
