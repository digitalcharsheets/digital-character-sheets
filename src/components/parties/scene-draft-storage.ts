'use client';

import type { SceneRecord } from '@/lib/parties/scene-types';

/**
 * ─── LANDMARK: SCENE DRAFT STORAGE ───────────────────────────────────────
 * Несохранённый черновик сцены переживает размонтирование редактора (переход
 * на другую вкладку стола, перезагрузка вкладки): перед уходом он кладётся в
 * `sessionStorage`, а при возврате на ту же сцену — восстанавливается.
 *
 * Почему sessionStorage, а не сервер: черновик может быть в конфликте с
 * серверной версией, и молча писать его на сервер нельзя. Хранилище живёт до
 * закрытия вкладки и не покидает браузер.
 */

const DRAFT_KEY_PREFIX = 'dcs:scene-draft:';

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function draftKey(partyId: string, sceneId: string): string {
  return `${DRAFT_KEY_PREFIX}${partyId}:${sceneId}`;
}

function browserStorage(): DraftStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    // Приватный режим или запрет хранилища: редактор работает без страховки.
    return null;
  }
}

/** Запомнить черновик перед уходом со сцены/вкладки. */
export function saveSceneDraft(
  partyId: string,
  scene: SceneRecord,
  storage: DraftStorage | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(draftKey(partyId, scene.id), JSON.stringify(scene));
  } catch {
    // Переполнение хранилища не должно ломать уход со страницы.
  }
}

/**
 * Забрать черновик сцены (с удалением из хранилища) или `null`.
 * Вызывается при загрузке сцены; применимость (совпадение `rev`) проверяет
 * вызывающий: устаревший черновик к серверной версии не подмешиваем.
 */
export function takeSceneDraft(
  partyId: string,
  sceneId: string,
  storage: DraftStorage | null = browserStorage(),
): SceneRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(draftKey(partyId, sceneId));
    if (raw === null) return null;
    storage.removeItem(draftKey(partyId, sceneId));
    return JSON.parse(raw) as SceneRecord;
  } catch {
    return null;
  }
}

/** Удалить черновик (после сохранения или осознанного отказа от правок). */
export function clearSceneDraft(
  partyId: string,
  sceneId: string,
  storage: DraftStorage | null = browserStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(draftKey(partyId, sceneId));
  } catch {
    // Удалять нечего — не ошибка.
  }
}
