import {
  sceneIfMatch,
  type SceneRecord,
  type SceneSummaryView,
} from '@/lib/scene';

import type { SceneRosterEntry } from './scene-roster';

/**
 * ─── LANDMARK: SCENE CLIENT ──────────────────────────────────────────────
 * Клиентский слой вкладки «Сцены»: один модуль на сетевые вызовы списка,
 * сцены, папки, порядка, активной сцены, удаления и ростера. Компоненты и
 * хуки не собирают URL и заголовки сами; `If-Match` живёт рядом с PATCH.
 * Ошибки — исключения с кодом ответа; 404 сцены возвращается как `null`.
 */

export interface SceneListData {
  scenes: SceneSummaryView[];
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

/** Новая сцена; папка не входит в POST и сохраняется отдельным PATCH. */
export async function createSceneRequest(
  partyId: string,
  name: string,
): Promise<SceneRecord> {
  const response = await fetch(`/api/parties/${partyId}/scenes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!response.ok) throw new Error(`create scene ${response.status}`);
  const body = (await response.json()) as { scene?: SceneRecord };
  if (!body.scene) throw new Error('create scene: empty response');
  return body.scene;
}

/** PATCH сцены (папка) с `If-Match`; возвращает сохранённую сцену или null. */
export async function patchSceneFolder(
  partyId: string,
  sceneId: string,
  rev: number,
  folder: string | undefined,
): Promise<SceneRecord | null> {
  const response = await fetch(`/api/parties/${partyId}/scenes/${sceneId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'If-Match': sceneIfMatch(rev),
    },
    body: JSON.stringify({ folder: folder ?? null }),
  });
  if (!response.ok) throw new Error(`scene patch ${response.status}`);
  const body = (await response.json()) as { scene?: SceneRecord };
  return body.scene ?? null;
}

/** Новый порядок сцен (перетаскивание карточек). */
export async function reorderScenesRequest(
  partyId: string,
  ids: string[],
): Promise<void> {
  const response = await fetch(`/api/parties/${partyId}/scenes/order`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
  if (!response.ok) throw new Error(`scenes order ${response.status}`);
}

/** Удаление сцены. */
export async function deleteSceneRequest(
  partyId: string,
  sceneId: string,
): Promise<void> {
  const response = await fetch(`/api/parties/${partyId}/scenes/${sceneId}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error(`delete scene ${response.status}`);
}

/** Сделать сцену активной на экране. */
export async function setActiveSceneRequest(
  partyId: string,
  sceneId: string,
): Promise<void> {
  const response = await fetch(`/api/parties/${partyId}/active-scene`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sceneId }),
  });
  if (!response.ok) throw new Error(`active scene ${response.status}`);
}
