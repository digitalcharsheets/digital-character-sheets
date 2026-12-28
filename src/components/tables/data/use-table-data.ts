'use client';

import {
  PARTY_TOPICS,
  partyEventsPath,
  resolveTableTab,
  type PartyDetailView,
  type PartyRosterView,
  type PartySessionView,
  type TableTab,
} from '@/lib/parties/shared';

import { useTableResource, type TableResource } from './use-table-resource';

/**
 * ─── LANDMARK: TABLE DATA ────────────────────────────────────────────────
 * Данные, которые страница стола грузит сама: карточка с составом и грантами,
 * ростер и журнал. Заметки, раздатки и именные приглашения остаются ресурсами
 * своих панелей: они живут только внутри вкладки/диалога и не нужны шапке.
 *
 * Ростер поднят сюда, потому что те же имена листов нужны карточке «Что видит
 * мастер»; отдельный GET `/characters` в панели был бы копией этого запроса.
 * Вкладка разрешается здесь же: от роли и настроек зависит, какие ресурсы
 * вообще имеет смысл опрашивать.
 */

export type PartyDetailResponse = PartyDetailView & { success: boolean };
export type TableRosterResponse = PartyRosterView & { success: boolean };

export interface TableJournalResponse {
  sessions: PartySessionView[];
}

export interface TableData {
  detail: TableResource<PartyDetailResponse>;
  journal: TableResource<TableJournalResponse>;
  roster: TableResource<TableRosterResponse>;
  /** Вкладка с учётом роли и настроек: с ней сверяется адрес. */
  activeTab: TableTab;
  /** Перечитать карточку и ростер после мутации состава/грантов. */
  reloadTableData: () => void;
}

export function useTableData(
  tableId: string,
  tab: TableTab,
  detailEnabled: boolean,
): TableData {
  // Карточку до входа в аккаунт не запрашиваем, а журнал и ростер включаются
  // только выбранной вкладкой: лишний запрос в чужую вкладку не нужен.
  const detail = useTableResource<PartyDetailResponse>(
    `/api/parties/${encodeURIComponent(tableId)}`,
    detailEnabled && Boolean(tableId),
    4_000,
    {
      streamUrl: partyEventsPath(tableId),
      topics: [PARTY_TOPICS.meta, PARTY_TOPICS.journal],
    },
  );

  const activeTab = resolveTableTab(
    tab,
    detail.data?.party.role === 'gm',
    detail.data?.party.settings,
  );
  const canSeeJournal =
    !detail.data ||
    detail.data.party.role === 'gm' ||
    detail.data.party.settings.playersSeeJournal;

  const journal = useTableResource<TableJournalResponse>(
    `/api/parties/${tableId}/journal`,
    Boolean(tableId) && activeTab === 'overview' && canSeeJournal,
    4_000,
    {
      streamUrl: partyEventsPath(tableId),
      topics: [PARTY_TOPICS.journal],
    },
  );

  const roster = useTableResource<TableRosterResponse>(
    `/api/parties/${tableId}/characters`,
    Boolean(tableId) &&
      (activeTab === 'overview' || activeTab === 'characters'),
    4_000,
    {
      streamUrl: partyEventsPath(tableId),
      topics: [PARTY_TOPICS.roster],
    },
  );

  const reloadTableData = () => {
    detail.reload();
    roster.reload();
  };

  return { detail, journal, roster, activeTab, reloadTableData };
}
