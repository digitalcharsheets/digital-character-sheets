// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSectionDraft } from '@/hooks/use-section-draft';

import { registryWrapper } from '@tests/support/sdk-dom';

/**
 * `useSectionDraft` — локальный черновик секции: синхронизация с серверным
 * `source`, `dirty`/`flush`/`reset`, пауза автосохранения и `save`,
 * вернувший `false`. Провайдер реестра нужен хуку для регистрации и
 * focusout, поэтому каждый тест монтируется под ним.
 */
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Draft = { name: string; rank?: string };

function fakeTimers() {
  // Только таймеры автосохранения: RAF/Date остаются настоящими, чтобы
  // Radix и dnd-kit (в тестах секций) не зависели от подмены.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
}

/** Простой черновик с фиксированным source/syncKey; таймер по умолчанию выключен. */
function renderDraft(
  save: (draft: Draft) => boolean | void,
  options: {
    source?: Draft;
    autoSaveMs?: number;
    syncOnSource?: boolean;
  } = {},
) {
  const source = options.source ?? { name: 'A' };
  return renderHook(
    () =>
      useSectionDraft({
        source,
        syncKey: 'c1',
        save,
        syncOnSource: options.syncOnSource,
        autoSaveMs: options.autoSaveMs ?? 0,
      }),
    { wrapper: registryWrapper() },
  );
}

describe('useSectionDraft: source и syncKey', () => {
  it('начинает с source и не зовёт save у чистого черновика', () => {
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result } = renderDraft(save);

    expect(result.current.draft).toEqual({ name: 'A' });
    expect(result.current.dirty).toBe(false);
    let ok = false;
    act(() => {
      ok = result.current.flush();
    });
    expect(ok).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('принимает новый source у чистого черновика', () => {
    const first: Draft = { name: 'A' };
    const second: Draft = { name: 'B' };
    const { result, rerender } = renderHook(
      ({ source }: { source: Draft }) =>
        useSectionDraft({ source, syncKey: 'c1', save: vi.fn() }),
      { initialProps: { source: first }, wrapper: registryWrapper() },
    );

    rerender({ source: second });
    expect(result.current.draft).toEqual({ name: 'B' });
    expect(result.current.dirty).toBe(false);
  });

  it('syncOnSource: false не подменяет чистый черновик, но reset берёт новый source', () => {
    const first: Draft = { name: 'A' };
    const second: Draft = { name: 'B' };
    const { result, rerender } = renderHook(
      ({ source }: { source: Draft }) =>
        useSectionDraft({
          source,
          syncKey: 'c1',
          save: vi.fn(),
          syncOnSource: false,
        }),
      { initialProps: { source: first }, wrapper: registryWrapper() },
    );

    rerender({ source: second });
    expect(result.current.draft).toEqual({ name: 'A' });

    act(() => result.current.reset());
    expect(result.current.draft).toEqual({ name: 'B' });
  });

  it('смена syncKey сбрасывает dirty-черновик и гасит старый таймер', () => {
    fakeTimers();
    const first: Draft = { name: 'A' };
    const second: Draft = { name: 'C' };
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result, rerender } = renderHook(
      ({ source, syncKey }: { source: Draft; syncKey: string }) =>
        useSectionDraft({ source, syncKey, save, autoSaveMs: 50 }),
      {
        initialProps: { source: first, syncKey: 'c1' },
        wrapper: registryWrapper(),
      },
    );

    act(() => result.current.setDraft({ name: 'B' }));
    expect(result.current.dirty).toBe(true);

    rerender({ source: second, syncKey: 'c2' });
    expect(result.current.draft).toEqual({ name: 'C' });
    expect(result.current.dirty).toBe(false);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('dirty-черновик не принимает source, а reset возвращает к последнему source', () => {
    const first: Draft = { name: 'A' };
    const second: Draft = { name: 'C' };
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result, rerender } = renderHook(
      ({ source }: { source: Draft }) =>
        useSectionDraft({ source, syncKey: 'c1', save, autoSaveMs: 0 }),
      { initialProps: { source: first }, wrapper: registryWrapper() },
    );

    act(() => result.current.setPatch({ name: 'B' }));
    rerender({ source: second });
    // Пока черновик dirty, серверный снимок его не перетирает.
    expect(result.current.draft).toEqual({ name: 'B' });

    act(() => result.current.reset());
    expect(result.current.draft).toEqual({ name: 'C' });
    expect(result.current.dirty).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('useSectionDraft: dirty, setDraft, setPatch, flush, reset', () => {
  it('setPatch и setDraft копят черновик, flush отдаёт его в save и очищает dirty', () => {
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result } = renderDraft(save, {
      source: { name: 'A', rank: 'Novice' },
    });

    act(() => result.current.setPatch({ rank: 'Veteran' }));
    expect(result.current.draft).toEqual({ name: 'A', rank: 'Veteran' });
    expect(result.current.dirty).toBe(true);

    act(() => result.current.setDraft((prev) => ({ ...prev, name: 'B' })));
    expect(result.current.draft).toEqual({ name: 'B', rank: 'Veteran' });

    let ok = false;
    act(() => {
      ok = result.current.flush();
    });
    expect(ok).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ name: 'B', rank: 'Veteran' });
    expect(result.current.dirty).toBe(false);

    // Повторный flush чистого черновика save не дёргает.
    act(() => {
      result.current.flush();
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('reset возвращает черновик к source и не вызывает save', () => {
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result } = renderDraft(save);

    act(() => result.current.setDraft({ name: 'B' }));
    act(() => result.current.reset());
    expect(result.current.draft).toEqual({ name: 'A' });
    expect(result.current.dirty).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('save → void очищает dirty', () => {
    const save = vi.fn<(draft: Draft) => void>();
    const { result } = renderDraft(save);

    act(() => result.current.setDraft({ name: 'B' }));
    act(() => {
      result.current.flush();
    });
    expect(save).toHaveBeenCalledWith({ name: 'B' });
    expect(result.current.dirty).toBe(false);
  });

  it('save → false оставляет dirty и возвращает false, следующий flush повторяет запись', () => {
    const save = vi.fn<(draft: Draft) => boolean | void>(() => false);
    const { result } = renderDraft(save);

    act(() => result.current.setDraft({ name: 'B' }));
    let ok = true;
    act(() => {
      ok = result.current.flush();
    });
    expect(ok).toBe(false);
    expect(result.current.dirty).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);

    save.mockReturnValue(true);
    act(() => {
      ok = result.current.flush();
    });
    expect(ok).toBe(true);
    expect(result.current.dirty).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('пустой Add: setDraft с пустой строкой → flush вызывает save и очищает dirty; reset убирает строку', () => {
    const source = [{ id: 'rope', name: 'Rope' }];
    const save = vi.fn<(draft: { id: string; name: string }[]) => void>();
    const { result } = renderHook(
      () => useSectionDraft({ source, syncKey: 'c1', save, autoSaveMs: 0 }),
      { wrapper: registryWrapper() },
    );

    act(() =>
      result.current.setDraft((prev) => [...prev, { id: 'new', name: '' }]),
    );
    expect(result.current.dirty).toBe(true);

    let ok = false;
    act(() => {
      ok = result.current.flush();
    });
    expect(ok).toBe(true);
    expect(save).toHaveBeenCalledWith([
      { id: 'rope', name: 'Rope' },
      { id: 'new', name: '' },
    ]);
    expect(result.current.dirty).toBe(false);

    act(() =>
      result.current.setDraft((prev) => [...prev, { id: 'once', name: '' }]),
    );
    act(() => result.current.reset());
    expect(result.current.draft).toEqual([{ id: 'rope', name: 'Rope' }]);
    expect(result.current.dirty).toBe(false);
  });
});

describe('useSectionDraft: пауза автосохранения', () => {
  it('серия правок сохраняется один раз после паузы autoSaveMs', () => {
    fakeTimers();
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result } = renderDraft(save, { autoSaveMs: 50 });

    act(() => result.current.setDraft({ name: 'B' }));
    act(() => {
      vi.advanceTimersByTime(30);
    });
    act(() => result.current.setDraft({ name: 'C' }));
    act(() => {
      vi.advanceTimersByTime(30);
    });
    expect(save).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ name: 'C' });
    expect(result.current.dirty).toBe(false);
  });

  it('autoSaveMs: 0 не запускает таймер — сохраняет только flush', () => {
    fakeTimers();
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result } = renderDraft(save);

    act(() => result.current.setDraft({ name: 'B' }));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(save).not.toHaveBeenCalled();

    act(() => {
      result.current.flush();
    });
    expect(save).toHaveBeenCalledWith({ name: 'B' });
  });

  it('save → false по таймеру оставляет dirty для следующей попытки', () => {
    fakeTimers();
    const save = vi.fn<(draft: Draft) => boolean | void>(() => false);
    const { result } = renderDraft(save, { autoSaveMs: 50 });

    act(() => result.current.setDraft({ name: 'B' }));
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.dirty).toBe(true);

    save.mockReturnValue(undefined);
    act(() => {
      result.current.flush();
    });
    expect(result.current.dirty).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('размонтирование снимает отложенный таймер', () => {
    fakeTimers();
    const save = vi.fn<(draft: Draft) => boolean | void>();
    const { result, unmount } = renderDraft(save, { autoSaveMs: 50 });

    act(() => result.current.setDraft({ name: 'B' }));
    unmount();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(save).not.toHaveBeenCalled();
  });
});
