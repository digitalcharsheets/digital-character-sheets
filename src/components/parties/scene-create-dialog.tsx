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
import { SCENE_LIMITS } from '@/lib/parties/scene-limits';

/**
 * ─── LANDMARK: SCENE CREATE DIALOG ────────────────────────────────────────
 * Создание сцены в стиле дашборда: имя и папка сразу в одном окне. Папка —
 * свободный текст с подсказкой существующих: отдельной сущности «папка» в
 * данных нет, папка живёт строкой в сцене, и новая заводится первым же
 * сохранением. Пустая папка означает «без папки».
 */
export function SceneCreateDialog({
  open,
  onOpenChange,
  folders,
  initialFolder,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Существующие папки стола — подсказки для поля, не закрытый список. */
  folders: readonly string[];
  /** Папка, из которой нажали плитку создания. */
  initialFolder?: string;
  /** `true` — сцена создана; диалог закрывается сам. */
  onCreate: (name: string, folder?: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [folder, setFolder] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Плитка в папке подставляет её название: мастер чаще создаёт сцену там,
  // где нажал, а поле остаётся свободным для другой папки.
  useEffect(() => {
    if (!open) return;
    setName('');
    setFolder(initialFolder ?? '');
    setSubmitting(false);
  }, [initialFolder, open]);

  const reset = () => {
    setName('');
    setFolder('');
    setSubmitting(false);
  };

  const submit = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || submitting) return;
    setSubmitting(true);
    const created = await onCreate(
      trimmedName,
      folder.trim() === '' ? undefined : folder.trim(),
    );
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
          <DialogDescription>{t('scenes.newDescription')}</DialogDescription>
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
          <div className="space-y-1.5">
            <Label htmlFor="new-scene-folder">{t('scenes.folder')}</Label>
            <Input
              id="new-scene-folder"
              value={folder}
              maxLength={40}
              list="scene-folder-options"
              placeholder={t('scenes.folderPlaceholder')}
              onChange={(event) => setFolder(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit();
              }}
            />
            <datalist id="scene-folder-options">
              {folders.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
            <p className="text-muted-foreground text-xs">
              {t('scenes.folderHint')}
            </p>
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
