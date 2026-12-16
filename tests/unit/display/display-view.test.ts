// @vitest-environment jsdom
import { createElement } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useDisplayViewMode } from '@/components/display/display-view';
import type { DisplayViewMode } from '@/lib/parties/shared';

function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    writable: true,
    configurable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

function Probe({ override = null }: { override?: DisplayViewMode | null }) {
  const { viewMode, canChooseView, overridden, selectView } =
    useDisplayViewMode(override);
  return createElement(
    'div',
    {},
    createElement(
      'span',
      {
        'data-testid': 'probe',
        'data-view': viewMode,
        'data-can': String(canChooseView),
        'data-overridden': String(overridden),
      },
      viewMode,
    ),
    ...(['flat', 'skew', 'diorama'] as const).map((mode) =>
      createElement(
        'button',
        {
          key: mode,
          type: 'button',
          'data-testid': `pick-${mode}`,
          onClick: () => selectView(mode),
        },
        mode,
      ),
    ),
  );
}

function state() {
  const probe = screen.getByTestId('probe');
  return {
    view: probe.getAttribute('data-view'),
    can: probe.getAttribute('data-can'),
    overridden: probe.getAttribute('data-overridden'),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  setWidth(1920);
});

afterEach(() => cleanup());

describe('режим карты на экране: три представления и переопределение ГМ', () => {
  it('на ТВ по умолчанию диорама; доступны flat/skew/diorama', () => {
    render(createElement(Probe));
    expect(state()).toEqual({
      view: 'diorama',
      can: 'true',
      overridden: 'false',
    });
    fireEvent.click(screen.getByTestId('pick-flat'));
    expect(state().view).toBe('flat');
    fireEvent.click(screen.getByTestId('pick-skew'));
    expect(state().view).toBe('skew');
    fireEvent.click(screen.getByTestId('pick-diorama'));
    expect(state().view).toBe('diorama');
  });

  it('на планшете/телефоне всегда плоская карта, кнопок выбора нет', async () => {
    setWidth(810);
    render(createElement(Probe));
    await waitFor(() =>
      expect(state()).toEqual({
        view: 'flat',
        can: 'false',
        overridden: 'false',
      }),
    );
    fireEvent.click(screen.getByTestId('pick-diorama'));
    expect(state().view).toBe('flat');
  });

  it('выбор ТВ запоминается устройством; «скос» тоже', () => {
    render(createElement(Probe));
    fireEvent.click(screen.getByTestId('pick-skew'));
    expect(window.localStorage.getItem('dcs-display-view')).toBe('skew');
    cleanup();
    render(createElement(Probe));
    expect(state().view).toBe('skew');
  });

  it('сохранённый выбор уважается на ТВ, а на узком экране всё равно плоско', () => {
    window.localStorage.setItem('dcs-display-view', 'flat');
    const first = render(createElement(Probe));
    expect(state()).toEqual({
      view: 'flat',
      can: 'true',
      overridden: 'false',
    });
    first.unmount();

    window.localStorage.setItem('dcs-display-view', 'diorama');
    setWidth(390);
    render(createElement(Probe));
    expect(state()).toEqual({
      view: 'flat',
      can: 'false',
      overridden: 'false',
    });
  });

  it('переопределение ГМ побеждает локальный выбор и снимается возвратом null', () => {
    window.localStorage.setItem('dcs-display-view', 'flat');
    const { rerender } = render(createElement(Probe, { override: 'diorama' }));
    expect(state()).toEqual({
      view: 'diorama',
      can: 'true',
      overridden: 'true',
    });
    fireEvent.click(screen.getByTestId('pick-skew'));
    expect(state().view).toBe('diorama');
    expect(window.localStorage.getItem('dcs-display-view')).toBe('flat');

    rerender(createElement(Probe, { override: null }));
    expect(state()).toEqual({
      view: 'flat',
      can: 'true',
      overridden: 'false',
    });
    fireEvent.click(screen.getByTestId('pick-skew'));
    expect(state().view).toBe('skew');
  });

  it('на узком экране переопределение ГМ не включает диораму (D12)', async () => {
    setWidth(810);
    render(createElement(Probe, { override: 'diorama' }));
    await waitFor(() =>
      expect(state()).toEqual({
        view: 'flat',
        can: 'false',
        overridden: 'false',
      }),
    );
  });

  it('смена ширины на лету переключает режим и доступность кнопок', async () => {
    render(createElement(Probe));
    await waitFor(() => expect(state().view).toBe('diorama'));
    act(() => setWidth(1024));
    await waitFor(() =>
      expect(state()).toEqual({
        view: 'flat',
        can: 'false',
        overridden: 'false',
      }),
    );
    act(() => setWidth(1920));
    await waitFor(() =>
      expect(state()).toEqual({
        view: 'diorama',
        can: 'true',
        overridden: 'false',
      }),
    );
  });
});
