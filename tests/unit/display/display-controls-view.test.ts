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
  viewMode?: 'flat' | 'diorama';
  canChooseView?: boolean;
  onToggleView?: () => void;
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

function renderControls(props: {
  viewMode?: 'flat' | 'diorama';
  canChooseView?: boolean;
  onToggleView?: () => void;
}) {
  return render(wrap(props));
}

describe('DisplayControls: переключатель вида карты', () => {
  it('на планшете/телефоне кнопки вида нет', () => {
    renderControls({ viewMode: 'flat', canChooseView: false });
    expect(screen.queryByTestId('display-view-toggle')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Screen language' }),
    ).toBeTruthy();
  });

  it('на ТВ переключает диораму и плоскую карту с понятной подписью', () => {
    const onToggleView = vi.fn();
    const { rerender } = renderControls({
      viewMode: 'diorama',
      canChooseView: true,
      onToggleView,
    });
    const toggle = screen.getByTestId('display-view-toggle');
    expect(toggle.getAttribute('aria-label')).toBe('Flat map');
    fireEvent.click(toggle);
    expect(onToggleView).toHaveBeenCalledTimes(1);

    rerender(
      wrap({
        viewMode: 'flat',
        canChooseView: true,
        onToggleView,
      }),
    );
    expect(
      screen.getByTestId('display-view-toggle').getAttribute('aria-label'),
    ).toBe('Diorama');
  });
});
