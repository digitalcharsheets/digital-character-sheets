'use client';

import type { ReactNode } from 'react';

import { Info } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/**
 * ─── LANDMARK: INFO TIP ────────────────────────────────────────────────────
 * Компактная подсказка-«i» для пояснений, которые не должны раздувать строку
 * интерфейса. Это поповер, а не hover-tooltip: на планшете и телефоне
 * подсказка открывается тапом, а с клавиатуры — Enter/Space на нативной
 * кнопке; Esc и клик вне закрывают её и возвращают фокус на иконку.
 *
 * Текст и доступное имя передаёт вызывающий код: компонент не знает домена и
 * i18n, поэтому годится и для тулбара сцены, и для будущих экранов.
 */
export interface InfoTipProps {
  /** Доступное имя кнопки-иконки и открытого поповера. */
  label: string;
  /** Пояснение; в DOM попадает только после открытия. */
  children: ReactNode;
  /** С какой стороны от иконки раскрывается поповер. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  /** Тест-ид кнопки; у поповера будет `${testId}-content`. */
  testId?: string;
  className?: string;
}

export function InfoTip({
  label,
  children,
  side = 'bottom',
  align = 'center',
  testId,
  className,
}: InfoTipProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm-touch"
          aria-label={label}
          data-testid={testId}
          className={cn(
            'text-muted-foreground hover:text-foreground',
            className,
          )}
        >
          <Info className="h-4 w-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={align}
        sideOffset={6}
        collisionPadding={8}
        aria-label={label}
        data-info-tip-content=""
        data-testid={testId ? `${testId}-content` : undefined}
        className="w-80 max-w-[calc(100vw-1.5rem)] text-sm leading-relaxed"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
