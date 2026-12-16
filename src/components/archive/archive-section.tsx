'use client';

import type { ReactNode } from 'react';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

/**
 * ─── LANDMARK: ARCHIVE SECTION ──────────────────────────────────────────────
 * Общая рамка вкладок архива и корзины: заголовок, пояснение и содержимое.
 * Листы и столы приходят из разных систем, но их списки должны выглядеть
 * одинаково — поэтому заголовок и отступы задаёт один компонент, а не каждый
 * экран отдельно.
 */
export function ArchiveSection({
  testId,
  title,
  description,
  children,
  note,
}: {
  testId: string;
  title: string;
  description: string;
  children: ReactNode;
  /** Пояснение под списком: одинаковый блок для архива листов и столов. */
  note?: ReactNode;
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {children}
        {note}
      </CardContent>
    </Card>
  );
}
