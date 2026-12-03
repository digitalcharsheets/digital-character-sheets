import * as React from 'react';

import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        /*
          Бейдж — это статус, а не кнопка: заливка всегда мягкая, сильный
          цвет остаётся точкам и иконкам (docs/ui-contract.md, «soft + strong»).
          Сплошной primary/destructive в списках перетягивал внимание на себя.
        */
        default:
          'border-transparent bg-primary-soft text-primary-soft-foreground hover:bg-primary-soft/80',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
        destructive:
          'border-destructive/25 bg-destructive-soft text-destructive-soft-foreground hover:bg-destructive-soft/80',
        success:
          'border-success/25 bg-success-soft text-success-soft-foreground hover:bg-success-soft/80',
        warning:
          'border-warning/25 bg-warning-soft text-warning-soft-foreground hover:bg-warning-soft/80',
        info: 'border-info/25 bg-info-soft text-info-soft-foreground hover:bg-info-soft/80',
        outline: 'border-border text-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends
    React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
