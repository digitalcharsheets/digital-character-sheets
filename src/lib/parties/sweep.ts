import type { PartyRecordV1 } from './record';
import { listPartyRecords, updateParty } from './store';

/**
 * ─── LANDMARK: PARTY SWEEP ────────────────────────────────────────────────
 * Идемпотентная уборка `data/parties` на старте: просроченный инвайт живёт в
 * `party.json` до перевыпуска, а старт — единственная точка, где его можно
 * снять, не дожидаясь запроса. Висячие гранты отсекает нормализация записи
 * при каждом чтении/записи, поэтому здесь их нет.
 *
 * Шаг не бросает наружу: сервер должен подняться с частично битым data-dir,
 * а проблемы попадают в отчёт и лог. Версия стола не двигается
 * (`keepRevision`): уборка — не активность партии.
 */

export interface PartySweepReport {
  parties: number;
  /** Истёкшие инвайты, снятые с записи. */
  expiredInvites: number;
  issues: string[];
}

export async function sweepPartyRecords(
  nowMs: number = Date.now(),
): Promise<PartySweepReport> {
  const report: PartySweepReport = {
    parties: 0,
    expiredInvites: 0,
    issues: [],
  };

  let parties: PartyRecordV1[] = [];
  try {
    parties = await listPartyRecords();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report.issues.push(`party list failed: ${message}`);
    return report;
  }
  report.parties = parties.length;

  for (const party of parties) {
    // Висячие гранты/членства снимает уже `normalizePartyRecord` при чтении
    // и записи (грант с неизвестным `memberId` просто не попадает в запись),
    // поэтому на старте остаётся то, что нормализация сохраняет: истёкший
    // инвайт, который иначе живёт в `party.json` до перевыпуска.
    if (party.invite === null || Date.parse(party.invite.expiresAt) > nowMs) {
      continue;
    }

    try {
      await updateParty(party.id, (current) => ({ ...current, invite: null }), {
        locked: true,
        keepRevision: true,
      });
      report.expiredInvites += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report.issues.push(`party ${party.id}: ${message}`);
    }
  }

  return report;
}
