'use client';

import {
  SCENE_ZOOM_MAX,
  SCENE_ZOOM_MIN,
  type SceneView,
} from '@/components/scene/scene-editor-types';

/**
 * ─── LANDMARK: SCENE VIEW STORAGE ─────────────────────────────────────────
 * Камера редактора (pan/zoom) каждой сцены переживает перезаход в раздел и
 * перезагрузку страницы: храним её в localStorage по ключу стола и сцены.
 * Это настройка устройства, а не данные сцены, поэтому на сервер и в экспорт
 * она не попадает.
 *
 * Чтение никогда не бросает: битый JSON, отсутствующие поля и недоступное
 * хранилище (приватный режим) дают `null`, и сцена открывается с обычной
 * камерой. Масштаб поджимается в допустимый диапазон, панораму ограничивает
 * `clampPan` уже по метрикам контейнера при монтировании канваса.
 */

const VIEW_KEY_PREFIX = 'dcs:scene-view:';

type ViewStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function viewKey(partyId: string, sceneId: string): string {
  return `${VIEW_KEY_PREFIX}${partyId}:${sceneId}`;
}

/** localStorage браузера или `null`, если он недоступен (SSR, приватный режим). */
export function browserSceneViewStorage(): ViewStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Приводит значение к `SceneView`: нечисловые поля отбрасывают запись целиком,
 * масштаб вне диапазона поджимается — старая или чужая запись не должна
 * ломать камеру.
 */
function toSceneView(value: unknown): SceneView | null {
  if (typeof value !== 'object' || value === null) return null;
  const { zoom, panX, panY } = value as Record<string, unknown>;
  if (typeof zoom !== 'number' || !Number.isFinite(zoom)) return null;
  if (typeof panX !== 'number' || !Number.isFinite(panX)) return null;
  if (typeof panY !== 'number' || !Number.isFinite(panY)) return null;
  return {
    zoom: Math.min(SCENE_ZOOM_MAX, Math.max(SCENE_ZOOM_MIN, zoom)),
    panX,
    panY,
  };
}

/** Прочитать сохранённую камеру сцены; `null` — записи нет или она невалидна. */
export function readStoredSceneView(
  storage: ViewStorage | null,
  partyId: string,
  sceneId: string,
): SceneView | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(viewKey(partyId, sceneId));
    if (raw === null) return null;
    return toSceneView(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

/**
 * Запомнить камеру сцены. Невалидный вид не пишем: иначе битое значение
 * пережило бы перезагрузку и повторно отбрасывалось при чтении.
 */
export function writeStoredSceneView(
  storage: ViewStorage | null,
  partyId: string,
  sceneId: string,
  view: SceneView,
): void {
  if (!storage) return;
  const normalized = toSceneView(view);
  if (!normalized) return;
  try {
    storage.setItem(viewKey(partyId, sceneId), JSON.stringify(normalized));
  } catch {
    // Переполнение хранилища не должно ронять зум/панораму в текущей сессии.
  }
}

/** Удалить сохранённую камеру сцены (например, после удаления сцены). */
export function removeStoredSceneView(
  storage: ViewStorage | null,
  partyId: string,
  sceneId: string,
): void {
  if (!storage) return;
  try {
    storage.removeItem(viewKey(partyId, sceneId));
  } catch {
    // Удалять нечего — не ошибка.
  }
}
