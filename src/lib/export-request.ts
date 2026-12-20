/**
 * Общий запрос JSON-экспорта: клиентские места («Backup All» и экспорт стола)
 * одинаково различают истёкшую сессию и сетевую/серверную ошибку, иначе один
 * и тот же тост повторяется в двух компонентах и разъезжается по смыслу.
 */

import { logFailure } from './log';

export type ExportRequestFailure = 'unauthorized' | 'failed';

export type ExportRequestResult =
  { ok: true; data: unknown } | { ok: false; reason: ExportRequestFailure };

export async function requestExportJson(
  url: string,
): Promise<ExportRequestResult> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        reason?: string;
      } | null;
      const sessionExpired =
        response.status === 401 || body?.reason === 'unauthorized';
      return { ok: false, reason: sessionExpired ? 'unauthorized' : 'failed' };
    }
    return { ok: true, data: await response.json() };
  } catch (error) {
    logFailure('client.export.request.failed', error);
    return { ok: false, reason: 'failed' };
  }
}
