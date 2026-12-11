import { cva, type VariantProps } from 'class-variance-authority';

import { avatarColor } from '@/lib/avatar';
import { userInitials } from '@/lib/user-initials';
import { cn } from '@/lib/utils';

/**
 * Аватар профиля: инициалы на детерминированном цвете из логина
 * (`@/lib/avatar`).
 *
 * Размер `lg` совпадает с кнопкой `size="icon"` (40 px): в шапке аватар
 * занимает её целиком, поэтому у `Button` убираются собственный фон и
 * внутренние отступы.
 *
 * Доступность: содержимое декоративное (`aria-hidden`), имя озвучивает
 * контрол-владелец — кнопка профиля с `aria-label`, строка списка с именем
 * рядом. Своего `aria-label` у компонента нет и быть не должно, иначе один
 * и тот же пользователь читался бы дважды.
 *
 * Без имени рисуется пустой круг: выбор, что показать вместо него
 * (иконку, «?», ничего), остаётся за вызывающим кодом.
 */
const avatarVariants = cva(
  'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold text-primary-foreground',
  {
    variants: {
      size: {
        sm: 'h-7 w-7 text-10px',
        md: 'h-8 w-8 text-11px',
        lg: 'h-10 w-10 text-sm',
      },
    },
    defaultVariants: {
      size: 'md',
    },
  },
);

export interface AvatarProps extends VariantProps<typeof avatarVariants> {
  /** Логин: цвет стабилен и не зависит от переименования в профиле. */
  seed: string;
  /** Отображаемое имя — источник инициалов. */
  name?: string | null;
  /** Готовый цвет из API (цвет профиля) — важнее seed. */
  color?: string;
  className?: string;
}

export function Avatar({ seed, name, color, size, className }: AvatarProps) {
  return (
    <span
      aria-hidden
      data-testid="user-avatar"
      className={cn(avatarVariants({ size }), className)}
      style={{ backgroundColor: color ?? avatarColor(seed || name || '') }}
    >
      {userInitials(name)}
    </span>
  );
}
