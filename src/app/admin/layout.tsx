'use client';

import type { ReactNode } from 'react';

import { SudoProvider } from '@/context/sudo-context';

/**
 * Общий провайдер подтверждения для всего раздела /admin: диалог один на все
 * вкладки, а окно sudo живёт 10 минут и переживает переходы между ними.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <SudoProvider scope="admin">{children}</SudoProvider>;
}
