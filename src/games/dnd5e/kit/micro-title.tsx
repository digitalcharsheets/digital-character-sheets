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
 */
export function MicroTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        'text-muted-foreground text-10px font-bold tracking-tight uppercase',
        className,
      )}
      {...props}
    />
  );
}
