// src/components/parties/doc-form-dialog.tsx
'use client';

import { useState, type FormEvent } from 'react';

import { Loader2 } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ChoiceTile } from '@/components/ui/choice-tile';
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
import { NarrativeMarkdown } from '@/components/ui/narrative-markdown';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import type { PartyMemberView } from '@/lib/parties/shared';

export interface DocFormValues {
  title: string;
  body: string;
  /**
   * Аудитория раздатки: `all` или id выбранных участников. У заметок мастера
   * поля нет — они всегда личные.
   */
  visibility?: 'all' | string[];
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
  audienceMembers,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  heading: string;
  description: string;
  submitLabel: string;
  errorMessage: string;
  initial?: DocFormValues;
  /**
   * Участники, из которых выбирается аудитория раздатки. `undefined` —
   * аудитории нет (заметки мастера). Сами гранты не меняются: поле
   * `visibility` сервер проверяет по участникам стола.
   */
  audienceMembers?: PartyMemberView[];
  onSubmit: (values: DocFormValues) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const players = (audienceMembers ?? []).filter(
    (member) => member.role === 'player',
  );
  const initialVisibility = initial?.visibility;
  const restricted = Array.isArray(initialVisibility);
  const [audience, setAudience] = useState<'all' | 'selected'>(
    restricted ? 'selected' : 'all',
  );
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(Array.isArray(initialVisibility) ? initialVisibility : []),
  );
  const showAudience = audienceMembers !== undefined;
  const noAudience =
    showAudience && audience === 'selected' && picked.size === 0;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Предпросмотр Markdown в том же попапе: форма не теряет введённый текст.
  const [preview, setPreview] = useState(false);

  const toggleMember = (memberId: string) => {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(memberId)) next.delete(memberId);
      else next.add(memberId);
      return next;
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!title.trim() || busy || noAudience) return;
    setBusy(true);
    setFailed(false);
    const saved = await onSubmit({
      title: title.trim(),
      body,
      ...(showAudience
        ? {
            visibility: audience === 'all' ? ('all' as const) : [...picked],
          }
        : {}),
    });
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
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={preview}
                onClick={() => setPreview((current) => !current)}
                data-testid="doc-preview-toggle"
              >
                {t('narrative.preview')}
              </Button>
            </div>
            {preview ? (
              <div
                className="max-h-48 overflow-y-auto rounded-md border p-3"
                data-testid="doc-preview"
              >
                <NarrativeMarkdown value={body} />
              </div>
            ) : null}
          </div>

          {showAudience && (
            <div className="space-y-2">
              <p className="text-sm font-medium">{t('parties.audience')}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <ChoiceTile
                  title={t('parties.audienceAll')}
                  selected={audience === 'all'}
                  testId="doc-audience-all"
                  onClick={() => setAudience('all')}
                />
                <ChoiceTile
                  title={t('parties.audienceSelected')}
                  selected={audience === 'selected'}
                  testId="doc-audience-selected"
                  onClick={() => setAudience('selected')}
                />
              </div>
              {audience === 'selected' &&
                (players.length === 0 ? (
                  <p className="text-muted-foreground text-xs">
                    {t('parties.audienceNoPlayers')}
                  </p>
                ) : (
                  <div className="grid gap-1 sm:grid-cols-2">
                    {players.map((member) => (
                      <label
                        key={member.id}
                        className="flex cursor-pointer items-center gap-2 text-sm"
                      >
                        <Checkbox
                          checked={picked.has(member.id)}
                          onCheckedChange={() => toggleMember(member.id)}
                          data-testid={`doc-audience-member-${member.id}`}
                        />
                        {member.displayName}
                      </label>
                    ))}
                  </div>
                ))}
              {noAudience && (
                <p className="text-destructive-soft-foreground text-sm">
                  {t('parties.audienceEmpty')}
                </p>
              )}
              <p className="text-muted-foreground text-xs">
                {t('parties.audienceHint')}
              </p>
            </div>
          )}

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
              disabled={!title.trim() || busy || noAudience}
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
