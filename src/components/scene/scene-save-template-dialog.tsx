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
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { TranslationKey } from '@/lib/i18n';
import {
  addUserTemplate,
  browserUserTemplateStorage,
  SCENE_LIMITS,
  SCENE_USER_TEMPLATE_DESCRIPTION_MAX,
  SCENE_USER_TEMPLATES_LIMIT,
  SceneTemplateError,
  userTemplateFromScene,
  type SceneRecord,
} from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE SAVE TEMPLATE DIALOG ─────────────────────────────────
 * «Сохранить как шаблон» (G5.3): снимок текущей сцены (сетка, фон, фактура,
 * фигуры, токены — без порталов, инициативы и привязок к листам) кладётся в
 * localStorage устройства, ключ по столу. Имя и описание проверяет ядро
 * (`userTemplateFromScene`), лимит 20 и отказ хранилища — `addUserTemplate`;
 * каждый отказ показывается своим тостом, а не общим «не удалось».
 */
export interface SceneSaveTemplateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scene: SceneRecord;
  partyId: string;
}

export function SceneSaveTemplateDialog({
  open,
  onOpenChange,
  scene,
  partyId,
}: SceneSaveTemplateDialogProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [name, setName] = useState(scene.name);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(scene.name);
    setDescription('');
    setSubmitting(false);
  }, [open, scene.name]);

  const submit = () => {
    const trimmedName = name.trim();
    if (!trimmedName || submitting) return;
    setSubmitting(true);
    try {
      const template = userTemplateFromScene(scene, {
        name: trimmedName,
        ...(description.trim() === ''
          ? {}
          : { description: description.trim() }),
      });
      const result = addUserTemplate(
        browserUserTemplateStorage(),
        partyId,
        template,
      );
      if (!result.ok) {
        const key: TranslationKey =
          result.reason === 'limit'
            ? 'scenes.templateLimit'
            : result.reason === 'storage'
              ? 'scenes.templateStorageError'
              : 'scenes.templateInvalid';
        toast({
          variant: 'destructive',
          title: t(key, { limit: SCENE_USER_TEMPLATES_LIMIT }),
        });
        setSubmitting(false);
        return;
      }
      toast({ title: t('scenes.templateSaved', { name: template.name }) });
      setSubmitting(false);
      onOpenChange(false);
    } catch (error) {
      let key: TranslationKey = 'scenes.templateSaveInvalid';
      let vars: Record<string, number> | undefined;
      if (error instanceof SceneTemplateError) {
        if (error.code === 'invalid-name') {
          key = 'scenes.layoutErrorName';
          vars = { limit: SCENE_LIMITS.nameChars };
        } else if (error.code === 'invalid-description') {
          key = 'scenes.templateDescriptionTooLong';
          vars = { limit: SCENE_USER_TEMPLATE_DESCRIPTION_MAX };
        }
      }
      toast({ variant: 'destructive', title: t(key, vars) });
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="scene-save-template-dialog">
        <DialogHeader>
          <DialogTitle>{t('scenes.templateSaveTitle')}</DialogTitle>
          <DialogDescription>{t('scenes.templateSaveDesc')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="scene-template-name">
              {t('scenes.templateName')}
            </Label>
            <Input
              id="scene-template-name"
              value={name}
              maxLength={SCENE_LIMITS.nameChars}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submit();
              }}
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="scene-template-description">
              {t('scenes.templateDescription')}
            </Label>
            <Textarea
              id="scene-template-description"
              value={description}
              maxLength={SCENE_USER_TEMPLATE_DESCRIPTION_MAX}
              rows={2}
              placeholder={t('scenes.templateDescriptionPlaceholder')}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <p className="text-muted-foreground text-xs">
            {t('scenes.templateLocalHint')}
          </p>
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
            onClick={submit}
            data-testid="scene-save-template-submit"
          >
            {submitting ? t('scenes.saving') : t('scenes.templateSave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
