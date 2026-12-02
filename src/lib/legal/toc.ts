export interface LegalTocItem {
  /** Совпадает с id, который NarrativeMarkdown ставит на h2. */
  id: string;
  label: string;
}

/**
 * Содержание правового документа: h2 из markdown и номер строки, по которому
 * `NarrativeMarkdown` ставит якорь. Один и тот же парсер используют рендер и
 * ToC, поэтому ссылки не расходятся с заголовками.
 */
export function buildLegalToc(markdown: string): LegalTocItem[] {
  const items: LegalTocItem[] = [];
  markdown.split('\n').forEach((line, index) => {
    const match = /^##\s+(.+?)\s*$/.exec(line);
    if (!match) return;
    const label = match[1]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .trim();
    if (label) items.push({ id: `legal-${index + 1}`, label });
  });
  return items;
}
