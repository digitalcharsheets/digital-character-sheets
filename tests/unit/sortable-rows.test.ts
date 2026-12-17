// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SortableDragScope,
  SortableItem,
  SortableRows,
} from '@/components/sheets/sortable-rows';
import { CharacterContext } from '@/context/characters/context';
import { LanguageProvider } from '@/context/language-context';
import { translations } from '@/lib/i18n/translations';

import { sectionCharacterContext, withChildren } from '@tests/support/sdk-dom';

/**
 * Ручка перестановки — только в режиме правки листа: в просмотре строки
 * статичны, иначе на телефоне случайное касание переставляет элементы.
 * Модальные редакторы включают хостовый `SortableDragScope`, у них своя
 * правка вне общего переключателя листа.
 */

afterEach(() => {
  cleanup();
});

function renderItem({
  editMode,
  readOnly = false,
  dragScope = false,
}: {
  editMode: boolean;
  readOnly?: boolean;
  dragScope?: boolean;
}) {
  const onReorder = vi.fn();
  render(
    createElement(
      CharacterContext.Provider,
      {
        value: sectionCharacterContext({
          editMode,
          readOnly,
          updateCharacter: vi.fn(),
        }),
      },
      createElement(
        LanguageProvider,
        withChildren(
          { initialMessages: translations.en },
          dragScope
            ? createElement(
                SortableDragScope,
                withChildren(
                  {},
                  createElement(
                    SortableRows,
                    withChildren(
                      {
                        ids: ['a', 'b'],
                        labelById: { a: 'Alpha', b: 'Beta' },
                        onReorder,
                      },
                      createElement(
                        'div',
                        null,
                        createElement(
                          SortableItem,
                          withChildren(
                            { id: 'a', label: 'Alpha' },
                            (handle: ReactNode) =>
                              createElement(
                                'div',
                                null,
                                handle,
                                createElement('span', null, 'Alpha'),
                              ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              )
            : createElement(
                SortableRows,
                withChildren(
                  {
                    ids: ['a', 'b'],
                    labelById: { a: 'Alpha', b: 'Beta' },
                    onReorder,
                  },
                  createElement(
                    'div',
                    null,
                    createElement(
                      SortableItem,
                      withChildren(
                        { id: 'a', label: 'Alpha' },
                        (handle: ReactNode) =>
                          createElement(
                            'div',
                            null,
                            handle,
                            createElement('span', null, 'Alpha'),
                          ),
                      ),
                    ),
                  ),
                ),
              ),
        ),
      ),
    ),
  );
  return { onReorder };
}

describe('SortableItem: ручка только в правке', () => {
  it('в просмотре ручки нет, строка остаётся в DOM', () => {
    renderItem({ editMode: false });

    expect(screen.queryAllByTestId('reorder-handle')).toHaveLength(0);
    expect(
      screen.getByText('Alpha').closest('[data-sortable-id]'),
    ).not.toBeNull();
  });

  it('в режиме правки ручка есть и подписана действием', () => {
    renderItem({ editMode: true });

    const handle = screen.getByTestId('reorder-handle');
    expect(handle).toHaveAttribute('aria-label', 'Reorder Alpha');
  });

  it('readOnly скрывает ручку даже в правке и внутри drag-scope', () => {
    renderItem({ editMode: true, readOnly: true, dragScope: true });

    expect(screen.queryAllByTestId('reorder-handle')).toHaveLength(0);
  });

  it('хостовый drag-scope включает ручку в просмотре (модальный редактор)', () => {
    renderItem({ editMode: false, dragScope: true });

    expect(screen.getAllByTestId('reorder-handle')).toHaveLength(1);
  });
});
