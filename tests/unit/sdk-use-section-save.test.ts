// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSectionSave } from '@/components/sheets/sheet-save-registry';

import { createRegistryHandle, registryWrapper } from '@tests/support/sdk-dom';

/**
 * `useSectionSave` — агрегатный колбэк секции в общем `saveAll`: регистрируется
 * только при `active`, всегда вызывает актуальный `save` (перерисовка не
 * замораживает старую функцию) и снимает регистрацию при выключении/unmount.
 */
afterEach(() => {
  cleanup();
});

describe('useSectionSave', () => {
  it('регистрируется только при active, использует актуальный callback и снимается при unmount', () => {
    const handle = createRegistryHandle();
    const first = vi.fn<() => void>();
    const second = vi.fn<() => void>();
    const { rerender, unmount } = renderHook(
      ({ active, save }: { active: boolean; save: () => void }) =>
        useSectionSave(active, save),
      {
        initialProps: { active: false, save: first },
        wrapper: registryWrapper(handle),
      },
    );

    // Неактивная секция не попадает в saveAll и в flushDirty.
    act(() => handle.current?.saveAll());
    act(() => handle.current?.flushDirty());
    expect(first).not.toHaveBeenCalled();

    rerender({ active: true, save: first });
    act(() => handle.current?.saveAll());
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();

    // Перерисовка с новым колбэком не оставляет старый в реестре.
    rerender({ active: true, save: second });
    act(() => handle.current?.saveAll());
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    // Выключение active снимает регистрацию; повторное включение — возвращает.
    rerender({ active: false, save: second });
    act(() => handle.current?.saveAll());
    expect(second).toHaveBeenCalledTimes(1);

    rerender({ active: true, save: second });
    act(() => handle.current?.saveAll());
    expect(second).toHaveBeenCalledTimes(2);

    unmount();
    act(() => handle.current?.saveAll());
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('агрегат вызывается ровно один раз за saveAll, даже если active не менялся', () => {
    const handle = createRegistryHandle();
    const save = vi.fn<() => boolean | void>();
    const { rerender } = renderHook(
      ({ active }: { active: boolean }) => useSectionSave(active, save),
      { initialProps: { active: true }, wrapper: registryWrapper(handle) },
    );

    rerender({ active: true });
    act(() => handle.current?.saveAll());
    expect(save).toHaveBeenCalledTimes(1);
  });
});
