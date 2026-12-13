'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import { useLocalAuth } from '@/context/local-auth-context';
import {
  DEFAULT_TABLE_TAB,
  parseTableTab,
  type PartyDetailView,
  type PartyGrantView,
  type TableTab,
} from '@/lib/parties/shared';
import { currentPathname, loginPath } from '@/lib/routes';

/**
 * ─── LANDMARK: TABLE PAGE ────────────────────────────────────────────────
 * Навигация и доступ экрана стола: вкладка из `?tab=`, одноразовый
 * `session=new`, возврат к входу и производные права роли. Всё это — состояние
 * адреса и сессии, а не данные, поэтому живёт отдельно от `useTableData`.
 */

/**
 * Адрес вкладки без шага истории: вкладки — состояние экрана, поэтому
 * `replaceState` (F5 и deep link сохраняют вкладку, «назад» ведёт на прошлую
 * страницу, а не на прошлую вкладку). `session=new` — одноразовый запрос
 * открыть форму сессии; он живёт в адресе только пока форма открыта.
 */
export function replaceTableUrl(
  tab: TableTab,
  options: { newSession?: boolean } = {},
): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (tab === DEFAULT_TABLE_TAB) url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  if (options.newSession) url.searchParams.set('session', 'new');
  else url.searchParams.delete('session');
  window.history.replaceState(window.history.state, '', url);
}

export interface TablePageState {
  isUserLoading: boolean;
  userId: string | null;
  /** `?welcome=1`: игрок только что вступил по коду. */
  joined: boolean;
  tab: TableTab;
  /** Счётчик, а не флаг: повторный клик по кнопке открывает форму снова. */
  newSessionRequest: number;
  changeTab: (value: string) => void;
  requestNewSession: () => void;
  closeNewSession: (activeTab: TableTab) => void;
}

export function useTablePage(): TablePageState {
  const { user, isUserLoading } = useLocalAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const joined = searchParams.get('welcome') === '1';

  // Вкладка адресуема: `?tab=`. После вступления игроку нужнее всего
  // «привязать свой лист», поэтому без явной вкладки открываем персонажей.
  const [tab, setTab] = useState<TableTab>(() => {
    const explicit = searchParams.get('tab');
    if (explicit) return parseTableTab(explicit);
    if (searchParams.get('session') === 'new') return 'journal';
    return searchParams.get('welcome') === '1' ? 'characters' : 'overview';
  });
  // Одноразовый запрос «открыть форму сессии»: deep link и кнопка в шапке.
  // Счётчик различает повторный клик по кнопке, когда панель уже открыта.
  const [newSessionRequest, setNewSessionRequest] = useState(() =>
    searchParams.get('session') === 'new' ? 1 : 0,
  );
  // Идентификатор, а не объект пользователя: контекст отдаёт новый объект на
  // каждом обновлении, и эффект с `[user]` перезапускался бы, отменяя уже
  // полученный ответ (страница навсегда оставалась в загрузке).
  const userId = user?.uid ?? null;

  useEffect(() => {
    if (!isUserLoading && !userId) {
      router.replace(loginPath(currentPathname()));
    }
  }, [isUserLoading, userId, router]);

  // Вкладка из адреса — единственный источник при возврате: браузерная
  // «назад»/«вперёд» меняет URL, и экран должен показать то, что в нём.
  useEffect(() => {
    const onPopState = () => {
      setTab(
        parseTableTab(new URLSearchParams(window.location.search).get('tab')),
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const changeTab = (value: string) => {
    const next = parseTableTab(value);
    setTab(next);
    setNewSessionRequest(0);
    replaceTableUrl(next);
  };

  /** «Записать сессию» из шапки: журнал + форма новой сессии. */
  const requestNewSession = () => {
    setTab('journal');
    setNewSessionRequest((token) => token + 1);
    replaceTableUrl('journal', { newSession: true });
  };

  /** Форму закрыли (сохранили или отменили) — запрос больше не нужен. */
  const closeNewSession = (activeTab: TableTab) => {
    setNewSessionRequest(0);
    replaceTableUrl(activeTab);
  };

  return {
    isUserLoading,
    userId,
    joined,
    tab,
    newSessionRequest,
    changeTab,
    requestNewSession,
    closeNewSession,
  };
}

/**
 * Недоступная роли вкладка (например, `?tab=notes` у игрока) откатывается на
 * обзор — и в состоянии, и в адресе, иначе F5 снова показал бы пустоту.
 * Эффект отдельный: `useTablePage` не знает про карточку, пока она не пришла.
 */
export function useActiveTabUrlSync(
  tab: TableTab,
  activeTab: TableTab,
  detailReady: boolean,
): void {
  useEffect(() => {
    if (!detailReady || activeTab === tab) return;
    // Только адрес: виджет вкладок уже показывает activeTab, а лишний
    // setState в эффекте дал бы каскадный рендер.
    replaceTableUrl(activeTab);
  }, [detailReady, activeTab, tab]);
}

export interface TableAccess {
  isGm: boolean;
  showHandouts: boolean;
  showJournal: boolean;
  canEdit: boolean;
  canAttach: boolean;
  selfMemberId: string | null;
  /** NPC, принадлежащие самому мастеру: только им он меняет видимость. */
  npcGrants: PartyGrantView[];
}

/**
 * Права экрана выводятся из уже загруженной карточки: роль пришла с сервера,
 * а архивный стол остаётся видимым, но без действий. Отдельная функция, чтобы
 * страница не повторяла условия и чтобы их можно было проверить без рендера.
 */
export function deriveTableAccess(detail: PartyDetailView): TableAccess {
  const { party, members, grants } = detail;
  const isGm = party.role === 'gm';
  const selfMemberId = members.find((member) => member.self)?.id ?? null;
  // Быстрый переключатель — только для NPC, которые принадлежат самому
  // мастеру: чужие NPC-гранты (например, из импорта) ему не подчиняются.
  const npcGrants = isGm
    ? grants.filter(
        (grant) => grant.kind === 'npc' && grant.memberId === selfMemberId,
      )
    : [];

  return {
    isGm,
    showHandouts: isGm || party.settings.playersSeeHandouts,
    showJournal: isGm || party.settings.playersSeeJournal,
    canEdit: isGm && !party.archivedAt,
    canAttach: !isGm && !party.archivedAt,
    selfMemberId,
    npcGrants,
  };
}
