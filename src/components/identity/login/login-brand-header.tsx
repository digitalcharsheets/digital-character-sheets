'use client';

import { Scroll } from 'lucide-react';

import { PageHeader } from '@/components/layout/page-header';

import type { Translate } from './types';

interface LoginBrandHeaderProps {
  title: string;
  description: string;
  t: Translate;
}

/**
 * Бренд и заголовок шага. Держим их вне Card: при смене шага (вход →
 * регистрация → восстановление) карточка меняет только содержимое.
 */
export function LoginBrandHeader({
  title,
  description,
  t,
}: LoginBrandHeaderProps) {
  return (
    <>
      <div className="mb-6 text-center">
        <div className="border-primary/20 bg-primary/10 mb-4 inline-flex h-16 w-16 items-center justify-center rounded-full border">
          <Scroll className="text-primary-soft-foreground h-8 w-8" />
        </div>
        <div className="font-headline text-2xl font-bold tracking-tight">
          Digital Character Sheets
        </div>
        <p className="text-muted-foreground mt-2">{t('auth.brandTagline')}</p>
      </div>

      <PageHeader
        center
        title={title}
        description={description}
        titleTestId="auth-card-title"
      />
    </>
  );
}
