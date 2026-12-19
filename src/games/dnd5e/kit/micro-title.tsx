'use client';

import * as React from 'react';

import { cn } from '@/lib/utils';

/**
 * Микро-заголовок карточки: единый uppercase-стиль для заголовков секций и
 * подписей полей. До кита один и тот же класс копировался в десяти секциях
 * (в двух вариантах — с `tracking-tight` и без); `tracking-normal` сохраняет
 * второй вариант.
 */
export function MicroTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        'text-muted-foreground text-10px leading-none font-bold tracking-tight uppercase',
        className,
      )}
      {...props}
    />
  );
}
