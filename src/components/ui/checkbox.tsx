'use client';

import * as React from 'react';

import * as CheckboxPrimitive from '@radix-ui/react-checkbox';

import { cn } from '@/lib/utils';

export interface CheckboxProps extends React.ComponentPropsWithoutRef<
  typeof CheckboxPrimitive.Root
> {
  /**
   * Компактная точка: видимая часть 12x12, зона нажатия — весь бокс 24x24.
   * Нужна там, где точек много подряд (характеристики DH): увеличивать сам
   * квадратик нельзя — раскладка 5x9 не влезет, а промах пальцем остаётся.
   */
  dot?: boolean;
}

/*
  Галочку внутри не рисуем: выбранное состояние и так читается заливкой
  primary, а иконка в плотных таблицах листов превращалась в шум и не
  вписывалась в маленький бокс. Состояние для скринридера не страдает —
  его несёт сам Radix Checkbox (aria-checked), а не картинка.
*/
const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  CheckboxProps
>(({ className, dot = false, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'peer border-primary ring-offset-background focus-visible:ring-ring data-[state=checked]:bg-primary h-4 w-4 shrink-0 rounded-sm border focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
      dot &&
        'group flex h-6 w-6 items-center justify-center border-0 bg-transparent data-[state=checked]:bg-transparent',
      className,
    )}
    {...props}
  >
    {dot && (
      <span
        aria-hidden
        className="border-primary group-data-[state=checked]:bg-primary h-3 w-3 rounded-sm border"
      />
    )}
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
