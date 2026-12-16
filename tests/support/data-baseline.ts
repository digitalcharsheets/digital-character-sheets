/**
 * Общие типы и чтение отчёта startup-preflight для тестов data baseline:
 * `assertDataBaseline` бросает `DataBaselineError`, а тестам нужен сам отчёт
 * без исключения. Вынесено, чтобы baseline/preflight тесты не дублировали
 * один и тот же адаптер.
 */

import {
  assertDataBaseline,
  DataBaselineError,
} from '@/lib/data-baseline/preflight';

export type DataBaselineReport = Awaited<ReturnType<typeof assertDataBaseline>>;
export type DataBaselineViolation = DataBaselineReport['violations'][number];

/** Отчёт preflight без исключения (см. `assertDataBaseline`). */
export async function preflightReport(
  options: Parameters<typeof assertDataBaseline>[0] = {},
): Promise<DataBaselineReport> {
  try {
    return await assertDataBaseline(options);
  } catch (error) {
    if (error instanceof DataBaselineError) return error.report;
    throw error;
  }
}
