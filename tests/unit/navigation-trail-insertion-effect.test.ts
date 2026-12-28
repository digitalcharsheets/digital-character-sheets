// @vitest-environment jsdom
import {
  createElement,
  Fragment,
  useInsertionEffect,
  useSyncExternalStore,
} from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installNavigationHistorySync } from '@/lib/navigation-history-sync';
import {
  getServerTrailSnapshot,
  getTrailSnapshot,
  resetNavigationTrail,
  subscribeToTrail,
} from '@/lib/navigation-trail-store';

const HistorySubscriber = () => {
  const snapshot = useSyncExternalStore(
    subscribeToTrail,
    getTrailSnapshot,
    getServerTrailSnapshot,
  );
  return createElement('div', null, snapshot.currentHref ?? '');
};

const HistoryWriter = ({ step }: { step: number }) => {
  useInsertionEffect(() => {
    if (step > 0) {
      window.history.replaceState(window.history.state, '', '/next');
    }
  }, [step]);
  return null;
};

let cleanupSync: (() => void) | null = null;

afterEach(() => {
  cleanupSync?.();
  cleanupSync = null;
  cleanup();
  window.sessionStorage.clear();
  resetNavigationTrail();
});

describe('navigation trail notifications', () => {
  it('не уведомляет подписчиков внутри useInsertionEffect', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.sessionStorage.clear();
    resetNavigationTrail();
    cleanupSync = installNavigationHistorySync();
    window.history.replaceState(null, '', '/start');

    const tree = (step: number) =>
      createElement(
        Fragment,
        null,
        createElement(HistorySubscriber),
        createElement(HistoryWriter, { step }),
      );
    const view = render(tree(0));
    await act(async () => {
      view.rerender(tree(1));
      await Promise.resolve();
    });

    expect(view.getByText('/next')).toBeTruthy();
    expect(
      error.mock.calls.some((args) =>
        args.some((arg) =>
          String(arg).includes('useInsertionEffect must not schedule updates'),
        ),
      ),
    ).toBe(false);
    error.mockRestore();
  });
});
