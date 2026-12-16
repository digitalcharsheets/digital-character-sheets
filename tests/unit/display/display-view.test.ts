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

function setWidth(width: number): void {
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    writable: true,
    configurable: true,
  });
  window.dispatchEvent(new Event('resize'));
}

function Probe() {
  const { viewMode, canChooseView, toggleView } = useDisplayViewMode();
  return createElement(
    'div',
    {},
    createElement(
      'span',
      {
        'data-testid': 'probe',
        'data-view': viewMode,
        'data-can': String(canChooseView),
      },
      viewMode,
    ),
    createElement('button', { type: 'button', onClick: toggleView }, 'toggle'),
  );
}

function state() {
  const probe = screen.getByTestId('probe');
  return {
    view: probe.getAttribute('data-view'),
    can: probe.getAttribute('data-can'),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  setWidth(1920);
});

afterEach(() => cleanup());

describe('режим карты на экране (D11/D12/D17)', () => {
  it('на ТВ по умолчанию диорама; переключатель доступен', () => {
    render(createElement(Probe));
    expect(state()).toEqual({ view: 'diorama', can: 'true' });
  });

  it('на планшете/телефоне всегда плоская карта, кнопки нет', async () => {
    setWidth(810);
    render(createElement(Probe));
    await waitFor(() =>
      expect(state()).toEqual({ view: 'flat', can: 'false' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(state().view).toBe('flat');
  });

  it('выбор ТВ переключает диораму и плоскую карту и запоминается устройством', () => {
    render(createElement(Probe));
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(state()).toEqual({ view: 'flat', can: 'true' });
    expect(window.localStorage.getItem('dcs-display-view')).toBe('flat');
    fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
    expect(state()).toEqual({ view: 'diorama', can: 'true' });
    expect(window.localStorage.getItem('dcs-display-view')).toBe('diorama');
  });

  it('сохранённая «плоская» остаётся на ТВ, а на узком экране всё равно плоско', () => {
    window.localStorage.setItem('dcs-display-view', 'flat');
    const first = render(createElement(Probe));
    expect(state()).toEqual({ view: 'flat', can: 'true' });
    first.unmount();

    window.localStorage.setItem('dcs-display-view', 'diorama');
    setWidth(390);
    render(createElement(Probe));
    expect(state()).toEqual({ view: 'flat', can: 'false' });
  });

  it('смена ширины на лету переключает режим и доступность кнопки', async () => {
    render(createElement(Probe));
    await waitFor(() =>
      expect(state()).toEqual({ view: 'diorama', can: 'true' }),
    );
    act(() => setWidth(1024));
    await waitFor(() =>
      expect(state()).toEqual({ view: 'flat', can: 'false' }),
    );
    act(() => setWidth(1920));
    await waitFor(() =>
      expect(state()).toEqual({ view: 'diorama', can: 'true' }),
    );
  });
});
