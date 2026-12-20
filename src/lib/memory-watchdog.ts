import { getMemoryWarnBytes } from './env';
import { logFailure, logWarn } from './log';

/**
 * ─── LANDMARK: MEMORY WATCHDOG ─────────────────────────────────────────────
 * Раз в пять минут смотрим на RSS процесса и пишем предупреждение, если он
 * выше `DCS_MEMORY_WARN_BYTES` (по умолчанию 640 MiB). Это только сигнал:
 * watchdog ничего не перезапускает, не сбрасывает кэши и не завершает
 * процесс. Жёсткий предел памяти задаёт cgroup/systemd, а не приложение.
 *
 * Одно предупреждение на `WARN_COOLDOWN_MS`: пока память держится выше порога,
 * лог не должен превращаться в поток строк, но оператор всё равно видит
 * повторный сигнал, если проблема осталась.
 *
 * Таймер `unref` и синглтон в `globalThis`: регистрация из Next dev/HMR не
 * должна создавать второй таймер и держать процесс в тестах/CLI.
 */
const CHECK_INTERVAL_MS = 5 * 60_000;
const WARN_COOLDOWN_MS = 15 * 60_000;

interface MemoryWatchdogState {
  timer: ReturnType<typeof setInterval> | undefined;
  lastWarnedAt: number;
}

const WATCHDOG_KEY = Symbol.for('dcs.memory.watchdog');

function watchdogState(): MemoryWatchdogState | undefined {
  return (globalThis as Record<symbol, unknown>)[WATCHDOG_KEY] as
    MemoryWatchdogState | undefined;
}

function toMiB(bytes: number): number {
  return Math.round(bytes / (1024 * 1024));
}

function checkMemory(threshold: number, state: MemoryWatchdogState): void {
  const usage = process.memoryUsage();
  if (usage.rss <= threshold) return;

  const now = Date.now();
  if (now - state.lastWarnedAt < WARN_COOLDOWN_MS) return;
  state.lastWarnedAt = now;

  const rssMiB = toMiB(usage.rss);
  const heapUsedMiB = toMiB(usage.heapUsed);
  const thresholdMiB = toMiB(threshold);
  logWarn('memory.warning', {
    rssMiB,
    heapUsedMiB,
    thresholdMiB,
    // Текст сохранён для существующих алертов/доков; поля — для фильтрации.
    message: `[dcs] memory: rss=${rssMiB}MiB heapUsed=${heapUsedMiB}MiB threshold=${thresholdMiB}MiB`,
  });
}

/** Запустить watchdog. Повторный вызов (Next dev/HMR) ничего не делает. */
export function startMemoryWatchdog(): void {
  if (watchdogState()) return;

  let threshold: number;
  try {
    threshold = getMemoryWarnBytes();
  } catch (error) {
    logFailure('memory.watchdog.invalid_threshold', error);
    return;
  }

  const state: MemoryWatchdogState = { timer: undefined, lastWarnedAt: 0 };
  const timer = setInterval(
    () => checkMemory(threshold, state),
    CHECK_INTERVAL_MS,
  );
  if (typeof timer.unref === 'function') timer.unref();
  state.timer = timer;
  (globalThis as Record<symbol, unknown>)[WATCHDOG_KEY] = state;
}
