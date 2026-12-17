import { describe, expect, it } from 'vitest';

import {
  selectDashboardTables,
  type DashboardTableFilter,
} from '@/components/parties/dashboard-table-selection';

const table = (id: string, role: 'gm' | 'player') => ({ id, role });

const parties = [
  table('gm-1', 'gm'),
  table('player-1', 'player'),
  table('gm-2', 'gm'),
  table('player-2', 'player'),
  table('gm-3', 'gm'),
  table('player-3', 'player'),
];

describe('selectDashboardTables', () => {
  it('«Все» — один последний стол и обе плитки действий', () => {
    const selection = selectDashboardTables(parties, 'all');
    expect(selection.cards.map((party) => party.id)).toEqual(['gm-1']);
    expect(selection.showCreate).toBe(true);
    expect(selection.showJoin).toBe(true);
  });

  it('«Веду» — два последних своих стола и только создание', () => {
    const selection = selectDashboardTables(parties, 'gm');
    expect(selection.cards.map((party) => party.id)).toEqual(['gm-1', 'gm-2']);
    expect(selection.showCreate).toBe(true);
    expect(selection.showJoin).toBe(false);
  });

  it('«Играю» — два последних чужих стола и только присоединение', () => {
    const selection = selectDashboardTables(parties, 'player');
    expect(selection.cards.map((party) => party.id)).toEqual([
      'player-1',
      'player-2',
    ]);
    expect(selection.showCreate).toBe(false);
    expect(selection.showJoin).toBe(true);
  });

  it.each<DashboardTableFilter>(['all', 'gm', 'player'])(
    'пустой список %s не теряет нужные плитки',
    (filter) => {
      const selection = selectDashboardTables([], filter);
      expect(selection.cards).toEqual([]);
      expect(selection.showCreate).toBe(filter !== 'player');
      expect(selection.showJoin).toBe(filter !== 'gm');
    },
  );
});
