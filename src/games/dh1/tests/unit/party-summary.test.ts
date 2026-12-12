import { describe, expect, it } from 'vitest';

import { createDh1Demo } from '@/games/dh1/demo';
import { dh1PartySummary } from '@/games/dh1/party-summary';

/**
 * ─── LANDMARK: DH1 PARTY SUMMARY TESTS ───────────────────────────────────
 * Визитка 1e: родной мир и ранг показываются ключами словаря (а не строками
 * листа), критические раны не исчезают за лимитом бейджей, а усталость не
 * дублируется бейджем поверх собственной плитки.
 */

const critical = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `critical-${index}`,
    name: `Рана ${index + 1}`,
  }));

describe('dh1 partySummary', () => {
  it('родной мир и ранг — ключи словаря', () => {
    const summary = dh1PartySummary(createDh1Demo() as never);

    expect(summary.subtitleParts?.map((fact) => fact.labelKey)).toEqual([
      'dh1.homeWorld',
      'dh1.rank',
    ]);
    expect(summary.subtitleParts?.[0]?.valueKey).toBe('dh1.homeWorldHive');
    expect(summary.subtitleParts?.[1]?.valueKey).toMatch(/^dh1\.rank/);
    expect(JSON.stringify(summary)).not.toContain('"rank":"');
  });

  it('до четырёх критических имён, дальше «+N», без дубля усталости', () => {
    const summary = dh1PartySummary({
      ...createDh1Demo(),
      fatigue1st: { current: 2 },
      criticalConditions: critical(5),
    } as never);

    expect(summary.conditions).toHaveLength(5);
    expect(summary.conditions?.[4]).toMatchObject({
      id: 'critical-overflow',
      value: '+1',
    });
    expect(
      summary.conditions?.some((item) => item.id === 'fatigue'),
      'дубль усталости убран',
    ).toBe(false);
  });
});
