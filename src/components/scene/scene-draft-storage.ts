'use client';

import type { SceneRecord } from '@/lib/scene';

/**
 * ─── LANDMARK: SCENE DRAFT STORAGE ───────────────────────────────────────
 * Несохранённый черновик сцены переживает размонтирование редактора (переход
 * на другую вкладку стола, перезагрузка вкладки): перед уходом он кладётся в
 * `sessionStorage`, а при возврате на ту же сцену — восстанавливается.
 *
 * Почему sessionStorage, а не сервер: черновик может быть в конфликте с
 * серверной версией, и молча писать его на сервер нельзя. Хранилище живёт до
 * закрытия вкладки и не покидает браузер.
 *
 * Хранилище намеренно тонкое: наружу отдаётся сырой разобранный JSON без
 * приведения к `SceneRecord`. Версию, upgrade и применимость черновика решает
 * `scene-draft-upgrade.ts`; битый JSON здесь — это `corrupt`, а не исключение.
 */

const DRAFT_KEY_PREFIX = 'dcs:scene-draft:';

/** Минимум sessionStorage, нужный черновику; тесты подменяют его памятью. */
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Сырой результат чтения: JSON может быть любой версии и формы. */
export type SceneDraftRead =
  | { status: 'empty' }
  | { status: 'corrupt' }
  | { status: 'ok'; draft: unknown };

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
 * Прочитать черновик, не удаляя запись: сырой JSON без приведения к
 * `SceneRecord` — версию и валидность проверяет вызывающий. Внутренний шаг
 * `takeSceneDraft`: наружу отдаётся только расходующий чтение.
 */
function readSceneDraft(
  partyId: string,
  sceneId: string,
  storage: DraftStorage | null = browserStorage(),
): SceneDraftRead {
  if (!storage) return { status: 'empty' };
  let raw: string | null;
  try {
    raw = storage.getItem(draftKey(partyId, sceneId));
  } catch {
    // Хранилище недоступно — считаем, что черновика нет.
    return { status: 'empty' };
  }
  if (raw === null) return { status: 'empty' };
  try {
    return { status: 'ok', draft: JSON.parse(raw) as unknown };
  } catch {
    return { status: 'corrupt' };
  }
}

/**
 * Забрать черновик с удалением из хранилища. Битый JSON тоже удаляется, чтобы
 * не спотыкаться о него на каждой загрузке сцены.
 */
export function takeSceneDraft(
  partyId: string,
  sceneId: string,
  storage: DraftStorage | null = browserStorage(),
): SceneDraftRead {
  const read = readSceneDraft(partyId, sceneId, storage);
  if (read.status !== 'empty') clearSceneDraft(partyId, sceneId, storage);
  return read;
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
