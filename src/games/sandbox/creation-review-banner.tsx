'use client';

import { ShieldAlert } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useTranslation } from '@/games/plugin-host';
import {
  finishCreationReview,
  isCreationReview,
} from '@/games/shared/creation-review';

import { isFieldFilled } from './field-policy';
import type { SandboxCharacter } from './types';

/**
 * ─── PATTERN: IMPORT REVIEW (P09) ─────────────────────────────────────────
 * Баннер импортированного листа. Пока игрок не подтвердил выборы, замки
 * «выбрано при создании» сняты; подтверждение возвращает их и гасит отметку
 * в `sessionStorage`. Пока обязательные поля пусты, кнопка заблокирована:
 * иначе лист зафиксируется с дырой, которую потом уже не заполнить.
 *
 * `onFinished` нужен, чтобы лист перерисовал секции: статус проверки живёт
 * вне React, и без явного сигнала замки остались бы снятыми до следующего
 * обновления контекста.
 */
export function CreationReviewBanner({
  character,
  onFinished,
}: {
  character: SandboxCharacter;
  onFinished: () => void;
}) {
  const { t } = useTranslation();

  if (!isCreationReview(character.id)) return null;

  const missing: string[] = [];
  if (!isFieldFilled(character.origin)) missing.push(t('sandbox.origin'));
  if (!isFieldFilled(character.role)) missing.push(t('sandbox.role'));

  const confirm = () => {
    finishCreationReview(character.id);
    // Пустой патч не нужен: лист перерисовывается через onFinished, а
    // серверное состояние не меняется — фиксация живёт во вкладке.
    onFinished();
  };

  return (
    <Card className="border-primary/40" data-testid="creation-review">
      <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-2">
        <ShieldAlert className="text-primary h-4 w-4" />
        <CardTitle className="text-base">{t('sandbox.reviewTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="text-muted-foreground">{t('sandbox.reviewBody')}</p>
        {missing.length > 0 && (
          <p className="text-destructive-soft-foreground">
            {t('sandbox.reviewMissing', { fields: missing.join(', ') })}
          </p>
        )}
        <Button
          type="button"
          size="sm"
          disabled={missing.length > 0}
          onClick={confirm}
          data-testid="creation-review-confirm"
        >
          {t('sandbox.reviewConfirm')}
        </Button>
      </CardContent>
    </Card>
  );
}
