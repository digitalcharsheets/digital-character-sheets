// @vitest-environment jsdom
import { createElement, type ChangeEvent } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SheetSaveRegistryProvider,
  useSectionSave,
  useSheetSaveRegistry,
  useSheetSaveRegistryStore,
} from '@/components/sheets/sheet-save-registry';
import { useSectionDraft } from '@/hooks/use-section-draft';

import {
  captureInto,
  createRegistryHandle,
  RegistryCapture,
  withChildren,
} from '@tests/support/sdk-dom';

/**
 * Реестр листа глазами React: провайдер, `saveAll` в порядке монтирования,
 * остановка на `false`, `discardAll`, `hasDirty`, `onDirtyChange` и ошибка
 * доступа без провайдера. Чистый `createSaveRegistry` покрыт отдельным
 * `sheet-save-registry.test.ts`.
 */
type Draft = { value: string };

function DraftChild({
  name,
  source,
  save,
}: {
  name: string;
  source: Draft;
  save: (draft: Draft) => boolean | void;
}) {
  const { draft, setDraft, dirty } = useSectionDraft({
    source,
    syncKey: name,
    save,
    autoSaveMs: 0,
  });
  return createElement(
    'div',
    null,
    createElement('input', {
      'aria-label': name,
      value: draft.value,
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        setDraft({ value: event.target.value }),
    }),
    createElement('span', { 'data-testid': `dirty-${name}` }, String(dirty)),
  );
}

const sources: Record<'a' | 'b' | 'c', Draft> = {
  a: { value: 'A' },
  b: { value: 'B' },
  c: { value: 'C' },
};

function changeInput(name: string, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('доступ к реестру без провайдера', () => {
  it('useSheetSaveRegistry и useSheetSaveRegistryStore бросают ошибку', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const message = 'useSheetSaveRegistry требует провайдера листа.';
    expect(() => renderHook(() => useSheetSaveRegistry())).toThrow(message);
    expect(() => renderHook(() => useSheetSaveRegistryStore())).toThrow(
      message,
    );
  });
});

describe('SheetSaveRegistryProvider', () => {
  it('рендерит детей и сообщает onDirtyChange при появлении и снятии dirty', () => {
    const onDirtyChange = vi.fn<(dirty: boolean) => void>();
    const save = vi.fn<(draft: Draft) => void>();
    render(
      createElement(
        SheetSaveRegistryProvider,
        withChildren(
          { onDirtyChange },
          createElement(DraftChild, {
            name: 'a',
            source: sources.a,
            save,
          }),
        ),
      ),
    );

    expect(screen.getByLabelText('a')).toBeInTheDocument();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    changeInput('a', 'A2');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    fireEvent.focusOut(screen.getByLabelText('a'));
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('saveAll обходит черновики в порядке монтирования и очищает dirty', () => {
    const handle = createRegistryHandle();
    const calls: string[] = [];
    const save = (name: string) => (draft: Draft) => {
      calls.push(`${name}:${draft.value}`);
    };

    render(
      createElement(
        SheetSaveRegistryProvider,
        null,
        createElement(RegistryCapture, { onStore: captureInto(handle) }),
        createElement(DraftChild, {
          name: 'a',
          source: sources.a,
          save: save('a'),
        }),
        createElement(DraftChild, {
          name: 'b',
          source: sources.b,
          save: save('b'),
        }),
        createElement(DraftChild, {
          name: 'c',
          source: sources.c,
          save: save('c'),
        }),
      ),
    );

    changeInput('a', 'A2');
    changeInput('b', 'B2');
    changeInput('c', 'C2');
    expect(handle.current?.hasDirty()).toBe(true);

    act(() => handle.current?.saveAll());

    expect(calls).toEqual(['a:A2', 'b:B2', 'c:C2']);
    expect(handle.current?.hasDirty()).toBe(false);
    expect(screen.getByTestId('dirty-a')).toHaveTextContent('false');
    expect(screen.getByTestId('dirty-b')).toHaveTextContent('false');
    expect(screen.getByTestId('dirty-c')).toHaveTextContent('false');
  });

  it('saveAll останавливается на false: следующие секции не пишутся и остаются dirty', () => {
    const handle = createRegistryHandle();
    const calls: string[] = [];
    const saveA = (draft: Draft) => {
      calls.push(`a:${draft.value}`);
    };
    const saveB = () => {
      calls.push('b');
      return false;
    };
    const saveC = (draft: Draft) => {
      calls.push(`c:${draft.value}`);
    };

    render(
      createElement(
        SheetSaveRegistryProvider,
        null,
        createElement(RegistryCapture, { onStore: captureInto(handle) }),
        createElement(DraftChild, {
          name: 'a',
          source: sources.a,
          save: saveA,
        }),
        createElement(DraftChild, {
          name: 'b',
          source: sources.b,
          save: saveB,
        }),
        createElement(DraftChild, {
          name: 'c',
          source: sources.c,
          save: saveC,
        }),
      ),
    );

    changeInput('a', 'A2');
    changeInput('b', 'B2');
    changeInput('c', 'C2');
    act(() => handle.current?.saveAll());

    expect(calls).toEqual(['a:A2', 'b']);
    expect(handle.current?.hasDirty()).toBe(true);
    expect(screen.getByTestId('dirty-a')).toHaveTextContent('false');
    expect(screen.getByTestId('dirty-b')).toHaveTextContent('true');
    expect(screen.getByTestId('dirty-c')).toHaveTextContent('true');
    // Черновик C не сброшен: пользовательский ввод не потерян.
    expect(screen.getByLabelText('c')).toHaveValue('C2');
  });

  it('discardAll возвращает все черновики к source и не вызывает save', () => {
    const handle = createRegistryHandle();
    const save = vi.fn<(draft: Draft) => void>();

    render(
      createElement(
        SheetSaveRegistryProvider,
        null,
        createElement(RegistryCapture, { onStore: captureInto(handle) }),
        createElement(DraftChild, {
          name: 'a',
          source: sources.a,
          save,
        }),
        createElement(DraftChild, {
          name: 'b',
          source: sources.b,
          save,
        }),
      ),
    );

    changeInput('a', 'A2');
    changeInput('b', 'B2');
    expect(handle.current?.hasDirty()).toBe(true);

    act(() => handle.current?.discardAll());

    expect(save).not.toHaveBeenCalled();
    expect(handle.current?.hasDirty()).toBe(false);
    expect(screen.getByLabelText('a')).toHaveValue('A');
    expect(screen.getByLabelText('b')).toHaveValue('B');
    expect(screen.getByTestId('dirty-a')).toHaveTextContent('false');
    expect(screen.getByTestId('dirty-b')).toHaveTextContent('false');
  });

  it('flushDirty (focusout) не трогает агрегатный useSectionSave', () => {
    const handle = createRegistryHandle();
    const draftSave = vi.fn<(draft: Draft) => void>();
    const aggregate = vi.fn<() => void>();

    function Aggregate() {
      useSectionSave(true, aggregate);
      return null;
    }

    render(
      createElement(
        SheetSaveRegistryProvider,
        null,
        createElement(RegistryCapture, { onStore: captureInto(handle) }),
        createElement(DraftChild, {
          name: 'a',
          source: sources.a,
          save: draftSave,
        }),
        createElement(Aggregate),
      ),
    );

    changeInput('a', 'A2');
    fireEvent.focusOut(screen.getByLabelText('a'));
    expect(draftSave).toHaveBeenCalledWith({ value: 'A2' });
    expect(aggregate).not.toHaveBeenCalled();

    act(() => handle.current?.saveAll());
    expect(aggregate).toHaveBeenCalledTimes(1);
  });
});
