// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useScenePreviewViewMode } from '@/components/scene/scene-preview-view';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const KEY = 'dcs-scene-preview-view';

function Probe() {
  const { mode, selectView } = useScenePreviewViewMode();
  return createElement(
    'div',
    null,
    createElement('span', { 'data-testid': 'mode' }, mode),
    createElement(
      'button',
      { type: 'button', onClick: () => selectView('skew') },
      'skew',
    ),
    createElement(
      'button',
      { type: 'button', onClick: () => selectView('diorama') },
      'diorama',
    ),
    createElement(
      'button',
      { type: 'button', onClick: () => selectView('flat') },
      'flat',
    ),
  );
}

/**
 * ─── LANDMARK: SCENE PREVIEW VIEW STORAGE ─────────────────────────────────
 * Вид предпросмотра — device-local настройка мастера, отдельная от ТВ:
 * дефолт flat, битый/чужой storage игнорируется, выбор пишется в
 * dcs-scene-preview-view и переживает перемонтирование.
 */
describe('useScenePreviewViewMode: отдельная память устройства', () => {
  it('дефолт flat: пустой, чужой и битый storage не роняют просмотр', () => {
    window.localStorage.setItem('dcs-display-view', 'diorama');
    render(createElement(Probe));
    expect(screen.getByTestId('mode')).toHaveTextContent('flat');
    cleanup();
    window.localStorage.setItem(KEY, 'tv');
    render(createElement(Probe));
    expect(screen.getByTestId('mode')).toHaveTextContent('flat');
  });

  it('читает сохранённый вид и пишет выбор отдельным ключом', async () => {
    window.localStorage.setItem(KEY, 'diorama');
    window.localStorage.setItem('dcs-display-view', 'flat');
    render(createElement(Probe));
    await waitFor(() =>
      expect(screen.getByTestId('mode')).toHaveTextContent('diorama'),
    );
    // Ключ ТВ не тронут: предпросмотр и экран игроков независимы.
    expect(window.localStorage.getItem('dcs-display-view')).toBe('flat');
    fireEvent.click(screen.getByText('skew'));
    expect(screen.getByTestId('mode')).toHaveTextContent('skew');
    expect(window.localStorage.getItem(KEY)).toBe('skew');
    expect(window.localStorage.getItem('dcs-display-view')).toBe('flat');
    fireEvent.click(screen.getByText('flat'));
    expect(window.localStorage.getItem(KEY)).toBe('flat');
  });

  it('не падает, если storage запрещён', async () => {
    const spy = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new Error('denied');
      });
    const setSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('denied');
      });
    try {
      render(createElement(Probe));
      expect(screen.getByTestId('mode')).toHaveTextContent('flat');
      fireEvent.click(screen.getByText('diorama'));
      expect(screen.getByTestId('mode')).toHaveTextContent('diorama');
    } finally {
      spy.mockRestore();
      setSpy.mockRestore();
    }
  });
});
