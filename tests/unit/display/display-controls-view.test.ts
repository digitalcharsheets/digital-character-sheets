// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DisplayControls } from '@/components/display/display-controls';
import { LanguageProvider } from '@/context/language-context';
import { enTranslations } from '@/lib/i18n/translations.en';

import { withChildren } from '@tests/support/sdk-dom';

const themeState = vi.hoisted(() => ({
  resolvedTheme: 'dark' as string | undefined,
  setTheme: vi.fn(),
}));

vi.mock('next-themes', () => ({
  useTheme: () => themeState,
}));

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
    expect(screen.queryByTestId('display-view-by-gm')).toBeNull();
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

  it('переопределение ГМ блокирует кнопки и объясняет блокировку подсказкой', () => {
    render(
      wrap({
        viewMode: 'flat',
        canChooseView: true,
        overridden: true,
        onSelectView: vi.fn(),
      }),
    );
    const wrapper = screen.getByTestId('display-view-by-gm');
    expect(wrapper.getAttribute('data-overridden')).toBe('true');
    expect(wrapper.getAttribute('title')).toBe(
      'View selected by the GM — switching is locked',
    );
    // Видимого бейджа «Chosen by the GM» и полного пояснения в тексте нет:
    // подсказка живёт только в title/aria.
    expect(wrapper.textContent).not.toContain('Chosen by the GM');
    expect(wrapper.textContent).not.toContain('View selected by the GM');
    for (const mode of ['flat', 'skew', 'diorama']) {
      const button = screen.getByTestId(
        `display-view-${mode}`,
      ) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('title')).toBe('Chosen by the GM');
      expect(button.getAttribute('aria-label')).toContain(
        'View selected by the GM — switching is locked',
      );
    }
  });

  it('без переопределения обёртки-подсказки нет, кнопки видов активны', () => {
    render(
      wrap({
        viewMode: 'flat',
        canChooseView: true,
        overridden: false,
        onSelectView: vi.fn(),
      }),
    );
    expect(screen.queryByTestId('display-view-by-gm')).toBeNull();
    expect(screen.getByTestId('display-view-group')).toBeTruthy();
    const flat = screen.getByTestId('display-view-flat');
    expect(flat).toBeEnabled();
    expect(flat.getAttribute('title')).toBe('Flat map');
    expect(flat.getAttribute('aria-label')).toBe('Flat map');
  });

  it('системная тема подсвечивает разрешившуюся светлую или тёмную', () => {
    themeState.resolvedTheme = 'dark';
    themeState.setTheme.mockClear();
    render(wrap({}));

    const group = screen.getByRole('group', { name: 'Screen theme' });
    expect(
      within(group)
        .getByRole('button', { name: 'Dark' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      within(group)
        .getByRole('button', { name: 'Light' })
        .getAttribute('aria-pressed'),
    ).toBe('false');

    // Явный клик остаётся явным выбором: под системной темой он фиксирует
    // светлую, а не возвращает «Системную» (её кнопки в группе нет).
    fireEvent.click(within(group).getByRole('button', { name: 'Light' }));
    expect(themeState.setTheme).toHaveBeenCalledWith('light');
  });

  it('ТВ-угол: одиночные кнопки и группы в одном стандарте обводки', () => {
    render(
      wrap({
        viewMode: 'flat',
        canChooseView: true,
        onSelectView: vi.fn(),
        occlusionMode: 'cinematic',
        onToggleOcclusion: vi.fn(),
      }),
    );
    const singles = [
      screen.getByRole('button', { name: 'Screen language' }),
      screen.getByTestId('display-occlusion-toggle'),
      screen.getByRole('button', { name: 'Fullscreen' }),
    ];
    for (const button of singles) {
      // Рамка остаётся и у включённого рентгена: активный только заливается.
      expect(button.className).toContain('h-8');
      expect(button.className).toContain('w-8');
      expect(button.className).toContain('rounded-md');
      expect(button.className).toContain('border-border');
    }
    for (const name of ['Screen theme', 'Screen view']) {
      const group = screen.getByRole('group', { name });
      expect(group.className).toContain('h-8');
      expect(group.className).toContain('rounded-md');
      expect(group.className).toContain('border');
      expect(group.className).toContain('p-0.5');
      for (const button of within(group).getAllByRole('button')) {
        expect(button.className).toContain('h-7');
        expect(button.className).toContain('w-7');
        const icon = button.querySelector('svg');
        expect(icon?.getAttribute('class')).toContain('h-4');
        expect(icon?.getAttribute('class')).toContain('w-4');
      }
    }
  });
});
