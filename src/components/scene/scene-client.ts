import type {
  SceneBackground,
  SceneGridUnit,
  SceneRecord,
  SceneSummaryView,
} from '@/lib/scene';

import type { SceneRosterEntry } from './scene-roster';

/**
 * ─── LANDMARK: SCENE CLIENT ──────────────────────────────────────────────
 * Клиентский слой вкладки «Сцены»: один модуль на сетевые вызовы списка,
 * сцены, порядка, активной сцены, удаления и ростера. Компоненты и
 * хуки не собирают URL и заголовки сами; `If-Match` живёт рядом с PATCH.
 * Ошибки — исключения с кодом ответа; 404 сцены возвращается как `null`.
 */

/**
 * Структурные типы раскладки для клиента сцен: `scene` не может зависеть от
 * `parties` (границы систем), а держать здесь полные серверные типы значило
 * бы нарушить направление зависимостей. Поля совпадают с `PartyChapterRecord`
 * / `PartyLocationRecord` из `@/lib/parties/shared`; библиотека ГМ-а в
 * `components/parties` получает их через этот контракт.
 */
export interface SceneListChapter {
  id: string;
  name: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface SceneListLocation {
  id: string;
  chapterId: string;
  name: string;
  order: number;
  /** Фиксированный холст локации в клетках (party v4, API 1.10). */
  cols: number;
  rows: number;
  grid: { unit: SceneGridUnit; size: number };
  background: SceneBackground;
  /** party v5: локация открыта игрокам (композитная карта без токенов). */
  visibleToPlayers: boolean;
  scenes: Array<{ sceneId: string; x: number; y: number }>;
  createdAt: string;
  updatedAt: string;
}

export interface SceneListData {
  scenes: SceneSummaryView[];
  chapters: SceneListChapter[];
  locations: SceneListLocation[];
  activeSceneId: string | null;
  scenesRev: number;
}

/** Список сцен стола: сцены, активная сцена, ревизия порядка. */
export async function fetchSceneList(partyId: string): Promise<SceneListData> {
  const response = await fetch(`/api/parties/${partyId}/scenes`, {
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`scenes list ${response.status}`);
  const body = (await response.json()) as SceneListData;
  return {
    scenes: body.scenes,
    chapters: body.chapters ?? [],
    locations: body.locations ?? [],
    activeSceneId: body.activeSceneId,
    scenesRev: body.scenesRev,
  };
}

/** Одна сцена; `null` — 404 (удалена или сменился стол). */
export async function fetchSceneRecord(
  partyId: string,
  sceneId: string,
): Promise<SceneRecord | null> {
  const response = await fetch(`/api/parties/${partyId}/scenes/${sceneId}`, {
    cache: 'no-store',
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`scene ${response.status}`);
  const body = (await response.json()) as { scene?: SceneRecord };
  if (!body.scene) throw new Error('scene is empty');
  return body.scene;
}

/** Превью сцены для галереи: мастер получает запись, игрок — allowlist-вид. */
export async function fetchScenePreview(
  partyId: string,
  sceneId: string,
  audience: 'gm' | 'player',
): Promise<Record<string, unknown>> {
  const url =
    audience === 'player'
      ? `/api/parties/${partyId}/scenes/visible/${sceneId}`
      : `/api/parties/${partyId}/scenes/${sceneId}`;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`scene ${response.status}`);
  const body = (await response.json()) as { scene?: Record<string, unknown> };
  if (!body.scene) throw new Error('scene is empty');
  return body.scene;
}

/** Ростер для привязки токенов; `null` — подсказка недоступна. */
export async function fetchRoster(
  partyId: string,
): Promise<SceneRosterEntry[] | null> {
  const response = await fetch(`/api/parties/${partyId}/characters`, {
    cache: 'no-store',
  });
  if (!response.ok) return null;
  const body = (await response.json()) as {
    characters?: SceneRosterEntry[];
  };
  return body.characters ?? null;
}

function normalizeList(body: Partial<SceneListData>): SceneListData {
  return {
    scenes: body.scenes ?? [],
    chapters: body.chapters ?? [],
    locations: body.locations ?? [],
    activeSceneId: body.activeSceneId ?? null,
    scenesRev: body.scenesRev ?? 0,
  };
}

/**
 * Новый порядок сцен (перетаскивание карточек). Сервер возвращает список
 * целиком вместе с `scenesRev`: раскладка и активная сцена не должны
 * разойтись с локальным состоянием после перестановки.
 */
export async function reorderScenesRequest(
  partyId: string,
  ids: string[],
): Promise<SceneListData> {
  const response = await fetch(`/api/parties/${partyId}/scenes/order`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  if (!response.ok) throw new Error(`scenes order ${response.status}`);
  return normalizeList((await response.json()) as Partial<SceneListData>);
}

/** Состояние активной сцены и ревизия после удаления/переключения. */
export interface SceneActiveState {
  activeSceneId: string | null;
  scenesRev: number;
}

function activeStateOf(body: {
  activeSceneId?: string | null;
  scenesRev?: number;
}): SceneActiveState {
  return {
    activeSceneId: body.activeSceneId ?? null,
    scenesRev: body.scenesRev ?? 0,
  };
}

/** Удаление сцены. */
export async function deleteSceneRequest(
  partyId: string,
  sceneId: string,
): Promise<SceneActiveState> {
  const response = await fetch(`/api/parties/${partyId}/scenes/${sceneId}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error(`delete scene ${response.status}`);
  return activeStateOf(
    (await response.json()) as {
      activeSceneId?: string | null;
      scenesRev?: number;
    },
  );
}

/** Сделать сцену активной на экране; возвращает новую ревизию раскладки. */
export async function setActiveSceneRequest(
  partyId: string,
  sceneId: string | null,
): Promise<SceneActiveState> {
  const response = await fetch(`/api/parties/${partyId}/active-scene`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sceneId }),
  });
  if (!response.ok) throw new Error(`active scene ${response.status}`);
  return activeStateOf(
    (await response.json()) as {
      activeSceneId?: string | null;
      scenesRev?: number;
    },
  );
}
