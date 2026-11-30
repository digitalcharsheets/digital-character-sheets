import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * EmailCard живёт внутри `<form>` страницы /settings. Собственная `<form>`
 * внутри неё даёт nested form и hydration error; форма добавления адреса
 * должна оставаться набором полей с кнопкой type="button".
 */
describe('EmailCard', () => {
  it('не содержит собственного form', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'src/components/settings/email-card.tsx'),
      'utf8',
    );
    expect(source).not.toMatch(/<form\b/);
  });
});
