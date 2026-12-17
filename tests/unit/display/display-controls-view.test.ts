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
  occlusionMode?: 'tactical' | 'cinematic';
  onToggleOcclusion?: () => void;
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

  it('на ТВ показывает переключатель рентгена: tactical → Eye, cinematic → EyeOff', () => {
    const onToggleOcclusion = vi.fn();
    const { rerender } = render(
      wrap({
        viewMode: 'diorama',
        canChooseView: true,
        occlusionMode: 'tactical',
        onToggleOcclusion,
      }),
    );
    const toggle = screen.getByTestId('display-occlusion-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe(
      'X-ray: tactical / cinematic',
    );
    expect(toggle.getAttribute('title')).toContain('X-ray on');
    // 32×32, как язык и полный экран: размер задаёт вариант icon-md.
    expect(toggle.className).toContain('h-8');
    expect(toggle.className).toContain('w-8');
    expect(toggle.querySelector('svg')?.getAttribute('class')).toContain(
      'lucide-eye',
    );
    expect(toggle.querySelector('svg')?.getAttribute('class')).not.toContain(
      'lucide-eye-off',
    );
    fireEvent.click(toggle);
    expect(onToggleOcclusion).toHaveBeenCalledTimes(1);

    rerender(
      wrap({
        viewMode: 'diorama',
        canChooseView: true,
        occlusionMode: 'cinematic',
        onToggleOcclusion,
      }),
    );
    const cinematic = screen.getByTestId('display-occlusion-toggle');
    expect(cinematic.getAttribute('aria-pressed')).toBe('true');
    expect(cinematic.getAttribute('title')).toContain('X-ray off');
    expect(cinematic.querySelector('svg')?.getAttribute('class')).toContain(
      'lucide-eye-off',
    );
  });

  it('на планшете и телефоне переключателя рентгена нет', () => {
    render(
      wrap({
        viewMode: 'flat',
        canChooseView: false,
        occlusionMode: 'tactical',
        onToggleOcclusion: vi.fn(),
      }),
    );
    expect(screen.queryByTestId('display-occlusion-toggle')).toBeNull();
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
