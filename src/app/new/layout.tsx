import type { Metadata } from 'next';

/**
 * Метаданные `/new`: мастер создания клиентский, поэтому заголовок живёт в
 * обёртке сегмента. `noindex` здесь по той же причине, что у `/share`: без
 * сессии страница ничего не показывает, и поисковику нечего индексировать.
 */
export const metadata: Metadata = {
  title: 'New character',
  description:
    'Create a character sheet: pick a game system and an edition, then fill in the form.',
  alternates: { canonical: '/new' },
  robots: { index: false, follow: false },
};

export default function NewCharacterLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
