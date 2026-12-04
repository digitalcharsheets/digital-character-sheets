/**
 * ─── LANDMARK: CHARACTERS POLLING ──────────────────────────────────────────
 * Опрос — фолбэк для разных устройств, где `BroadcastChannel` не помогает.
 * Интервал 20 с с разбросом ±20 % укладывается в бюджет «не больше трёх
 * запросов в минуту на видимую вкладку»; ошибки/5xx дают экспоненциальный
 * backoff до 300 с, а `200`/`304` возвращают обычный ритм.
 *
 * Здесь только математика задержки: таймеры и видимость живут в контексте.
 */

const POLL_INTERVAL_MS = 20_000;
const POLL_MAX_BACKOFF_MS = 300_000;
/** Разброс интервала: 0.8…1.2 от базового. */
const POLL_JITTER = 0.2;

/**
 * Задержка перед следующей попыткой. `attempt` — сколько ошибок подряд:
 * 0 → 20 с, 1 → 40 с, 2 → 80 с, 3 → 160 с, 4+ → 300 с. `random` — значение
 * `Math.random()`; в тестах передаётся явно.
 */
export function pollDelay(attempt: number, random: number): number {
  const step = Math.max(0, Math.trunc(attempt));
  const base = Math.min(POLL_INTERVAL_MS * 2 ** step, POLL_MAX_BACKOFF_MS);
  const normalized = Number.isFinite(random)
    ? Math.min(1, Math.max(0, random))
    : 0.5;
  const jitter = 1 - POLL_JITTER + 2 * POLL_JITTER * normalized;
  return Math.round(base * jitter);
}
