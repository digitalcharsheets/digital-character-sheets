import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Добавление почты должно быть собственной формой карточки, а не полем внутри
 * формы профиля: иначе Enter в пароле отправляет `PUT /api/auth/profile`
 * вместо `POST /api/auth/email/add`. Вложенных форм быть не должно, поэтому
 * карточка живёт между формами страницы.
 */
const CARD = fs.readFileSync(
  path.join(process.cwd(), 'src/components/settings/email-card.tsx'),
  'utf8',
);
const PAGE = fs.readFileSync(
  path.join(process.cwd(), 'src/app/settings/page.tsx'),
  'utf8',
);

describe('EmailCard', () => {
  it('держит добавление адреса в собственной форме', () => {
    expect(CARD).toMatch(/<form\b/);
    expect(CARD).toMatch(/onSubmit=\{addEmail\}/);
    expect(CARD).toMatch(/data-testid="settings-add-email-form"/);
  });

  it('отправляет форму кнопкой type="submit", а не onClick', () => {
    expect(CARD).toMatch(/type="submit"/);
    expect(CARD).not.toMatch(/onClick=\{addEmail\}/);
  });

  it('стоит вне формы профиля на странице /settings', () => {
    const cardIndex = PAGE.indexOf('<EmailCard />');
    expect(cardIndex).toBeGreaterThan(-1);
    const before = PAGE.slice(0, cardIndex);
    // Последний тег формы перед карточкой — закрывающий: карточка не вложена.
    expect(before.lastIndexOf('</form>')).toBeGreaterThan(
      before.lastIndexOf('<form'),
    );
  });
});
