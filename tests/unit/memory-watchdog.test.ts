import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startMemoryWatchdog } from '@/lib/memory-watchdog';

/**
 * Watchdog памяти только логирует: выше порога — одна строка с rss/heapUsed,
 * повтор не чаще раза в 15 минут. Таймер подменяем фейковыми, реальный RSS
 * тестового процесса заведомо больше 1 MiB.
 */

const WATCHDOG_KEY = Symbol.for('dcs.memory.watchdog');
const CHECK_MS = 5 * 60 * 1000;
const COOLDOWN_MS = 15 * 60 * 1000;
const SAVED_THRESHOLD = process.env.DCS_MEMORY_WARN_BYTES;

function resetWatchdog(): void {
  delete (globalThis as Record<symbol, unknown>)[WATCHDOG_KEY];
}

describe('watchdog памяти', () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetWatchdog();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00.000Z'));
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    resetWatchdog();
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (SAVED_THRESHOLD === undefined) {
      delete process.env.DCS_MEMORY_WARN_BYTES;
    } else {
      process.env.DCS_MEMORY_WARN_BYTES = SAVED_THRESHOLD;
    }
  });

  it('логирует превышение порога и соблюдает паузу между строками', () => {
    process.env.DCS_MEMORY_WARN_BYTES = '1048576';
    startMemoryWatchdog();

    vi.advanceTimersByTime(CHECK_MS);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(
      /^\[dcs\] memory: rss=\d+MiB heapUsed=\d+MiB threshold=1MiB$/,
    );

    vi.advanceTimersByTime(CHECK_MS);
    expect(warn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(COOLDOWN_MS);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('молчит, пока RSS ниже порога', () => {
    process.env.DCS_MEMORY_WARN_BYTES = String(1024 ** 4);
    startMemoryWatchdog();

    vi.advanceTimersByTime(CHECK_MS * 4);

    expect(warn).not.toHaveBeenCalled();
  });

  it('повторный запуск не создаёт второй таймер', () => {
    process.env.DCS_MEMORY_WARN_BYTES = '1048576';
    startMemoryWatchdog();
    startMemoryWatchdog();

    vi.advanceTimersByTime(CHECK_MS);

    expect(warn).toHaveBeenCalledTimes(1);
  });
});
