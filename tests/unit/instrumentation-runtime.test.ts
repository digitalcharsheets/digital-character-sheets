import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * ─── LANDMARK: INSTRUMENTATION RUNTIME ROUTING ──────────────────────────────
 * `src/instrumentation.ts` — тонкая обёртка: Node-only startup (preflight,
 * обслуживание, суточный таймер, worker, watchdog) живёт в
 * `./instrumentation-node` и не должен загружаться в Edge-рантайме.
 *
 * Turbopack компилирует `instrumentation.ts` и для Edge, поэтому динамический
 * импорт Node-модуля стоит только в Node-ветке `register()`. Тест фиксирует
 * контракт выбора рантайма: Edge/без `NEXT_RUNTIME` — no-op, Node.js — вызов
 * Node-only startup с ожиданием завершения.
 */
const registerNode = vi.hoisted(() => vi.fn(async () => {}));

vi.mock('@/instrumentation-node', () => ({ registerNode }));

beforeEach(() => {
  registerNode.mockClear();
  vi.resetModules();
  delete process.env.NEXT_RUNTIME;
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete process.env.NEXT_RUNTIME;
});

describe('register(): выбор рантайма', () => {
  it('Edge-рантайм: Node-only startup не загружается и не вызывается', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    const { register } = await import('@/instrumentation');

    await expect(register()).resolves.toBeUndefined();
    expect(registerNode).not.toHaveBeenCalled();
  });

  it('без NEXT_RUNTIME (не Node.js): startup пропускается', async () => {
    const { register } = await import('@/instrumentation');

    await expect(register()).resolves.toBeUndefined();
    expect(registerNode).not.toHaveBeenCalled();
  });

  it('Node.js: register() ждёт завершения Node-only startup', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    let finished = false;
    registerNode.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      finished = true;
    });
    const { register } = await import('@/instrumentation');

    await register();
    expect(registerNode).toHaveBeenCalledTimes(1);
    expect(finished).toBe(true);
  });

  it('Node.js: повторный вызов снова запускает startup', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    const { register } = await import('@/instrumentation');

    await register();
    await register();
    expect(registerNode).toHaveBeenCalledTimes(2);
  });
});
