'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Микро-заголовок карточки: единый uppercase-стиль для заголовков секций и
 * подписей полей. `tracking-normal` включает вариант без трекинга.
 *
 * Свою высоту строки не задаём: заголовки наследуют line-height родителя
 * (15–20 px). `leading-none` вместе с `text-10px` сжал бы каждую подпись до
 * 10 px и сдвинул вёрстку карточек.
 *
 * `word-spacing: 0.2em` (2 px при 10 px) добавлен к плотному tracking-tight:
 * без него в EN-парах с боковыми просветами (`DIVINE BOONS`,
 * `PROFICIENCY BONUS`) слова сливались в одно (зазор 3 px). С 0.2em зазор
 * растёт до ~5 px и одинаково читается в EN и RU.
 */
export function MicroTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        'text-muted-foreground text-10px font-bold tracking-tight uppercase [word-spacing:0.2em]',
        className,
      )}
      {...props}
    />
  );
}
