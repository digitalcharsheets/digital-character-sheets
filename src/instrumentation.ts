/**
 * ─── LANDMARK: NEXT.JS INSTRUMENTATION ──────────────────────────────────────
 * Точка входа Next.js для обоих серверных рантаймов: `register()` вызывается
 * один раз при старте процесса (dev и production). Вся реальная работа —
 * preflight данных, обслуживание, суточный таймер, mail worker, memory
 * watchdog и TOTP-проверка — живёт в `./instrumentation-node` и выполняется
 * только в Node.js.
 *
 * Почему Node-only логика вынесена из этого файла: Turbopack компилирует
 * `instrumentation.ts` и для Edge, и включает в Edge-граф модули, на которые
 * ссылаются динамические импорты из функций верхнего уровня, даже если их
 * вызовы недостижимы после проверки `NEXT_RUNTIME`. Проверка Node API
 * срабатывает и на недостижимом коде самого `instrumentation.ts` (`process.*`).
 * Поэтому здесь остаётся только выбор рантайма, а `./instrumentation-node`
 * импортируется прямо в Node-ветке: в Edge-сборке Turbopack сворачивает
 * условие и не спускается в Node-only модуль.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { registerNode } = await import('./instrumentation-node');
  await registerNode();
}
