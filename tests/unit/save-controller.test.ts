import { describe, expect, it, vi } from 'vitest';

import {
  createSaveController,
  saveManually,
  type SaveAdapter,
  type SaveResult,
  type SaveStatus,
} from '@/lib/storage/client';

type SaveRequest = Parameters<SaveAdapter<Doc>['save']>[0];

/**
 * Движок клиентского сохранения: три политики, статусы и версия. Транспорт
 * подменяется адаптером, таймеры — управляемыми функциями, поэтому тест не
 * зависит от реального времени и сети.
 */

interface Doc {
  id: string;
  title: string;
  rev: number;
}

function timers() {
  let nextId = 1;
  const queue = new Map<number, () => void>();
  return {
    setTimeoutFn: ((fn: () => void) => {
      const id = nextId++;
      queue.set(id, fn);
      return id as unknown as ReturnType<typeof setTimeout>;
    }) as unknown as typeof setTimeout,
    clearTimeoutFn: ((id: ReturnType<typeof setTimeout>) => {
      queue.delete(id as unknown as number);
    }) as typeof clearTimeout,
    pending: () => queue.size,
    fire() {
      const entries = [...queue.values()];
      queue.clear();
      for (const fn of entries) fn();
    },
  };
}

function adapter(
  result: SaveResult | ((request: SaveRequest) => Promise<SaveResult>),
) {
  const calls: SaveRequest[] = [];
  return {
    calls,
    save: vi.fn(async (request: SaveRequest) => {
      calls.push(request);
      return typeof result === 'function' ? result(request) : result;
    }),
  };
}

describe('manual policy', () => {
  it('сохраняет только по saveNow и ставит If-Match из версии', async () => {
    const sends = adapter({ status: 200, rev: 2 });
    const statuses: SaveStatus[] = [];
    const controller = createSaveController<Doc>({
      id: 'd_1',
      policy: 'manual',
      initial: { id: 'd_1', title: 'old', rev: 1 },
      adapter: sends,
      onStatus: (status) => statuses.push(status),
    });
    expect(controller.status).toBe('clean');
    controller.markDirty({ title: 'new' });
    expect(controller.status).toBe('dirty');
    expect(sends.save).not.toHaveBeenCalled();

    const ok = await controller.saveNow();
    expect(ok).toBe(true);
    expect(sends.calls).toHaveLength(1);
    expect(sends.calls[0].ifMatch).toBe('"1"');
    expect(sends.calls[0].data.title).toBe('new');
    expect(controller.status).toBe('saved');
    expect(controller.dirty).toBe(false);
    expect(statuses).toContain('dirty');
    expect(statuses).toContain('saving');
  });

  it('конфликт и ошибка не считаются сохранением', async () => {
    const conflict = createSaveController<Doc>({
      id: 'd',
      policy: 'manual',
      initial: { id: 'd', title: 'a', rev: 3 },
      adapter: adapter({ status: 409, conflict: true }),
    });
    const onConflict = vi.fn();
    const failing = createSaveController<Doc>({
      id: 'd',
      policy: 'manual',
      initial: { id: 'd', title: 'a', rev: 3 },
      adapter: adapter({ status: 500 }),
      onConflict,
      onError: vi.fn(),
    });
    conflict.markDirty({ title: 'b' });
    failing.markDirty({ title: 'b' });
    expect(await conflict.saveNow()).toBe(false);
    expect(await failing.saveNow()).toBe(false);
    expect(conflict.status).toBe('conflict');
    expect(failing.status).toBe('error');
    expect(conflict.dirty).toBe(true);
  });
});

describe('autosave policy', () => {
  it('ставит таймер на правку и шлёт keepalive', async () => {
    const clock = timers();
    const sends = adapter({ status: 200, rev: 2 });
    const controller = createSaveController<Doc>({
      id: 's',
      policy: 'autosave',
      initial: { id: 's', title: 'a', rev: 1 },
      adapter: sends,
      autosaveMs: 1000,
      ...clock,
    });
    controller.markDirty({ title: 'b' });
    expect(clock.pending()).toBe(1);
    clock.fire();
    await vi.waitFor(() => expect(controller.status).toBe('saved'));
    expect(sends.calls[0].keepalive).toBe(true);
    expect(controller.getData()?.title).toBe('b');
    expect(clock.pending()).toBe(0);
  });

  it('правка во время запроса даёт ещё один заход', async () => {
    const clock = timers();
    let release!: (result: SaveResult) => void;
    const sends = adapter(
      () =>
        new Promise<SaveResult>((resolve) => {
          release = resolve;
        }),
    );
    const controller = createSaveController<Doc>({
      id: 's',
      policy: 'autosave',
      initial: { id: 's', title: 'a', rev: 1 },
      adapter: sends,
      ...clock,
    });
    controller.markDirty({ title: 'b' });
    const first = controller.saveNow();
    expect(controller.status).toBe('saving');
    controller.markDirty({ title: 'c' });
    release({ status: 200, rev: 2 });
    await first;
    await vi.waitFor(() => expect(sends.calls.length).toBe(2));
    release({ status: 200, rev: 3 });
    await vi.waitFor(() => expect(controller.status).toBe('saved'));
    expect(sends.calls[1].data.title).toBe('c');
    expect(sends.calls[1].ifMatch).toBe('"2"');
  });

  it('reset сбрасывает черновик, версию и таймер', async () => {
    const clock = timers();
    const controller = createSaveController<Doc>({
      id: 's',
      policy: 'autosave',
      initial: { id: 's', title: 'a', rev: 1 },
      adapter: adapter({ status: 200 }),
      ...clock,
    });
    controller.markDirty({ title: 'b' });
    controller.reset({ id: 's', title: 'server', rev: 4 });
    expect(controller.status).toBe('clean');
    expect(controller.getData()).toEqual({ id: 's', title: 'server', rev: 4 });
    expect(clock.pending()).toBe(0);
  });
});

describe('saveManually', () => {
  it('правка документа шлёт If-Match из версии и отдаёт результат', async () => {
    const sends = adapter({ status: 200 });
    const ok = await saveManually<Doc>({
      id: 'd_7',
      payload: { title: 'new' },
      rev: 7,
      adapter: sends,
    });
    expect(ok).toBe(true);
    expect(sends.calls[0].ifMatch).toBe('"7"');
    expect(sends.calls[0].data.title).toBe('new');
  });

  it('создание без версии уходит с "*"', async () => {
    const sends = adapter({ status: 201 });
    await saveManually<Doc>({
      id: 'new',
      payload: { title: 'created' },
      adapter: sends,
    });
    expect(sends.calls[0].ifMatch).toBe('*');
  });
});

describe('queue policy', () => {
  it('склеивает правки и отдаёт реальный статус', async () => {
    const sends = adapter({ status: 200, rev: 5 });
    const controller = createSaveController<Doc>({
      id: 'q',
      policy: 'queue',
      initial: { id: 'q', title: 'a', rev: 4 },
      adapter: sends,
      settleMs: 10,
    });
    controller.markDirty({ title: 'b' });
    controller.markDirty({ title: 'c' });
    expect(controller.status).toBe('dirty');
    expect(await controller.saveNow()).toBe(true);
    expect(sends.calls).toHaveLength(1);
    expect(sends.calls[0].data.title).toBe('c');
  });
});
