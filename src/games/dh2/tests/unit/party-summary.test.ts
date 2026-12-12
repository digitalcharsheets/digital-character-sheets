import { describe, expect, it } from 'vitest';

import { createDh2Demo } from '@/games/dh2/demo';
import { dh2PartySummary } from '@/games/dh2/party-summary';

/**
 * ─── LANDMARK: DH2 PARTY SUMMARY TESTS ───────────────────────────────────
 * Визитка 2e: бэкграунд и роль показываются ключами словаря (а не сырыми
 * id), критические раны не исчезают за лимитом бейджей, а усталость не
 * дублируется бейджем поверх собственной плитки.
 */

const critical = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `critical-${index}`,
    name: `Рана ${index + 1}`,
  }));

describe('dh2 partySummary', () => {
  it('бэкграунд и роль — ключи словаря каталога', () => {
    const summary = dh2PartySummary(createDh2Demo() as never);

    expect(summary.subtitleParts?.map((fact) => fact.valueKey)).toEqual([
      'dh2.catalog.background.adeptus-arbites',
      'dh2.catalog.role.warrior',
    ]);
    expect(summary.subtitleParts?.map((fact) => fact.labelKey)).toEqual([
      'dh2.background',
      'dh2.role',
    ]);
    // Сырой id роли больше не уходит в визитку.
    expect(JSON.stringify(summary)).not.toContain('"role":"warrior"');
  });

  it('до четырёх критических имён, дальше «+N» с полным списком в title', () => {
    const summary = dh2PartySummary({
      ...createDh2Demo(),
      criticalConditions: critical(6),
    } as never);

    expect(summary.conditions).toHaveLength(5);
    expect(summary.conditions?.slice(0, 4).map((item) => item.value)).toEqual([
      'Рана 1',
      'Рана 2',
      'Рана 3',
      'Рана 4',
    ]);
    expect(summary.conditions?.[4]).toMatchObject({
      id: 'critical-overflow',
      value: '+2',
      tone: 'destructive',
    });
    expect(summary.conditions?.[4]?.title).toContain('Рана 6');
  });

  it('усталость только плиткой, без дубля-бейджа', () => {
    const summary = dh2PartySummary({
      ...createDh2Demo(),
      fatigue2nd: { current: 3 },
      criticalConditions: critical(1),
    } as never);

    expect(summary.vitals.find((vital) => vital.id === 'fatigue')?.value).toBe(
      '3',
    );
    expect(
      summary.conditions?.some((item) => item.id === 'fatigue'),
      'дубль усталости убран',
    ).toBe(false);
    expect(summary.conditions).toHaveLength(1);
  });
});
