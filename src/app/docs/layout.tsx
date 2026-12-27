import type { Metadata } from 'next';

import { docsSource } from '@/lib/docs/source';
import { resolveSiteName } from '@/lib/site-name';

import './docs.css';

import { DocsLayoutShell } from './docs-shell';

/**
 * ─── LANDMARK: DOCS LAYOUT (/docs) ──────────────────────────────────────────
 * Оболочка документации: тот же Next-процесс, что и приложение, но со своим
 * сайдбаром, оглавлением и поиском. Контент — существующие `docs/*.md`
 * (см. `src/lib/docs/source.ts`), поэтому обновление статьи в git сразу
 * обновляет страницу.
 *
 * Метаданные раздела заданы здесь; заголовок и описание конкретной статьи
 * приходят из её frontmatter в `page.tsx`.
 */
export async function generateMetadata(): Promise<Metadata> {
  const siteName = await resolveSiteName();

  /*
    Шаблон объявлен здесь заново, а не унаследован от корня: промежуточный
    layout, у которого `title` — строка, обнуляет шаблон для своих потомков,
    и статьи раздела оставались без имени сайта во вкладке.
  */
  return {
    title: { default: 'Documentation', template: `%s — ${siteName}` },
    description:
      'Engineering documentation: architecture, storage, HTTP API, plugin SDK, testing and deployment.',
  };
}

export default function DocsRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <DocsLayoutShell tree={docsSource.getPageTree()}>
      {children}
    </DocsLayoutShell>
  );
}
