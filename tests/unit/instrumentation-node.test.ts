import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * ─── LANDMARK: NODE INSTRUMENTATION STARTUP ────────────────────────────────
 * `src/instrumentation-node.ts` — Node-only часть `register()`: валидация
 * окружения, TOTP-проверка, startup maintenance, mail worker, memory watchdog
 * и суточный таймер обслуживания. Тяжёлые шаги замоканы: проверяется порядок
 * запуска и то, что суточный такт действительно зовёт все уборки.
 */
const mocks = vi.hoisted(() => ({
  validateRuntimeEnv: vi.fn(),
  startHttpRequestLogging: vi.fn(),
  validateTotpKeyConfig: vi.fn(),
  runStartupMaintenance: vi.fn(async () => ({})),
  startMailWorker: vi.fn(),
  startMemoryWatchdog: vi.fn(),
  cleanupExpiredTrash: vi.fn(async () => ({})),
  pruneErasedConsents: vi.fn(async () => 0),
  pruneEmailTokens: vi.fn(async () => 0),
  cleanupMailStorage: vi.fn(async () => ({})),
  sweepPartyRecords: vi.fn(async () => ({
    expiredInvites: 0,
    prunedNamedInvites: 0,
    issues: [],
  })),
  pruneExpiredQuarantine: vi.fn(async () => ({ removed: 0, errors: [] })),
}));

vi.mock('@/lib/env', () => ({
  validateRuntimeEnv: mocks.validateRuntimeEnv,
  resolveEdgeMode: () => 'local',
}));
vi.mock('@/lib/http-request-log', () => ({
  startHttpRequestLogging: mocks.startHttpRequestLogging,
}));
vi.mock('@/lib/security/totp', () => ({
  validateTotpKeyConfig: mocks.validateTotpKeyConfig,
}));
vi.mock('@/lib/startup', () => ({
  runStartupMaintenance: mocks.runStartupMaintenance,
}));
vi.mock('@/lib/mail/worker', () => ({
  startMailWorker: mocks.startMailWorker,
}));
vi.mock('@/lib/memory-watchdog', () => ({
  startMemoryWatchdog: mocks.startMemoryWatchdog,
}));
vi.mock('@/lib/trash', () => ({
  cleanupExpiredTrash: mocks.cleanupExpiredTrash,
}));
vi.mock('@/lib/legal/consents', () => ({
  pruneErasedConsents: mocks.pruneErasedConsents,
}));
vi.mock('@/lib/mail/tokens', () => ({
  pruneEmailTokens: mocks.pruneEmailTokens,
}));
vi.mock('@/lib/mail/outbox', () => ({
  cleanupMailStorage: mocks.cleanupMailStorage,
}));
vi.mock('@/lib/parties/sweep', () => ({
  sweepPartyRecords: mocks.sweepPartyRecords,
}));
vi.mock('@/lib/character-quarantine', () => ({
  pruneExpiredQuarantine: mocks.pruneExpiredQuarantine,
}));

const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockClear();
  vi.resetModules();
  delete process.env.NEXT_RUNTIME;
  delete process.env.DCS_LAN;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete process.env.NEXT_RUNTIME;
  delete process.env.DCS_LAN;
});

async function runRegister(): Promise<void> {
  vi.stubEnv('NEXT_RUNTIME', 'nodejs');
  const { register } = await import('@/instrumentation');
  await register();
}

describe('registerNode(): startup и суточный таймер', () => {
  it('запускает проверки и сервисы в порядке зависимостей', async () => {
    const intervalSpy = vi.spyOn(globalThis, 'setInterval');
    try {
      await runRegister();

      // Окружение проверяется до файловых операций, журнал запросов ставится
      // сразу после него; TOTP — тоже на старте; worker и watchdog — после
      // startup; таймер — последним шагом.
      const order = [
        mocks.validateRuntimeEnv,
        mocks.startHttpRequestLogging,
        mocks.validateTotpKeyConfig,
        mocks.runStartupMaintenance,
        mocks.startMailWorker,
        mocks.startMemoryWatchdog,
      ].map((mock) => mock.mock.invocationCallOrder[0]);
      expect(order).toEqual([...order].sort((a, b) => a - b));
      for (const mock of [
        mocks.validateRuntimeEnv,
        mocks.startHttpRequestLogging,
        mocks.validateTotpKeyConfig,
        mocks.runStartupMaintenance,
        mocks.startMailWorker,
        mocks.startMemoryWatchdog,
      ]) {
        expect(mock).toHaveBeenCalledTimes(1);
      }
      expect(intervalSpy).toHaveBeenCalledTimes(1);
      expect(intervalSpy.mock.calls[0][1]).toBe(DAY_MS);
    } finally {
      clearIntervals(intervalSpy);
    }
  });

  it('суточный такт запускает все уборки обслуживания', async () => {
    const intervalSpy = vi.spyOn(globalThis, 'setInterval');
    try {
      await runRegister();
      const sweep = intervalSpy.mock.calls[0][0] as () => void;
      expect(typeof sweep).toBe('function');

      sweep();

      await vi.waitFor(() => {
        expect(mocks.cleanupExpiredTrash).toHaveBeenCalledWith({ force: true });
        expect(mocks.pruneErasedConsents).toHaveBeenCalledTimes(1);
        expect(mocks.pruneEmailTokens).toHaveBeenCalledTimes(1);
        expect(mocks.cleanupMailStorage).toHaveBeenCalledTimes(1);
        expect(mocks.sweepPartyRecords).toHaveBeenCalledTimes(1);
        expect(mocks.pruneExpiredQuarantine).toHaveBeenCalledTimes(1);
      });
    } finally {
      clearIntervals(intervalSpy);
    }
  });
});

/** Убирает поставленные `registerNode()` таймеры, чтобы они не жили после теста. */
function clearIntervals(spy: ReturnType<typeof vi.spyOn>): void {
  for (const result of spy.mock.results) {
    if (result.type === 'return') {
      clearInterval(result.value as ReturnType<typeof setInterval>);
    }
  }
  spy.mockRestore();
}
