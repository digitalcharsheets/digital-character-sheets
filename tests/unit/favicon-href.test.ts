import { describe, expect, it } from 'vitest';

import { faviconHref } from '@/lib/favicon-href';

/**
 * CODE-2: cache-buster иконки вкладки. URL не должен зависеть от времени:
 * иначе каждая установка `<link>` создаёт новый адрес, кэш иконок не работает,
 * а снимок страницы видит разные URL при одинаковом состоянии.
 */
describe('иконка вкладки: детерминированный URL', () => {
  it('добавляет одну и ту же ревизию к любому пути', () => {
    expect(faviconHref('/brand/alpha.svg')).toBe('/brand/alpha.svg?v=1');
    expect(faviconHref()).toBe('/favicon-default.png?v=1');
  });

  it('повторный вызов не меняет URL', () => {
    const first = faviconHref('/brand/beta.svg');
    const second = faviconHref('/brand/beta.svg');
    expect(second).toBe(first);
    expect(first).not.toMatch(/\d{12,}/);
  });
});
