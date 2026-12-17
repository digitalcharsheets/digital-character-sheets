import type { PartyRole } from '@/lib/parties/shared';

export type DashboardTableFilter = 'all' | 'gm' | 'player';

export interface DashboardTableSelection<T extends { role: PartyRole }> {
  cards: T[];
  /** На вкладке «Веду» и «Все» есть куда создать стол. */
  showCreate: boolean;
  /** На вкладке «Играю» и «Все» есть куда вступить по коду. */
  showJoin: boolean;
}

/**
 * ─── LANDMARK: DASHBOARD TABLE SELECTION ────────────────────────────────────
 * На главной у каждой вкладки ровно три ячейки: карточки последних столов и
 * одна-две плитки действий. «Все» показывает один последний стол и обе плитки,
 * «Веду» — два последних своих и создание, «Играю» — два последних чужих и
 * присоединение. Остальное уходит в «Все столы».
 *
 * Порядок столов — входной: его уже отсортировал список (свежие сверху), а
 * функция только режет выборку, чтобы экран и тест проверяли одно правило.
 */
export function selectDashboardTables<T extends { role: PartyRole }>(
  parties: readonly T[],
  filter: DashboardTableFilter,
): DashboardTableSelection<T> {
  const matching =
    filter === 'all'
      ? parties
      : parties.filter((party) => party.role === filter);
  return {
    cards: matching.slice(0, filter === 'all' ? 1 : 2),
    showCreate: filter !== 'player',
    showJoin: filter !== 'gm',
  };
}
