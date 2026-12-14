// @vitest-environment jsdom
import { createElement, type ChangeEvent } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SheetSaveRegistryProvider } from '@/components/sheets/sheet-save-registry';
import { useSectionDraft } from '@/hooks/use-section-draft';

import {
  captureInto,
  createRegistryHandle,
  RegistryCapture,
  type RegistryHandle,
} from '@tests/support/sdk-dom';

/**
 * Провайдер реестра слушает `focusout` на документе и досылает только
 * dirty-черновики. На время диалога ухода автосохранение приостанавливается:
 * ни таймер, ни уход фокуса не должны записать черновик до решения
 * «Сохранить / Не сохранять / Остаться».
 */
type Draft = { name: string };

const source: Draft = { name: 'A' };

function DraftInput({
  save,
  autoSaveMs = 0,
}: {
  save: (draft: Draft) => boolean | void;
  autoSaveMs?: number;
}) {
  const { draft, setDraft, dirty } = useSectionDraft({
    source,
    syncKey: 'c1',
    save,
    autoSaveMs,
  });
  return createElement(
    'div',
    null,
    createElement('input', {
      'aria-label': 'draft',
      value: draft.name,
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        setDraft({ name: event.target.value }),
    }),
    createElement('span', { 'data-testid': 'dirty' }, String(dirty)),
  );
}

function renderDraft(
  save: (draft: Draft) => boolean | void,
  autoSaveMs?: number,
): { handle: RegistryHandle; input: HTMLInputElement } {
  const handle = createRegistryHandle();
  render(
    createElement(
      SheetSaveRegistryProvider,
      null,
      createElement(RegistryCapture, { onStore: captureInto(handle) }),
      createElement(DraftInput, { save, autoSaveMs }),
    ),
  );
  return { handle, input: screen.getByLabelText('draft') as HTMLInputElement };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('focusout через провайдер реестра', () => {
  it('досылает dirty-черновик и не трогает чистый', () => {
    const save = vi.fn<(draft: Draft) => void>();
    const { input } = renderDraft(save);

    fireEvent.focusOut(input);
    expect(save).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'B' } });
    expect(screen.getByTestId('dirty')).toHaveTextContent('true');

    fireEvent.focusOut(input);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ name: 'B' });
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
  });

  it('blur реального поля (focusout всплывает до документа) тоже сохраняет', () => {
    const save = vi.fn<(draft: Draft) => void>();
    const { input } = renderDraft(save);

    input.focus();
    fireEvent.change(input, { target: { value: 'C' } });
    act(() => {
      input.blur();
    });

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ name: 'C' });
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
  });
});

describe('suspendAutoSave / resumeAutoSave', () => {
  it('в паузе таймер не срабатывает и focusout игнорируется, после Resume пауза возобновляется', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const save = vi.fn<(draft: Draft) => void>();
    const { handle, input } = renderDraft(save, 50);

    fireEvent.change(input, { target: { value: 'B' } });
    act(() => handle.current?.suspendAutoSave());

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(save).not.toHaveBeenCalled();

    // Уход фокуса на кнопку диалога не должен сохранять до решения.
    fireEvent.focusOut(input);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getByTestId('dirty')).toHaveTextContent('true');

    act(() => handle.current?.resumeAutoSave());
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ name: 'B' });
    expect(screen.getByTestId('dirty')).toHaveTextContent('false');
  });

  it('пауза, снятая размонтированием всех секций, не переживает лист', () => {
    const save = vi.fn<(draft: Draft) => void>();
    const handle = createRegistryHandle();
    const view = render(
      createElement(
        SheetSaveRegistryProvider,
        null,
        createElement(RegistryCapture, { onStore: captureInto(handle) }),
        createElement(DraftInput, { save, autoSaveMs: 0 }),
      ),
    );

    act(() => handle.current?.suspendAutoSave());
    expect(handle.current?.isAutoSaveSuspended()).toBe(true);

    act(() => {
      view.rerender(
        createElement(
          SheetSaveRegistryProvider,
          null,
          createElement(RegistryCapture, { onStore: captureInto(handle) }),
        ),
      );
    });
    expect(handle.current?.isAutoSaveSuspended()).toBe(false);
  });
});
