// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DisplayControls } from '@/components/display/display-controls';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { withChildren } from '@tests/support/sdk-dom';

afterEach(() => cleanup());

function wrap(props: {
  viewMode?: 'flat' | 'skew' | 'diorama';
  canChooseView?: boolean;
  overridden?: boolean;
  onSelectView?: (mode: 'flat' | 'skew' | 'diorama') => void;
}) {
  return createElement(
    LanguageProvider,
    withChildren(
      {
        initialLanguage: 'en' as const,
        initialMessages: enTranslations,
      },
      createElement(DisplayControls, {
        key: 'display-controls',
        ...props,
      }),
    ),
  );
}

describe('DisplayControls: выбор вида карты', () => {
  it('на планшете/телефоне группы видов нет', () => {
    render(wrap({ viewMode: 'flat', canChooseView: false }));
    expect(screen.queryByTestId('display-view-group')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Screen language' }),
    ).toBeTruthy();
  });

  it('на ТВ показывает три представления и сообщает выбор', () => {
    const onSelectView = vi.fn();
    render(
      wrap({
        viewMode: 'diorama',
        canChooseView: true,
        onSelectView,
      }),
    );
    expect(screen.getByRole('group', { name: 'Screen view' })).toBeTruthy();
    expect(
      screen.getByTestId('display-view-diorama').getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      screen.getByTestId('display-view-flat').getAttribute('aria-pressed'),
    ).toBe('false');
    expect(
      screen.getByTestId('display-view-skew').getAttribute('aria-label'),
    ).toBe('Skew');
    fireEvent.click(screen.getByTestId('display-view-skew'));
    expect(onSelectView).toHaveBeenCalledWith('skew');
  });

  it('переопределение ГМ блокирует кнопки и показывает отметку', () => {
    render(
      wrap({
        viewMode: 'flat',
        canChooseView: true,
        overridden: true,
        onSelectView: vi.fn(),
      }),
    );
    expect(screen.getByTestId('display-view-by-gm').textContent).toBe(
      'Chosen by the GM',
    );
    for (const mode of ['flat', 'skew', 'diorama']) {
      expect(
        (screen.getByTestId(`display-view-${mode}`) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
    }
  });
});
