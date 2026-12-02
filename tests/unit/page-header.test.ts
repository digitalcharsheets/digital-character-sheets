import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { describe, expect, it } from 'vitest';

import { PageHeader } from '@/components/layout/page-header';

const render = (props: Parameters<typeof PageHeader>[0]) =>
  renderToStaticMarkup(createElement(PageHeader, props));

describe('PageHeader', () => {
  it('рисует ровно один h1 и передаёт действия/мету', () => {
    const html = render({
      eyebrow: 'Ядро / Настройки',
      title: 'Настройки профиля',
      description: 'Аккаунт, почта и безопасность.',
      actions: createElement('button', { type: 'button' }, 'Сохранить'),
      meta: createElement('span', null, 'Администратор'),
    });

    expect((html.match(/<h1/g) ?? []).length).toBe(1);
    expect(html).toContain('Настройки профиля');
    expect(html).toContain('Аккаунт, почта и безопасность.');
    expect(html).toContain('Сохранить');
    expect(html).toContain('Администратор');
  });

  it('складывает действия под заголовок на мобильном', () => {
    const html = render({
      title: 'Архив',
      actions: createElement('button', null, 'Открыть'),
    });

    expect(html).toContain('flex-col');
    expect(html).toContain('sm:flex-row');
    expect(html).toContain('flex-wrap');
  });

  it('центрирует auth-вариант', () => {
    const html = render({
      title: 'С возвращением',
      description: 'Войдите в аккаунт.',
      center: true,
    });

    expect(html).toContain('items-center');
    expect(html).toContain('text-center');
  });

  it('не выводит пустые eyebrow/описание', () => {
    const html = render({ title: 'Ошибка' });
    expect(html).not.toContain('uppercase');
    expect(html).not.toContain('<p');
  });
});
