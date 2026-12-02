import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { NarrativeMarkdown } from '@/components/sheets/narrative-markdown';
import { buildLegalToc } from '@/lib/legal/toc';

const markdown = `# Документ

Вступление.

## Кто мы

Текст.

## Какие данные

Ещё текст.`;

describe('содержание правового документа', () => {
  it('берёт h2 и якоря по номеру строки', () => {
    expect(buildLegalToc(markdown)).toEqual([
      { id: 'legal-5', label: 'Кто мы' },
      { id: 'legal-9', label: 'Какие данные' },
    ]);
  });

  it('совпадает с id, которые ставит NarrativeMarkdown', () => {
    const html = renderToStaticMarkup(
      createElement(NarrativeMarkdown, {
        value: markdown,
        variant: 'document',
      }),
    );
    expect(html).toContain('id="legal-5"');
    expect(html).toContain('id="legal-9"');
    expect((html.match(/<h2/g) ?? []).length).toBe(2);
  });

  it('очищает markdown-разметку в подписях', () => {
    expect(
      buildLegalToc(
        '## **Кто мы** и `код`\n\n## [Ссылка](https://example.org)',
      ),
    ).toEqual([
      { id: 'legal-1', label: 'Кто мы и код' },
      { id: 'legal-3', label: 'Ссылка' },
    ]);
  });

  it('не находит заголовков в плоском тексте', () => {
    expect(buildLegalToc('Просто текст.\n\nЕщё строка.')).toEqual([]);
  });
});
