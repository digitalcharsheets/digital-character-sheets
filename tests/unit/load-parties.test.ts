import { describe, expect, it } from 'vitest';

import { percentile, RequestMetrics } from '../../scripts/lib/load-metrics.mjs';
import {
  buildPartyTokens,
  partyFixturePlan,
} from '../../scripts/lib/load-parties-fixture.mjs';
import {
  parseChangedTopics,
  PARTY_SCENARIOS,
  resourceMatchesTopics,
  screenResources,
} from '../../scripts/lib/load-parties-scenarios.mjs';
import { createSseParser } from '../../scripts/lib/sse-parser.mjs';

/**
 * ─── LANDMARK: PARTY LOAD CONTRACT ──────────────────────────────────────────
 * Числа эталонного профиля и чистые части нагрузочного клиента. Сам HTTP-
 * прогон требует собранное приложение и проверяется стендом; здесь держим
 * состав fixture, разбор SSE и арифметику измерителя.
 */

describe('эталонный игровой профиль', () => {
  it('100 столов — это 200 игроков, 800 листов, 3000 сцен и 200 экранов', () => {
    const plan = partyFixturePlan({
      tables: 100,
      scenesPerTable: 30,
      activeTables: 20,
    });
    expect(plan).toMatchObject({
      tables: 100,
      scenesPerTable: 30,
      activeTables: 20,
      playersPerTable: 2,
      charactersPerTable: 8,
      tvClients: 100,
      characters: 800,
      grants: 800,
      scenes: 3000,
    });
    expect(plan.accounts).toEqual({ gm: 100, players: 200, total: 300 });
    expect(plan.screens).toEqual({ overview: 100, scenes: 100, total: 200 });
  });

  it('не принимает активных столов больше общего числа и дробные значения', () => {
    expect(() =>
      partyFixturePlan({ tables: 2, scenesPerTable: 30, activeTables: 3 }),
    ).toThrow(/Активных столов/);
    expect(() =>
      partyFixturePlan({ tables: 2, scenesPerTable: 30, activeTables: 1.5 }),
    ).toThrow();
    expect(() =>
      partyFixturePlan({ tables: 0, scenesPerTable: 30, activeTables: 0 }),
    ).toThrow();
  });
});

function roster() {
  return Array.from({ length: 8 }, (_, index) => ({
    kind: 'pc',
    memberId: `m_${index % 2}`,
    characterId: `ch_${index}`,
    characterName: `Персонаж ${index + 1}`,
  }));
}

describe('токены и инициатива активной сцены', () => {
  it('строит восемь связанных PC-токенов с уникальными id и четвертными координатами', () => {
    const result = buildPartyTokens(roster(), {
      seed: 'party:scene',
      grid: { cols: 24, rows: 16, unit: 'm', size: 1 },
    });
    expect(result.tokens).toHaveLength(8);
    expect(
      new Set(result.tokens.map((token: { id: string }) => token.id)).size,
    ).toBe(8);
    for (const token of result.tokens as Array<{
      id: string;
      kind: string;
      x: number;
      y: number;
      characterId: string;
    }>) {
      expect(token.id).toMatch(/^tk_[0-9A-HJKMNP-TV-Z]{10}$/);
      expect(token.kind).toBe('pc');
      expect(token.characterId).toMatch(/^ch_/);
      expect(Number.isInteger(token.x * 4)).toBe(true);
      expect(Number.isInteger(token.y * 4)).toBe(true);
    }
    expect(result.initiative).toMatchObject({
      enabled: true,
      round: 1,
      turnTokenId: result.tokens[0].id,
    });
    expect(result.initiative.entries).toHaveLength(8);
  });

  it('не принимает неполный ростер', () => {
    expect(() =>
      buildPartyTokens(roster().slice(0, 7), {
        seed: 'party:scene',
        grid: { cols: 24, rows: 16, unit: 'm', size: 1 },
      }),
    ).toThrow(/PC-грантов/);
  });
});

describe('SSE-парсер нагрузочного клиента', () => {
  it('собирает событие из кусков и допускает CRLF', () => {
    const events: Array<[string, string]> = [];
    const parse = createSseParser((event: string, data: string) => {
      events.push([event, data]);
    });
    parse('event: ready\r\ndata: {}\r\n\r\nevent: changed\r\n');
    parse('data: {}\r\n\r\n: комментарий\n\n');
    parse('event: ping\ndata: {}\n\n');
    expect(events).toEqual([
      ['ready', '{}'],
      ['changed', '{}'],
      ['ping', '{}'],
    ]);
  });

  it('склеивает несколько data-строк', () => {
    const events: Array<[string, string]> = [];
    const parse = createSseParser((event: string, data: string) => {
      events.push([event, data]);
    });
    parse('data: первая\ndata: вторая\n\n');
    expect(events).toEqual([['message', 'первая\nвторая']]);
  });
});

describe('измеритель партийных сценариев', () => {
  it('304 не считается ошибкой, а 4xx/5xx попадают в non2xx', () => {
    const metrics = new RequestMetrics();
    metrics.record({ kind: 'screen.detail', status: 200, ms: 10, bytes: 100 });
    metrics.record({ kind: 'screen.detail', status: 304, ms: 5, bytes: 0 });
    metrics.record({ kind: 'gm.patch', status: 409, ms: 8, bytes: 20 });
    expect(metrics.non2xx).toBe(1);
    expect(metrics.errors).toBe(0);
    expect(metrics.total).toBe(3);
    expect(metrics.bytes).toBe(120);
    expect(metrics.kindSummary()['screen.detail'].requests).toBe(2);
    expect(metrics.statusCodeStats()['304']).toEqual({ count: 1 });
  });

  it('сетевые ошибки и таймауты не смешиваются с ответами', () => {
    const metrics = new RequestMetrics();
    metrics.recordError({ kind: 'gm.patch', ms: 100, timeout: true });
    metrics.recordError({ kind: 'gm.patch', ms: 50 });
    expect(metrics.errors).toBe(2);
    expect(metrics.timeouts).toBe(1);
    expect(metrics.non2xx).toBe(0);
    expect(metrics.kindSummary()['gm.patch'].requests).toBe(2);
    expect(metrics.latency().p95).toBe(0);
  });

  it('квантиль интерполирует между соседними значениями', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([], 0.95)).toBe(0);
  });
});

it('оба партийных сценария перечислены явно', () => {
  expect(PARTY_SCENARIOS).toEqual(['party-idle', 'party-active']);
});

describe('табличный SSE нагрузочного клиента', () => {
  it('раздаёт темы ресурсам обзора и вкладки сцен', () => {
    const table = { partyId: 'p_AAAAAAAAAA' };
    const overview = screenResources(table, 'overview');
    const scenes = screenResources(table, 'scenes');
    expect(overview.map((resource) => resource.topics)).toEqual([
      ['party.meta', 'party.journal'],
      ['party.roster'],
      ['party.journal'],
      ['party.display'],
    ]);
    expect(scenes.map((resource) => resource.topics)).toEqual([
      ['party.meta', 'party.journal'],
      ['party.scenes'],
      ['party.display'],
    ]);
    expect(
      [...overview, ...scenes].every((resource) => !('intervalMs' in resource)),
    ).toBe(true);
  });

  it('changed без тем будит все ресурсы, с темами — только совпавшие', () => {
    expect(
      parseChangedTopics(
        '{"topics":["party.roster"],"revisions":{"party.roster":2}}',
      ),
    ).toEqual(['party.roster']);
    expect(parseChangedTopics('{}')).toBeNull();
    expect(resourceMatchesTopics(['party.meta'], ['party.roster'])).toBe(false);
    expect(resourceMatchesTopics(['party.meta'], ['party.meta'])).toBe(true);
    expect(resourceMatchesTopics(['party.meta'], null)).toBe(true);
  });
});
