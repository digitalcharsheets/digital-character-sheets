// @vitest-environment jsdom
import { createElement } from 'react';

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { InfoTip, type InfoTipProps } from '@/components/ui/info-tip';

/**
 * ─── LANDMARK: INFO TIP TESTS ─────────────────────────────────────────────
 * Переиспользуемая подсказка-«i»: до открытия текст не занимает место в
 * разметке, у кнопки есть доступное имя, поповер открывается кликом/тапом
 * и закрывается по Esc с возвратом фокуса. Сценарий с клавиатурой в живом
 * браузере (Enter/Space) проверяет Playwright-спека тулбара.
 */

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  // Radix Popper измеряет якорь через ResizeObserver, которого нет в jsdom.
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderTip() {
  const props: InfoTipProps = {
    label: 'Vertex handles help',
    testId: 'vertex-hint',
    children: 'Vertex handles: drag to move',
  };
  render(createElement(InfoTip, props));
  return screen.getByTestId('vertex-hint');
}

describe('InfoTip', () => {
  it('даёт кнопке доступное имя и не держит текст в разметке до открытия', () => {
    const trigger = renderTip();

    expect(trigger.tagName).toBe('BUTTON');
    expect(trigger).toHaveAttribute('type', 'button');
    expect(trigger).toHaveAttribute('aria-label', 'Vertex handles help');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(
      screen.queryByText('Vertex handles: drag to move'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('vertex-hint-content')).toBeNull();
  });

  it('открывается по клику: поповер с именем и текстом, кнопка expanded', async () => {
    const trigger = renderTip();

    fireEvent.click(trigger);

    const content = await screen.findByTestId('vertex-hint-content');
    expect(content).toBeVisible();
    expect(content).toHaveAttribute('role', 'dialog');
    expect(content).toHaveAttribute('aria-label', 'Vertex handles help');
    // Маркер открытого поповера: по нему шорткаты редактора уступают
    // клавиатуру подсказке (Esc закрывает её, а не снимает выделение).
    expect(content).toHaveAttribute('data-info-tip-content', '');
    expect(content).toHaveAttribute('data-state', 'open');
    expect(content).toHaveTextContent('Vertex handles: drag to move');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });

  it('закрывается по Esc и возвращает фокус на иконку', async () => {
    const trigger = renderTip();
    fireEvent.click(trigger);
    const content = await screen.findByTestId('vertex-hint-content');
    expect(content).toBeVisible();

    fireEvent.keyDown(content, { key: 'Escape' });

    await waitFor(() =>
      expect(screen.queryByTestId('vertex-hint-content')).toBeNull(),
    );
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('закрывается кликом вне поповера', async () => {
    const trigger = renderTip();
    fireEvent.click(trigger);
    await screen.findByTestId('vertex-hint-content');

    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);

    expect(screen.queryByTestId('vertex-hint-content')).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});
