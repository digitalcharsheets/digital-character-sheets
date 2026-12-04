/**
 * Проба обслуживания: `200 ok` — готов; `503 + reason` — ещё идёт;
 * `503` без причины и прочие коды — не «готово» и не повод редиректить.
 */

import { describe, expect, it } from 'vitest';

import { readMaintenanceProbe } from '@/lib/maintenance-probe';

describe('readMaintenanceProbe', () => {
  it('200 со status ok — готово', () => {
    expect(readMaintenanceProbe(200, { status: 'ok' })).toBe('ready');
  });

  it('200 с неожиданным телом — не готово', () => {
    expect(readMaintenanceProbe(200, null)).toBe('unreachable');
    expect(readMaintenanceProbe(200, {})).toBe('unreachable');
    expect(readMaintenanceProbe(200, 'ok')).toBe('unreachable');
  });

  it('503 с reason maintenance — обслуживание', () => {
    expect(readMaintenanceProbe(503, { reason: 'maintenance' })).toBe(
      'maintenance',
    );
  });

  it('503 без причины — degraded, без редиректа', () => {
    expect(readMaintenanceProbe(503, { status: 'degraded' })).toBe('degraded');
    expect(readMaintenanceProbe(503, null)).toBe('degraded');
    expect(readMaintenanceProbe(503, {})).toBe('degraded');
  });

  it('500/404 и мусор — не удалось проверить', () => {
    expect(readMaintenanceProbe(500, { status: 'error' })).toBe('unreachable');
    expect(readMaintenanceProbe(404, null)).toBe('unreachable');
    expect(readMaintenanceProbe(0, null)).toBe('unreachable');
  });
});
